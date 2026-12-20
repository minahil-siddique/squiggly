// The paint engine. A brush lays down a mask (where the paint goes), then a
// finish turns that mask into paint (matte, gold, glitter...). Any brush can
// therefore be used with any finish.

const makeCanvas = (w, h) => {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (lo, hi, v) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

// Small seeded random generator, so previews look the same every time.
const seededRandom = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---------- Rectangles ----------

const unionRect = (a, b) => {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x, y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
};

// Grow a rectangle, round it to whole pixels and keep it inside the canvas.
const growRect = (r, pad, width, height) => {
  const x = clamp(Math.floor(r.x - pad), 0, width);
  const y = clamp(Math.floor(r.y - pad), 0, height);
  return {
    x, y,
    w: clamp(Math.ceil(r.x + r.w + pad), 0, width) - x,
    h: clamp(Math.ceil(r.y + r.h + pad), 0, height) - y,
  };
};

const copyRect = (ctx, source, r) => {
  if (r.w > 0 && r.h > 0) ctx.drawImage(source, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
};

// ---------- Colour ----------

const hsvToRgb = ({ h, s, v }) => {
  const channel = (n) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [channel(5), channel(3), channel(1)];
};

const rgbToHsv = ([r, g, b]) => {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
};

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const rgbToHex = (rgb) => '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join('');
const mixRgb = (a, b, t) => a.map((c, i) => Math.round(mix(c, b[i], t)));
const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];

// ---------- Texture tiles ----------

// Smooth random noise from 0 to 1 that repeats without visible seams.
const noiseTile = (size, cell, random) => {
  const n = Math.round(size / cell);
  const lattice = Float32Array.from({ length: n * n }, random);
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const gy = (y / size) * n;
    const y0 = Math.floor(gy);
    const ty = smoothstep(0, 1, gy - y0);
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * n;
      const x0 = Math.floor(gx);
      const tx = smoothstep(0, 1, gx - x0);
      const at = (i, j) => lattice[((y0 + j) % n) * n + ((x0 + i) % n)];
      out[y * size + x] = mix(mix(at(0, 0), at(1, 0), tx), mix(at(0, 1), at(1, 1), tx), ty);
    }
  }
  return out;
};

// Build a repeating fill from a function that returns [r, g, b, a] per pixel.
const pixelPattern = (size, pixel) => {
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    image.data.set(pixel(i % size, Math.floor(i / size), i), i * 4);
  }
  ctx.putImageData(image, 0, 0);
  return ctx.createPattern(canvas, 'repeat');
};

// Paper tooth: the gaps a dry material leaves behind.
const grainPattern = (fineCell, coarseCell, lo, hi, floor = 0) => {
  const random = seededRandom(7);
  const fine = noiseTile(256, fineCell, random);
  const coarse = noiseTile(256, coarseCell, random);
  return pixelPattern(256, (x, y, i) => {
    const n = fine[i] * 0.6 + coarse[i] * 0.4;
    return [0, 0, 0, 255 * mix(floor, 1, smoothstep(lo, hi, n))];
  });
};

const GRAINS = {
  pencil: grainPattern(1, 4, 0.2, 0.6, 0.3),
  crayon: grainPattern(2, 8, 0.33, 0.45, 0.08),
  chalk: grainPattern(1, 8, 0.36, 0.58),
  wash: grainPattern(32, 64, 0.2, 0.8, 0.45),
};

// Diagonal bands of colour. `colourAt` goes from 0 to 1 across one band, and
// `wave` bends the bands. Colours are worked out once per step, to stay fast.
const bandPattern = (colourAt, wave = 0) => {
  const size = 512;
  const colours = Array.from({ length: size }, (_, i) => [...colourAt(i / size), 255]);
  const bend = Array.from({ length: size }, (_, x) => Math.round(Math.sin((x / size) * Math.PI * 4) * wave));
  return pixelPattern(size, (x, y) => colours[(x + y + bend[x] + size) % size]);
};

// Foil. `ramp` goes from shadow to highlight.
const metalPattern = (ramp) => {
  const random = seededRandom(3);
  return bandPattern((u) => {
    const a = u * Math.PI * 2;
    const light = 0.5 + 0.34 * Math.sin(a * 3) + 0.16 * Math.sin(a * 7 + 1) + (random() - 0.5) * 0.14;
    const p = clamp(light, 0, 0.999) * (ramp.length - 1);
    const i = Math.floor(p);
    return mixRgb(ramp[i], ramp[i + 1], p - i);
  });
};

