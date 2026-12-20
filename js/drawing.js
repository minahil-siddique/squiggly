// The drawing itself: paper, layers, undo history, fill, and saving.

// ---------- Paper ----------

const PAPER_TEXTURES = {
  smooth: null,
  // Random bumps lit from one side, like cold-pressed watercolour paper.
  rough: (() => {
    const size = 256;
    const bumps = noiseTile(size, 4, seededRandom(21));
    return pixelPattern(size, (x, y, i) => {
      const next = ((y + 1) % size) * size + ((x + 1) % size);
      const slope = bumps[next] - bumps[i];
      return slope > 0 ? [255, 255, 255, slope * 60] : [0, 0, 0, -slope * 45];
    });
  })(),
  canvas: pixelPattern(8, (x, y) => {
    const over = (Math.floor(x / 4) + Math.floor(y / 4)) % 2;
    const thread = over ? x % 4 : y % 4;
    return thread === 3 ? [0, 0, 0, 34] : thread === 0 ? [255, 255, 255, 40] : [0, 0, 0, 6];
  }),
  grid: pixelPattern(50, (x, y) => (x === 0 || y === 0 ? [110, 130, 165, 90] : [0, 0, 0, 0])),
  dots: pixelPattern(40, (x, y) => (Math.hypot(x - 20, y - 20) < 2 ? [110, 130, 165, 150] : [0, 0, 0, 0])),
};

// ---------- Layers ----------

class Drawing {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.paper = { colour: '#ffffff', texture: 'rough' };
    this.layers = [];
    this.active = null;
  }

  createLayer(name = this.nextName()) {
    const ctx = makeCanvas(this.width, this.height).getContext('2d');
    return { id: crypto.randomUUID?.() ?? String(Math.random()), name, visible: true, opacity: 1, ctx, unsaved: true };
  }

  nextName() {
    const numbers = this.layers.map((l) => Number(l.name.replace('Layer ', '')) || 0);
    return `Layer ${Math.max(0, ...numbers) + 1}`;
  }

  fullRect() {
    return { x: 0, y: 0, w: this.width, h: this.height };
  }

  // Draw paper and visible layers, only inside `r`.
  render(ctx, r = this.fullRect(), withTexture = true) {
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.paper.colour;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    if (withTexture && PAPER_TEXTURES[this.paper.texture]) {
      ctx.fillStyle = PAPER_TEXTURES[this.paper.texture];
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
    for (const layer of this.layers) {
      if (!layer.visible) continue;
      ctx.globalAlpha = layer.opacity;
      copyRect(ctx, layer.ctx.canvas, r);
    }
    ctx.globalAlpha = 1;
  }

  // Find the connected area of similar colour around a point.
  // Returns a mask and its position, ready for Stroke.area().
  findArea(px, py, tolerance = 48) {
    const { width, height } = this;
    const flat = makeCanvas(width, height).getContext('2d', { willReadFrequently: true });
    this.render(flat, this.fullRect(), false);
    const { data } = flat.getImageData(0, 0, width, height);
    const start = (py * width + px) * 4;
    const [r, g, b] = data.slice(start, start + 3);
    const inside = new Uint8Array(width * height);
    const matches = (i) => !inside[i]
      && Math.abs(data[i * 4] - r) <= tolerance
      && Math.abs(data[i * 4 + 1] - g) <= tolerance
      && Math.abs(data[i * 4 + 2] - b) <= tolerance;

    let minX = px, maxX = px, minY = py, maxY = py;
    const stack = [py * width + px];
    while (stack.length) {
      const i = stack.pop();
      if (!matches(i)) continue;
      const y = Math.floor(i / width);
      const row = y * width;
      let left = i;
      let right = i;
      while (left > row && matches(left - 1)) left--;
      while (right < row + width - 1 && matches(right + 1)) right++;
      for (let k = left; k <= right; k++) inside[k] = 1;
      for (const next of [y > 0 && -width, y < height - 1 && width]) {
        if (!next) continue;
        for (let k = left; k <= right; k++) {
          if (matches(k + next) && (k === left || !matches(k + next - 1))) stack.push(k + next);
        }
      }
      minX = Math.min(minX, left - row);
      maxX = Math.max(maxX, right - row);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }

    // Grow by one pixel so no pale line is left beside the outline.
    const rect = growRect({ x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }, 1, width, height);
    const mask = new ImageData(rect.w, rect.h);
    for (let y = 0; y < rect.h; y++) {
      for (let x = 0; x < rect.w; x++) {
        const cx = x + rect.x;
        const i = (y + rect.y) * width + cx;
        if (inside[i] || (cx > 0 && inside[i - 1]) || (cx < width - 1 && inside[i + 1]) || inside[i - width] || inside[i + width]) {
          mask.data[(y * rect.w + x) * 4 + 3] = 255;
        }
      }
    }
    return { mask, rect };
  }
}