const glitterPattern = (rgb) => {
  const size = 384;
  const random = seededRandom(11);
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = rgbToHex(mixRgb(rgb, BLACK, 0.3));
  ctx.fillRect(0, 0, size, size);

  const fleck = (radius, colour) => {
    const x = random() * size;
    const y = random() * size;
    const turn = random() * Math.PI;
    ctx.fillStyle = rgbToHex(colour);
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = turn + (k * Math.PI) / 3;
      ctx.lineTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
    }
    ctx.fill();
  };
  const { h, s, v } = rgbToHsv(rgb);
  for (let i = 0; i < 9000; i++) {
    const shifted = hsvToRgb({ h: (h + random() * 50 - 25 + 360) % 360, s, v });
    const tone = random();
    fleck(1 + random() * 1.6, tone < 0.4 ? mixRgb(shifted, BLACK, 0.45 * random()) : mixRgb(shifted, WHITE, tone * 0.75));
  }
  for (let i = 0; i < 900; i++) fleck(0.8 + random() * 1.7, WHITE);
  return ctx.createPattern(canvas, 'repeat');
};

const holographicPattern = () => bandPattern((u) => {
  const shine = Math.pow(0.5 + 0.5 * Math.sin(u * Math.PI * 8), 4);
  return mixRgb(hsvToRgb({ h: (u * 720) % 360, s: 0.52, v: 1 }), WHITE, shine * 0.75);
}, 26);

// Purple clouds with small stars.
const galaxyPattern = () => {
  const size = 512;
  const random = seededRandom(29);
  const clouds = noiseTile(size, 128, random);
  const wisps = noiseTile(size, 32, random);
  const glow = noiseTile(size, 64, random);
  const stars = new Float32Array(size * size);
  for (let n = 0; n < 1500; n++) {
    const i = Math.floor(random() * size * size);
    const light = random();
    stars[i] = 1;
    if (light > 0.55) for (const next of [1, -1, size, -size]) stars[(i + next + size * size) % (size * size)] = light * 0.8;
  }
  return pixelPattern(size, (x, y, i) => {
    const cloud = smoothstep(0.3, 0.75, clouds[i] * 0.75 + wisps[i] * 0.25);
    const violet = mixRgb([34, 20, 92], [142, 60, 214], cloud);
    const rgb = mixRgb(violet, [255, 110, 190], smoothstep(0.5, 0.85, glow[i]) * 0.8);
    return [...mixRgb(rgb, WHITE, stars[i]), 255];
  });
};

const rainbowPattern = () => bandPattern((u) => hsvToRgb({ h: (u * 1080) % 360, s: 0.66, v: 1 }));

// The chosen colour, with soft pink and blue light moving through it.
const pearlPattern = (rgb) => bandPattern((u) => {
  const light = hsvToRgb({ h: u * 360, s: 0.3, v: 1 });
  const milky = mixRgb(mixRgb(rgb, WHITE, 0.45), light, 0.4);
  return mixRgb(milky, WHITE, 0.3 + 0.3 * Math.sin(u * Math.PI * 6));
}, 40);

// ---------- Finishes ----------
// fill:   the paint itself
// bevel:  light and dark rims, so the paint looks raised
// shine:  a wet highlight that follows the stroke
// glow:   a light tube with a halo
// ownColour: the finish ignores the chosen colour
// premium: needs the premium code

const FINISHES = [
  { id: 'matte', name: 'Matte', fill: (rgb) => rgbToHex(rgb) },
  { id: 'gloss', name: 'Glossy', fill: (rgb) => rgbToHex(rgb), bevel: 0.45, shine: true },
  {
    id: 'metallic', name: 'Metallic', bevel: 0.55,
    fill: (rgb) => metalPattern([mixRgb(rgb, BLACK, 0.6), mixRgb(rgb, BLACK, 0.15), mixRgb(rgb, WHITE, 0.3), mixRgb(rgb, WHITE, 0.88)]),
  },
  {
    id: 'gold', name: 'Gold', bevel: 0.55, ownColour: true,
    fill: () => metalPattern([[112, 74, 12], [190, 138, 28], [236, 196, 84], [255, 246, 200]]),
  },
  {
    id: 'silver', name: 'Silver', bevel: 0.55, ownColour: true,
    fill: () => metalPattern([[84, 90, 99], [150, 157, 167], [208, 213, 220], [255, 255, 255]]),
  },
  { id: 'glitter', name: 'Glitter', fill: glitterPattern },
  { id: 'holo', name: 'Hologram', fill: holographicPattern, bevel: 0.3, ownColour: true },
  { id: 'neon', name: 'Neon glow', fill: (rgb) => rgbToHex(rgb), glow: true },
  { id: 'pastel', name: 'Pastel', fill: (rgb) => rgbToHex(mixRgb(rgb, WHITE, 0.58)) },
  {
    id: 'rosegold', name: 'Rose gold', bevel: 0.55, ownColour: true, premium: true,
    fill: () => metalPattern([[122, 58, 56], [200, 120, 112], [242, 182, 168], [255, 240, 232]]),
  },
  { id: 'galaxy', name: 'Galaxy', fill: galaxyPattern, bevel: 0.25, ownColour: true, premium: true },
  { id: 'rainbow', name: 'Rainbow', fill: rainbowPattern, bevel: 0.3, shine: true, ownColour: true, premium: true },
  { id: 'pearl', name: 'Pearl', fill: pearlPattern, bevel: 0.35, shine: true, premium: true },
];

const fillCache = new Map();
const finishFill = (finish, hex) => {
  const key = finish.ownColour ? finish.id : finish.id + hex;
  if (!fillCache.has(key)) {
    if (fillCache.size > 40) fillCache.clear();
    fillCache.set(key, finish.fill(hexToRgb(hex)));
  }
  return fillCache.get(key);
};

// ---------- Brushes ----------
// stamp(stroke, point, width): repeated every `spacing` (a share of the width)
// segment(stroke, a, b):       draws the piece between two points
// minWidth: how thin the lightest pressure gets (1 = pressure ignored)
// tone:     strongest opacity the material can reach
// blend:    how it mixes with paint already on the layer