// ---------- Undo history ----------

// Every step is { undo, redo, pixels }. Old steps go first when memory fills up.
class History {
  constructor(maxSteps = 80, maxPixels = 40e6) {
    Object.assign(this, { maxSteps, maxPixels });
    this.clear();
  }

  clear() {
    this.done = [];
    this.undone = [];
  }

  push(step) {
    this.undone = [];
    this.done.push(step);
    let pixels = this.done.reduce((sum, s) => sum + (s.pixels || 0), 0);
    while (this.done.length > this.maxSteps || (pixels > this.maxPixels && this.done.length > 1)) {
      pixels -= this.done.shift().pixels || 0;
    }
  }

  undo() {
    const step = this.done.pop();
    if (!step) return;
    step.undo();
    this.undone.push(step);
  }

  redo() {
    const step = this.undone.pop();
    if (!step) return;
    step.redo();
    this.done.push(step);
  }
}

const cropCanvas = (source, r) => {
  const crop = makeCanvas(r.w, r.h);
  crop.getContext('2d').drawImage(source, -r.x, -r.y);
  return crop;
};

// ---------- Saving in the browser ----------

const Storage = {
  async open() {
    this.db ||= await new Promise((resolve, reject) => {
      const request = indexedDB.open('squiggly', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('drawing');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return this.db;
  },

  async save(drawing, settings) {
    const db = await this.open();
    const changed = drawing.layers.filter((l) => l.unsaved);
    changed.forEach((l) => { l.unsaved = false; });
    // Describe the layers now, before any waiting, so the save is one moment in time.
    const state = {
      width: drawing.width,
      height: drawing.height,
      paper: { ...drawing.paper },
      activeId: drawing.active.id,
      layers: drawing.layers.map(({ id, name, visible, opacity }) => ({ id, name, visible, opacity })),
      settings,
    };
    try {
      const blobs = await Promise.all(changed.map((l) => new Promise((resolve, reject) => {
        l.ctx.canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not read a layer'))));
      })));
      await new Promise((resolve, reject) => {
        const tx = db.transaction('drawing', 'readwrite');
        const store = tx.objectStore('drawing');
        store.put(state, 'state');
        changed.forEach((l, i) => store.put(blobs[i], l.id));
        const keep = new Set(['state', ...state.layers.map((l) => l.id)]);
        store.getAllKeys().onsuccess = (e) => {
          e.target.result.filter((key) => !keep.has(key)).forEach((key) => store.delete(key));
        };
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } catch (error) {
      changed.forEach((l) => { l.unsaved = true; });
      throw error;
    }
  },

  // Returns { drawing, settings }, or null when nothing has been saved yet.
  async load() {
    const db = await this.open();
    const read = (key) => new Promise((resolve, reject) => {
      const request = db.transaction('drawing').objectStore('drawing').get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await read('state');
    if (!state) return null;
    const drawing = new Drawing(state.width, state.height);
    drawing.paper = state.paper;
    for (const saved of state.layers) {
      const layer = drawing.createLayer(saved.name);
      const image = await createImageBitmap(await read(saved.id));
      layer.ctx.drawImage(image, 0, 0);
      image.close();
      drawing.layers.push(Object.assign(layer, saved, { unsaved: false }));
    }
    drawing.active = drawing.layers.find((l) => l.id === state.activeId) || drawing.layers[0];
    return { drawing, settings: state.settings };
  },
};