const softTip = (() => {
  const canvas = makeCanvas(128, 128);
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    g.addColorStop(t, `rgba(0,0,0,${Math.pow(1 - t * t, 2)})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return canvas;
})();

const disc = (ctx, x, y, radius) => {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(radius, 0.3), 0, Math.PI * 2);
  ctx.fill();
};

const roundSegment = (ctx, a, b, width) => {
  ctx.lineWidth = Math.max(width, 0.6);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y + 0.001); // a zero-length line would not draw a dot
  ctx.stroke();
};

// A flat nib held at an angle: thick one way, thin the other.
const nibSegment = (ctx, a, b, width, angle, thickness) => {
  const nx = (Math.cos(angle) * width * (1 - thickness)) / 2;
  const ny = (Math.sin(angle) * width * (1 - thickness)) / 2;
  ctx.lineWidth = Math.max(width * thickness, 1);
  ctx.beginPath();
  ctx.moveTo(a.x - nx, a.y - ny);
  ctx.lineTo(a.x + nx, a.y + ny);
  ctx.lineTo(b.x + nx, b.y + ny);
  ctx.lineTo(b.x - nx, b.y - ny);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
};

const BRUSHES = [
  {
    id: 'pencil', name: 'Pencil', size: 7, minWidth: 0.6, spacing: 0.2, grain: 'pencil',
    stamp(s, p, w) {
      s.ctx.globalAlpha = 0.12 + 0.4 * p.p;
      disc(s.ctx, p.x + (s.random() - 0.5) * w * 0.25, p.y + (s.random() - 0.5) * w * 0.25, w * 0.45);
    },
  },
  {
    id: 'pen', name: 'Ink pen', size: 9, minWidth: 0.2, speedSensitive: true,
    segment(s, a, b) { roundSegment(s.ctx, a, b, s.width((a.p + b.p) / 2)); },
  },
  {
    id: 'calligraphy', name: 'Calligraphy', size: 24, minWidth: 0.6,
    segment(s, a, b) { nibSegment(s.ctx, a, b, s.width(b.p), -Math.PI / 4, 0.08); },
  },
  {
    id: 'marker', name: 'Marker', size: 30, minWidth: 1, tone: 0.72, blend: 'multiply',
    segment(s, a, b) { nibSegment(s.ctx, a, b, s.width(1), -Math.PI / 3, 0.4); },
  },
  {
    id: 'brush', name: 'Paint brush', size: 38, minWidth: 0.35, speedSensitive: true,
    segment(s, a, b) {
      s.bristles ||= Array.from({ length: 46 }, () => {
        const angle = s.random() * Math.PI * 2;
        const r = Math.sqrt(s.random()) * 0.46;
        return { x: Math.cos(angle) * r, y: Math.sin(angle) * r, w: 0.03 + s.random() * 0.1, a: 0.3 + s.random() * 0.7 };
      });
      const wa = s.width(a.p);
      const wb = s.width(b.p);
      for (const hair of s.bristles) {
        s.ctx.globalAlpha = hair.a;
        roundSegment(s.ctx,
          { x: a.x + hair.x * wa, y: a.y + hair.y * wa },
          { x: b.x + hair.x * wb, y: b.y + hair.y * wb }, hair.w * wb);
      }
    },
  },
  {
    id: 'watercolour', name: 'Watercolour', size: 56, minWidth: 0.4, spacing: 0.14, grain: 'wash', tone: 0.7, blend: 'multiply', pool: true,
    stamp(s, p, w) {
      const points = Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        const r = (w / 2) * (0.82 + s.random() * 0.18);
        return [Math.cos(a) * r, Math.sin(a) * r];
      });
      const blob = (ctx, scale) => {
        ctx.beginPath();
        points.forEach(([x, y], i) => {
          const [nx, ny] = points[(i + 1) % 12];
          ctx.quadraticCurveTo(p.x + x * scale, p.y + y * scale, p.x + ((x + nx) / 2) * scale, p.y + ((y + ny) / 2) * scale);
        });
        ctx.fill();
      };
      blob(s.ctx, 1);
      s.inner.globalAlpha = 0.3;
      blob(s.inner, 0.86);
    },
  },
  {
    id: 'crayon', name: 'Crayon', size: 20, minWidth: 0.7, spacing: 0.15, grain: 'crayon',
    stamp(s, p, w) {
      s.ctx.globalAlpha = 0.35 + 0.4 * p.p;
      disc(s.ctx, p.x + (s.random() - 0.5) * w * 0.14, p.y + (s.random() - 0.5) * w * 0.14, w * (0.4 + s.random() * 0.1));
    },
  },
  {
    id: 'chalk', name: 'Chalk', size: 34, minWidth: 0.7, spacing: 0.1, grain: 'chalk',
    stamp(s, p, w) {
      s.ctx.globalAlpha = 0.14 + 0.12 * p.p;
      for (let i = 0; i < 3; i++) {
        disc(s.ctx, p.x + (s.random() - 0.5) * w * 0.45, p.y + (s.random() - 0.5) * w * 0.45, w * 0.28);
      }
    },
  },
  {
    id: 'airbrush', name: 'Airbrush', size: 90, minWidth: 0.7, spacing: 0.06, continuous: true, soft: true,
    stamp(s, p, w) {
      s.ctx.globalAlpha = 0.02 + 0.06 * p.p;
      s.ctx.drawImage(softTip, p.x - w / 2, p.y - w / 2, w, w);
    },
  },
  {
    id: 'spray', name: 'Spray paint', size: 80, minWidth: 0.7, spacing: 0.08, continuous: true, soft: true, scatter: true,
    stamp(s, p, w) {
      s.ctx.globalAlpha = 0.85;
      for (let i = 0; i < 9; i++) {
        const a = s.random() * Math.PI * 2;
        const r = (w / 2) * s.random();
        // Dots grow with the brush, so big paper gets the same spray.
        disc(s.ctx, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, Math.max(0.5, w * (0.008 + s.random() * 0.022)));
      }
    },
  },
];

const ERASER = { id: 'eraser', name: 'Eraser', size: 40, minWidth: 0.4, blend: 'destination-out', segment: BRUSHES[1].segment };
const SHAPE_PEN = { id: 'shape', size: 8, minWidth: 1, segment: BRUSHES[1].segment };

// ---------- One stroke ----------

class Stroke {
  constructor(width, height) {
    this.w = width;
    this.h = height;
    const layer = () => makeCanvas(width, height).getContext('2d');
    this.ctx = layer();     // mask: where the paint is
    this.inner = layer();   // middle of a watercolour wash, where it is paler
    this.line = layer();    // thin centre line for shine and neon
    this.rim = layer();     // scratch space for the bevel
    this.body = layer();    // coloured paint
    this.out = layer();     // finished result
    for (const ctx of [this.ctx, this.inner, this.line]) {
      ctx.lineCap = ctx.lineJoin = 'round';
    }
    this.line.strokeStyle = '#fff';
  }

  begin({ brush, finish, hex, size, seed = Math.random() * 1e9 }) {
    for (const ctx of [this.ctx, this.inner, this.line, this.body, this.out]) {
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, this.w, this.h);
    }
    Object.assign(this, { brush, finish, size, random: seededRandom(seed | 0) });
    this.fill = finishFill(finish, hex);
    this.bristles = null;
    this.gap = 0;
    this.dirty = null;   // area changed since the last compose()
    this.total = null;   // area touched by the whole stroke
    this.started = false;
  }

  width(pressure) {
    return this.size * mix(this.brush.minWidth, 1, pressure);
  }

  // Brushes without real pen pressure use speed instead: faster is thinner.
  pressureFor(pt) {
    if (pt.pressure != null) return pt.pressure;
    if (!this.brush.speedSensitive) return 0.75;
    if (!this.last) return 0.7;
    const speed = Math.hypot(pt.x - this.last.x, pt.y - this.last.y) / Math.max(pt.time - this.last.time, 1);
    return mix(this.last.p, clamp(1 - speed * 0.22, 0.25, 1), 0.25);
  }

  start(pt) {
    this.last = null;
    this.last = { ...pt, p: this.pressureFor(pt) };
    this.mid = this.last;
  }

  move(pt) {
    const next = { ...pt, p: this.pressureFor(pt) };
    const mid = { x: (this.last.x + next.x) / 2, y: (this.last.y + next.y) / 2, p: (this.last.p + next.p) / 2 };
    this.curve(this.mid, this.last, mid);
    this.mid = mid;
    this.last = next;
  }

  end() {
    this.piece(this.mid, this.last);
  }

  // Keep spraying while the pointer stays still.
  hold() {
    this.put(this.last);
  }

  curve(a, control, b) {
    const length = Math.hypot(control.x - a.x, control.y - a.y) + Math.hypot(b.x - control.x, b.y - control.y);
    const steps = clamp(Math.ceil(length / Math.max(2, this.size * 0.1)), 1, 60);
    let from = a;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const to = {
        x: mix(mix(a.x, control.x, t), mix(control.x, b.x, t), t),
        y: mix(mix(a.y, control.y, t), mix(control.y, b.y, t), t),
        p: mix(a.p, b.p, t),
      };
      this.piece(from, to);
      from = to;
    }
  }

  piece(a, b) {
    if (this.brush.stamp) {
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (!length && !this.started) this.put(a);
      while (this.gap < length) {
        const t = this.gap / length;
        const p = { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), p: mix(a.p, b.p, t) };
        this.put(p);
        this.gap += Math.max(0.7, this.width(p.p) * this.brush.spacing);
      }
      this.gap -= length;
    } else {
      this.brush.segment(this, a, b);
      this.touch(a);
      this.touch(b);
    }
    if (!this.brush.scatter) roundSegment(this.line, a, b, this.width(b.p) * 0.2);
    this.started = true;
  }

  put(point) {
    this.brush.stamp(this, point, this.width(point.p));
    this.touch(point);
  }

  touch({ x, y }) {
    const r = this.size * 0.75 + 2;
    this.dirty = unionRect(this.dirty, { x: x - r, y: y - r, w: r * 2, h: r * 2 });
  }

  // Lines and shapes are redrawn from scratch while they are being dragged.
  shape(kind, a, b, filled) {
    const before = this.total;
    for (const ctx of [this.ctx, this.line]) ctx.clearRect(0, 0, this.w, this.h);
    const outline = (ctx) => {
      ctx.beginPath();
      if (kind === 'line') {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y + 0.001);
      } else if (kind === 'rectangle') {
        ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
      } else if (kind === 'ellipse') {
        ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
      } else {
        ctx.moveTo((a.x + b.x) / 2, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(a.x, b.y);
        ctx.closePath();
      }
    };
    outline(this.ctx);
    if (filled && kind !== 'line') this.ctx.fill();
    this.ctx.lineWidth = this.size;
    this.ctx.stroke();
    outline(this.line);
    this.line.lineWidth = Math.max(this.size * 0.2, 0.6);
    this.line.stroke();
    this.touch(a);
    this.touch(b);
    this.dirty = unionRect(this.dirty, before);
  }

  // Paint a ready-made area, used by the fill tool.
  area(imageData, rect) {
    this.ctx.putImageData(imageData, rect.x, rect.y);
    this.dirty = rect;
  }

  // Turn the changed part of the mask into finished paint. Returns that area.
  compose() {
    if (!this.dirty) return null;
    const { finish, brush, body, rim, out, w, h } = this;
    const depth = clamp(this.size * 0.07, 1, 5);
    const glow = finish.glow ? clamp(this.size * 1.4, 10, 90) : 0;
    const r = growRect(this.dirty, depth + 1, w, h);
    this.dirty = null;
    if (!r.w || !r.h) return null;

    const within = (ctx, rect, paint) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.w, rect.h);
      ctx.clip();
      ctx.clearRect(rect.x, rect.y, rect.w, rect.h);
      paint();
      ctx.restore();
    };

    within(body, r, () => {
      copyRect(body, this.ctx.canvas, r);
      if (brush.pool) {
        body.globalCompositeOperation = 'destination-out';
        body.globalAlpha = 0.55;
        copyRect(body, this.inner.canvas, r);
        body.globalAlpha = 1;
      }
      if (brush.grain) {
        body.globalCompositeOperation = 'destination-in';
        body.fillStyle = GRAINS[brush.grain];
        body.fillRect(r.x, r.y, r.w, r.h);
      }
      body.globalCompositeOperation = 'source-in';
      body.fillStyle = this.fill;
      body.fillRect(r.x, r.y, r.w, r.h);
      body.globalCompositeOperation = 'source-atop';
      if (finish.bevel) {
        const addRim = (shift, colour) => {
          within(rim, r, () => {
            copyRect(rim, this.ctx.canvas, r);
            rim.globalCompositeOperation = 'destination-out';
            rim.drawImage(this.ctx.canvas, shift, shift);
            rim.globalCompositeOperation = 'source-in';
            rim.fillStyle = colour;
            rim.fillRect(r.x, r.y, r.w, r.h);
          });
          body.globalAlpha = finish.bevel;
          copyRect(body, rim.canvas, r);
        };
        if (!brush.soft) addRim(-depth, '#000');
        addRim(depth, '#fff');
      }
      if (finish.shine) {
        body.globalAlpha = 0.85;
        body.drawImage(this.line.canvas, -this.size * 0.16, -this.size * 0.16);
      }
    });

    const area = growRect(r, glow, w, h);
    within(out, area, () => {
      if (glow) {
        const source = growRect(area, glow, w, h);
        out.shadowColor = this.fill;
        for (const blur of [glow, glow * 0.45]) {
          out.shadowBlur = blur;
          copyRect(out, body.canvas, source);
        }
        out.shadowBlur = 0;
        out.shadowColor = 'transparent';
        out.globalAlpha = 0.9;
        out.drawImage(this.line.canvas, 0, 0);
      } else {
        copyRect(out, body.canvas, area);
      }
    });
    this.total = unionRect(this.total, area);
    return area;
  }

  // Put the finished stroke on a layer. Clear paints mix with what is below;
  // shiny paints cover it.
  applyTo(ctx, rect, opacity) {
    const { blend, tone = 1 } = this.brush;
    const mixes = blend !== 'multiply' || ['matte', 'pastel'].includes(this.finish.id);
    ctx.save();
    ctx.globalAlpha = opacity * (mixes ? tone : 1);
    ctx.globalCompositeOperation = (mixes && blend) || 'source-over';
    copyRect(ctx, this.out.canvas, rect);
    ctx.restore();
  }
}

// ---------- Smudge ----------

// Drag paint from one point to the next: new = old * (1 - m) + picked up * m.
const smudgeTip = makeCanvas(1, 1).getContext('2d', { willReadFrequently: true });

const smudgeStep = (ctx, from, to, size, strength) => {
  const d = Math.max(4, Math.ceil(size));
  if (smudgeTip.canvas.width !== d) smudgeTip.canvas.width = smudgeTip.canvas.height = d;
  smudgeTip.globalCompositeOperation = 'copy';
  smudgeTip.drawImage(ctx.canvas, from.x - d / 2, from.y - d / 2, d, d, 0, 0, d, d);
  smudgeTip.globalCompositeOperation = 'destination-in';
  smudgeTip.drawImage(softTip, 0, 0, d, d);
  ctx.save();
  ctx.globalAlpha = strength;
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(softTip, to.x - d / 2, to.y - d / 2, d, d);
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(smudgeTip.canvas, to.x - d / 2, to.y - d / 2);
  ctx.restore();
};
