// The interface: buttons, pointer input, zoom, layers list and autosave.

// Premium. Paste the address of your shop page into `link` to start selling.
// `codeHash` is the SHA-256 fingerprint of the code that buyers receive.
const SHOP = {
  link: '',
  codeHash: '186b485cccc73f3fe9914f0018ad552b0f3033e5229744414fd8d6449d6be629',
};

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const view = $('view');
const viewCtx = view.getContext('2d');

const TOOLS = [
  ERASER,
  { id: 'smudge', name: 'Smudge', size: 46 },
  { id: 'fill', name: 'Fill' },
  { id: 'line', name: 'Line', size: 8 },
  { id: 'rectangle', name: 'Box', size: 8 },
  { id: 'ellipse', name: 'Circle', size: 8 },
  { id: 'triangle', name: 'Triangle', size: 8 },
  { id: 'pick', name: 'Pick colour' },
  { id: 'move', name: 'Move' },
];
const SHAPES = ['line', 'rectangle', 'ellipse', 'triangle'];
const STICKERS = [
  { id: 'heart', name: 'Heart' },
  { id: 'star', name: 'Star' },
  { id: 'flower', name: 'Flower' },
  { id: 'bow', name: 'Bow' },
  { id: 'cat', name: 'Cat' },
  { id: 'berry', name: 'Berry' },
  { id: 'rainbow', name: 'Rainbow' },
  { id: 'moon', name: 'Moon' },
].map((sticker) => ({ ...sticker, size: 180, premium: true }));
const ALL_TOOLS = [...BRUSHES, ...TOOLS, ...STICKERS];

const PALETTES = {
  Candy: ['#ff7fae', '#ff9d5c', '#ffd04f', '#8be28b', '#5fd9b4', '#66b8ff', '#a98bff', '#f29bff', '#ffc2d9', '#ffe0b8', '#fff3b0', '#c9f5d9', '#bfe5ff', '#dccfff', '#ffffff', '#4b2e5e'],
  Rainbow: ['#e6002e', '#ff5a00', '#ff9900', '#ffd500', '#a3d900', '#00a651', '#00a99d', '#00a7e1', '#0057d9', '#3b1fb8', '#7a1fc2', '#c2188b', '#ff2e93', '#8b4513', '#7f7f7f', '#000000'],
  Skin: ['#ffe9dc', '#fbd7c0', '#f3c3a2', '#e8ad86', '#d99a6c', '#c68455', '#b07045', '#965a37', '#7d472b', '#633621', '#4a2818', '#331b10', '#f7b7a8', '#e08a7d', '#b65a54', '#7d2f35'],
  Earth: ['#f2e6cf', '#dcc69a', '#c5a15f', '#a67c3d', '#8a5a2b', '#6b4423', '#4a2f1b', '#c0603a', '#9c3f26', '#7a8450', '#5b6b3a', '#3d4f2f', '#8fa39a', '#5e7a78', '#3b4a4d', '#2a2522'],
  Ocean: ['#e6fbff', '#b8f0f5', '#7fdfe8', '#3fc6d9', '#12a5c4', '#0b7fa8', '#0a5c8a', '#0b3f6b', '#0a2748', '#c9f2df', '#7fdcb9', '#36b592', '#128872', '#f7e3bd', '#ff9f80', '#f2617a'],
  Sunset: ['#fff1c9', '#ffdc8a', '#ffbf5e', '#ff9c4d', '#ff7750', '#fb5566', '#e63d7c', '#c02f8f', '#93299a', '#662a93', '#432a7d', '#2a2560', '#ffc7cf', '#ff9fb5', '#b98bd9', '#191838'],
  Neon: ['#ff0055', '#ff2bd6', '#d400ff', '#7a00ff', '#2b3bff', '#0091ff', '#00e5ff', '#00ffc3', '#00ff5e', '#a6ff00', '#f2ff00', '#ffc400', '#ff8800', '#ff4400', '#ffffff', '#0b0014'],
  Greys: ['#ffffff', '#f2f2f2', '#e0e0e0', '#cccccc', '#b3b3b3', '#999999', '#808080', '#666666', '#4d4d4d', '#404040', '#333333', '#262626', '#1a1a1a', '#0d0d0d', '#000000', '#2b2f3a'],
};
const PAPER_COLOURS = ['#ffffff', '#fff8ea', '#ffe6f0', '#e4f1ff', '#e2f8ec', '#d9b98c', '#2c2350', '#121016'];
const TEXTURE_NAMES = { smooth: 'Smooth', rough: 'Rough', canvas: 'Canvas', grid: 'Grid', dots: 'Dots' };
const MAX_LAYERS = 10;
const PHONE = '(max-width: 1240px), (max-height: 560px)'; // same as in style.css

// Everything remembered between visits, apart from the drawing itself.
const settings = {
  colour: { h: 337, s: 0.5, v: 1 },
  tool: 'pencil',
  finish: 'matte',
  sizes: {},
  opacities: {},
  palette: 'Candy',
  recent: [],
  filled: false,
  sound: true,
  premium: false,
};

let drawing;
let stroke;
let base;                       // the layer as it was before the current stroke
let lastBrush = 'pencil';
const coarse = matchMedia('(pointer: coarse)').matches;
const history = new History(80, coarse ? 30e6 : 80e6);

const tool = () => ALL_TOOLS.find((t) => t.id === settings.tool);
const finish = () => FINISHES.find((f) => f.id === settings.finish);
const hex = () => rgbToHex(hsvToRgb(settings.colour));
const size = () => settings.sizes[tool().id] ?? tool().size ?? 10;
// Sizes are chosen for a 1600 pixel paper, and grow with bigger paper.
const paintSize = () => (size() * Math.max(drawing.width, drawing.height)) / 1600;
const opacity = () => settings.opacities[tool().id] ?? 1;

let toastTimer;
const toast = (message) => {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2600);
};

// Wait until a burst of changes is over before doing slow work.
const later = (work, wait) => {
  let timer;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(work, wait);
  };
};

// ---------- Autosave ----------

let unsaved = false;
let saving = false;
const saveNow = async () => {
  if (saving) return saveSoon();
  saving = true;
  unsaved = false;
  try {
    await Storage.save(drawing, settings);
    if (!unsaved) $('status').textContent = 'Saved';
  } catch (error) {
    console.warn('Autosave failed:', error);
    $('status').textContent = 'Not saved';
    toast('This browser could not keep your drawing. Use Save picture.');
  }
  saving = false;
};
const saveAfterPause = later(saveNow, 250);
const saveSoon = () => {
  unsaved = true;
  $('status').textContent = 'Saving';
  saveAfterPause();
};
addEventListener('beforeunload', (e) => {
  if (unsaved || saving) e.preventDefault();
});

// ---------- Zoom and move ----------

const camera = { x: 0, y: 0, zoom: 1, fitted: true };

const showCamera = () => {
  view.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`;
  $('zoom-value').textContent = `${Math.round(camera.zoom * 100)}%`;
  $('hint').style.maxWidth = `${drawing.width * camera.zoom * 0.9}px`;
  $('hint').style.left = `${camera.x + (drawing.width * camera.zoom) / 2}px`;
  $('hint').style.top = `${camera.y + (drawing.height * camera.zoom) / 2}px`;
};

// The free space is whatever the panels leave uncovered.
const fitPaper = () => {
  const phone = matchMedia(PHONE).matches;
  const box = (id) => $(id).getBoundingClientRect();
  const left = phone ? 12 : box('tools').right + 22;
  const right = phone ? innerWidth - 12 : box('side').left - 22;
  const top = box('top').bottom + 20;
  const bottom = (phone ? box('controls') : box('finishes')).top - 26;
  camera.zoom = clamp(Math.min((right - left) / drawing.width, (bottom - top) / drawing.height), 0.05, 1);
  camera.x = (left + right - drawing.width * camera.zoom) / 2;
  camera.y = (top + bottom - drawing.height * camera.zoom) / 2;
  camera.fitted = true;
  showCamera();
};

const zoomAt = (x, y, factor) => {
  const zoom = clamp(camera.zoom * factor, 0.1, 8);
  camera.x = x - ((x - camera.x) * zoom) / camera.zoom;
  camera.y = y - ((y - camera.y) * zoom) / camera.zoom;
  camera.zoom = zoom;
  camera.fitted = false;
  showCamera();
};

const panBy = (dx, dy) => {
  camera.x += dx;
  camera.y += dy;
  camera.fitted = false;
  showCamera();
};

const toPaper = (e) => ({
  x: (e.clientX - camera.x) / camera.zoom,
  y: (e.clientY - camera.y) / camera.zoom,
  time: e.timeStamp,
  pressure: e.pointerType === 'pen' ? e.pressure : null,
});

// ---------- Painting ----------

const showPaper = (rect) => drawing.render(viewCtx, rect);

const canPaint = () => {
  if (drawing.active.visible) return true;
  toast('This layer is hidden. Show it to draw on it.');
  return false;
};

// Remember the painted area so one undo brings it back. Undo and redo both
// swap the stored picture with the one on the layer.
const rememberPaint = (layer, rect, before) => {
  const swap = () => {
    const current = cropCanvas(layer.ctx.canvas, rect);
    layer.ctx.clearRect(rect.x, rect.y, rect.w, rect.h);
    layer.ctx.drawImage(before, rect.x, rect.y);
    before = current;
    layer.unsaved = true;
  };
  history.push({ undo: swap, redo: swap, pixels: rect.w * rect.h });
  layer.unsaved = true;
  changed();
};

// What the pointer is doing: null or { kind, ... }
let action = null;

const beginPaint = (pt) => {
  const current = tool();
  const layer = drawing.active;
  base.globalCompositeOperation = 'copy';
  base.drawImage(layer.ctx.canvas, 0, 0);
  $('hint').hidden = true;
  if (current.id === 'smudge') {
    action = { kind: 'smudge', layer, last: pt, total: null };
    return;
  }
  if (STICKERS.includes(current)) {
    const picture = makeCanvas(1, 1);
    Toys.draw(picture, current.id, hex(), 512);
    action = { kind: 'sticker', layer, picture, opacity: opacity(), end: pt };
    return;
  }
  const shape = SHAPES.includes(current.id);
  const brush = shape || current.id === 'fill' ? SHAPE_PEN : current;
  stroke.begin({ brush, finish: current === ERASER ? FINISHES[0] : finish(), hex: hex(), size: paintSize() });
  action = { kind: shape ? 'shape' : 'stroke', layer, opacity: opacity(), start: pt };
  if (!shape) stroke.start(pt);
};

const movePaint = (pt, straight) => {
  if (action.kind === 'smudge') {
    const { last, layer } = action;
    const steps = Math.ceil(Math.hypot(pt.x - last.x, pt.y - last.y) / Math.max(1, paintSize() * 0.08));
    let from = last;
    for (let i = 1; i <= steps; i++) {
      const to = { x: mix(last.x, pt.x, i / steps), y: mix(last.y, pt.y, i / steps) };
      smudgeStep(layer.ctx, from, to, paintSize(), 0.92 * opacity());
      from = to;
    }
    const r = paintSize();
    const area = unionRect({ x: last.x - r, y: last.y - r, w: r * 2, h: r * 2 }, { x: pt.x - r, y: pt.y - r, w: r * 2, h: r * 2 });
    action.dirty = unionRect(action.dirty, area);
    action.last = pt;
  } else if (action.kind === 'sticker') {
    action.end = pt;
  } else if (action.kind === 'shape') {
    action.end = straight ? straighten(action.start, pt) : pt;
  } else {
    stroke.move(pt);
  }
};

// Shift makes perfect squares, circles and neat 45 degree lines.
const straighten = (a, b) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (tool().id === 'line') {
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    const length = Math.hypot(dx, dy);
    return { x: a.x + Math.cos(angle) * length, y: a.y + Math.sin(angle) * length };
  }
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: a.x + side * Math.sign(dx || 1), y: a.y + side * Math.sign(dy || 1) };
};

const restoreBase = (layer, rect) => {
  layer.ctx.clearRect(rect.x, rect.y, rect.w, rect.h);
  copyRect(layer.ctx, base.canvas, rect);
};

// Show whatever changed since the last frame.
const paintFrame = () => {
  if (action.kind === 'smudge') {
    if (!action.dirty) return;
    const rect = growRect(action.dirty, 1, drawing.width, drawing.height);
    action.dirty = null;
    action.total = unionRect(action.total, rect);
    showPaper(rect);
    return;
  }
  if (action.kind === 'sticker') {
    if (!action.end) return;
    const { layer, end, picture } = action;
    const d = paintSize();
    const spot = growRect({ x: end.x - d / 2, y: end.y - d / 2, w: d, h: d }, 1, drawing.width, drawing.height);
    const rect = unionRect(action.total, spot);
    restoreBase(layer, rect);
    layer.ctx.globalAlpha = action.opacity;
    layer.ctx.drawImage(picture, end.x - d / 2, end.y - d / 2, d, d);
    layer.ctx.globalAlpha = 1;
    action.total = rect;
    action.end = null;
    showPaper(rect);
    return;
  }
  if (action.end) {
    stroke.shape(tool().id, action.start, action.end, settings.filled);
    action.end = null;
  }
  const rect = stroke.compose();
  if (!rect) return;
  action.total = unionRect(action.total, rect);
  restoreBase(action.layer, rect);
  stroke.applyTo(action.layer.ctx, rect, action.opacity);
  showPaper(rect);
};

const endPaint = () => {
  if (action.kind === 'stroke') stroke.end();
  paintFrame();
  const { total, layer } = action;
  action = null;
  if (!total || !total.w || !total.h) return;
  rememberPaint(layer, total, cropCanvas(base.canvas, total));
  if (settings.tool !== 'eraser' && settings.tool !== 'smudge') rememberColour();
};

const cancelPaint = () => {
  if (action.total) {
    restoreBase(action.layer, action.total);
    showPaper(action.total);
  }
  action = null;
};

const fillAt = (pt) => {
  const x = Math.floor(pt.x);
  const y = Math.floor(pt.y);
  if (x < 0 || y < 0 || x >= drawing.width || y >= drawing.height) return;
  const { mask, rect } = drawing.findArea(x, y);
  beginPaint(pt);
  stroke.area(mask, rect);
  action.kind = 'area';
  endPaint();
};

const onePixel = makeCanvas(1, 1).getContext('2d', { willReadFrequently: true });
const pickAt = (pt) => {
  if (pt.x < 0 || pt.y < 0 || pt.x >= drawing.width || pt.y >= drawing.height) return;
  // Read from a copy of one pixel, because reading the big canvas slows it down.
  onePixel.drawImage(view, -Math.floor(pt.x), -Math.floor(pt.y));
  const [r, g, b] = onePixel.getImageData(0, 0, 1, 1).data;
  setColour(rgbToHsv([r, g, b]));
};

// ---------- Pointer input ----------

const pointers = new Map();
let spaceHeld = false;

const tick = () => {
  if (action?.layer) {
    if (action.kind === 'stroke' && stroke.brush.continuous) stroke.hold();
    paintFrame();
    requestAnimationFrame(tick);
  }
};

const pinchState = () => {
  const [a, b] = [...pointers.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
};

stage.addEventListener('pointerdown', (e) => {
  if (openSheet()) return showSheet(null);
  // A pen always wins over a resting hand.
  if (e.pointerType === 'touch' && action?.pen) return;
  if (e.pointerType === 'pen' && action?.layer) cancelPaint();
  if (e.pointerType === 'mouse' && e.button > 1) return;
  e.preventDefault();
  document.activeElement?.blur();
  stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (e.pointerType === 'touch' && pointers.size === 2) {
    if (action?.layer) cancelPaint();
    action = { kind: 'pinch', last: pinchState() };
    stage.classList.remove('moving');
    return;
  }
  if (action) return;

  const pt = toPaper(e);
  if (settings.tool === 'move' || spaceHeld || e.button === 1) {
    action = { kind: 'pan', x: e.clientX, y: e.clientY };
    stage.classList.add('moving');
  } else if (settings.tool === 'pick' || e.altKey) {
    action = { kind: 'pick' };
    pickAt(pt);
  } else if (canPaint()) {
    if (settings.tool === 'fill') return fillAt(pt);
    beginPaint(pt);
    action.pointer = e.pointerId;
    action.pen = e.pointerType === 'pen';
    requestAnimationFrame(tick);
  }
});

stage.addEventListener('pointermove', (e) => {
  moveRing(e);
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!action) return;
  if (action.kind === 'pinch') {
    if (pointers.size < 2) return;
    const now = pinchState();
    panBy(now.x - action.last.x, now.y - action.last.y);
    zoomAt(now.x, now.y, now.gap / action.last.gap);
    action.last = now;
  } else if (action.kind === 'pan') {
    panBy(e.clientX - action.x, e.clientY - action.y);
    Object.assign(action, { x: e.clientX, y: e.clientY });
  } else if (action.kind === 'pick') {
    pickAt(toPaper(e));
  } else if (action.pointer === e.pointerId) {
    const events = e.getCoalescedEvents?.() ?? [];
    for (const each of events.length ? events : [e]) movePaint(toPaper(each), e.shiftKey);
  }
});

const pointerEnd = (e) => {
  if (!pointers.delete(e.pointerId) || !action) return;
  if (action.kind === 'pinch') {
    if (!pointers.size) action = null;
  } else if (action.kind === 'pan') {
    action = null;
    stage.classList.remove('moving');
  } else if (action.kind === 'pick') {
    action = null;
    rememberColour();
    if (settings.tool === 'pick') chooseTool(lastBrush);
  } else if (action.pointer === e.pointerId) {
    if (e.type === 'pointercancel') cancelPaint();
    else endPaint();
  }
};
stage.addEventListener('pointerup', pointerEnd);
stage.addEventListener('pointercancel', pointerEnd);
stage.addEventListener('contextmenu', (e) => e.preventDefault());

stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomAt(e.clientX, e.clientY, Math.exp(-clamp(e.deltaY, -120, 120) * 0.0018));
}, { passive: false });

// A circle that shows how big the brush is.
const moveRing = (e) => {
  const sized = tool().size && e.pointerType !== 'touch';
  $('ring').hidden = !sized;
  if (!sized) return;
  const d = Math.max(paintSize() * camera.zoom, 4);
  $('ring').style.width = $('ring').style.height = `${d}px`;
  $('ring').style.transform = `translate(${e.clientX - d / 2}px, ${e.clientY - d / 2}px)`;
};
stage.addEventListener('pointerleave', () => { $('ring').hidden = true; });

// ---------- Undoable changes to layers and paper ----------

// Runs apply() now and again on redo. revert() puts things back.
const undoable = (apply, revert, pixels = 0) => {
  apply();
  history.push({ undo: revert, redo: apply, pixels });
  everythingChanged();
};

// Swap the whole stack of layers, for adding, deleting, moving and clearing.
const setLayers = (layers, active) => {
  const before = { layers: drawing.layers, active: drawing.active };
  const use = (next) => () => {
    drawing.layers = next.layers;
    drawing.active = next.active;
    next.layers.forEach((l) => { if (!before.layers.includes(l) || !layers.includes(l)) l.unsaved = true; });
  };
  const removed = before.layers.filter((l) => !layers.includes(l)).length;
  undoable(use({ layers, active }), use(before), removed * drawing.width * drawing.height);
};

const setLayerValue = (layer, key, value, before = layer[key]) => {
  undoable(() => { layer[key] = value; }, () => { layer[key] = before; });
};

const setPaper = (change) => {
  const before = drawing.paper;
  const after = { ...before, ...change };
  undoable(() => { drawing.paper = after; }, () => { drawing.paper = before; });
};

// After painting: refresh the small things and save.
const changed = () => {
  $('undo').disabled = !history.done.length;
  $('redo').disabled = !history.undone.length;
  showThumbnails();
  saveSoon();
};

const everythingChanged = () => {
  showPaper();
  showLayers();
  showPaperChoices();
  showSamplesSoon();
  changed();
};

const step = (direction) => {
  if (action || !history[direction === 'undo' ? 'done' : 'undone'].length) return;
  history[direction]();
  everythingChanged();
};

// ---------- Choosing tools, finishes and colours ----------

const toyButton = ({ id, name, premium }, choose) => {
  const button = document.createElement('button');
  button.dataset.id = id;
  const icon = document.createElement('canvas');
  icon.dataset.icon = id;
  button.append(icon, name);
  if (premium) {
    const lock = document.createElement('canvas');
    lock.dataset.icon = 'lock';
    lock.className = 'lock';
    button.append(lock);
  }
  button.onclick = () => {
    if (premium && !settings.premium) return showPremium();
    choose(id);
    showSheet(null);
  };
  return button;
};

const press = (container, id) => {
  for (const b of container.querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.id === id);
};

const chooseTool = (id) => {
  if (action) return;
  settings.tool = id;
  if (!['pick', 'move', 'eraser', 'smudge'].includes(id) && !tool().premium) lastBrush = id;
  press($('tools'), id);
  stage.classList.toggle('move', id === 'move');
  $('size').disabled = !tool().size;
  $('size').value = Math.sqrt((size() - 1) / 299) * 100;
  $('size-value').textContent = tool().size ? Math.round(size()) : '';
  $('opacity').value = opacity() * 100;
  $('opacity-value').textContent = `${Math.round(opacity() * 100)}%`;
  showSamplesSoon();
  saveSoon();
};

const chooseFinish = (id) => {
  settings.finish = id;
  press($('finish-list'), id);
  $('own-colour').hidden = !finish().ownColour;
  $('own-colour').textContent = `${finish().name} has its own colour. Pick another finish to use yours.`;
  showSamplesSoon();
  saveSoon();
};

const setColour = (colour) => {
  // Greys have no hue of their own, so keep the last one.
  if (!colour.s || !colour.v) colour.h = settings.colour.h;
  settings.colour = colour;
  const code = hex();
  $('shade').style.setProperty('--hue', colour.h);
  $('shade').firstElementChild.style.left = `${colour.s * 100}%`;
  $('shade').firstElementChild.style.top = `${(1 - colour.v) * 100}%`;
  $('shade').setAttribute('aria-valuetext', `${Math.round(colour.s * 100)}% strong, ${Math.round(colour.v * 100)}% bright`);
  $('shade').setAttribute('aria-valuenow', Math.round(colour.v * 100));
  $('hue').value = colour.h;
  $('swatch').style.background = code;
  if (document.activeElement !== $('hex')) $('hex').value = code;
  $('hex').classList.remove('wrong');
  showSamplesSoon();
  saveSoon();
};

const dots = (container, colours, choose) => {
  container.replaceChildren(...colours.map((code) => {
    const b = document.createElement('button');
    b.style.background = code;
    b.title = code;
    b.setAttribute('aria-label', `Colour ${code}`);
    b.onclick = () => choose(code);
    return b;
  }));
};
const useCode = (code) => setColour(rgbToHsv(hexToRgb(code)));

const rememberColour = () => {
  if (settings.recent[0] === hex()) return;
  settings.recent = [hex(), ...settings.recent.filter((c) => c !== hex())].slice(0, 16);
  dots($('recent-list'), settings.recent, useCode);
};

// ---------- Live samples, painted by the real engine ----------

const sampleStroke = new Stroke(300, 104);
const paintSample = (canvas, brush, finishUsed, width, alpha) => {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  sampleStroke.begin({ brush, finish: finishUsed, hex: hex(), size: width, seed: 5 });
  const point = (t) => ({ x: w * (0.14 + 0.72 * t), y: h * (0.5 - 0.24 * Math.sin(t * Math.PI * 2)), time: t * 600, pressure: 0.35 + 0.6 * Math.sin(t * Math.PI) });
  sampleStroke.start(point(0));
  for (let i = 1; i <= 24; i++) sampleStroke.move(point(i / 24));
  sampleStroke.end();
  sampleStroke.compose();
  ctx.fillStyle = brush === ERASER ? CANDY.strawberry : drawing.paper.colour;
  ctx.fillRect(0, 0, w, h);
  sampleStroke.applyTo(ctx, { x: 0, y: 0, w, h }, alpha);
};

const showSamples = () => {
  const brush = BRUSHES.includes(tool()) || tool() === ERASER ? tool() : SHAPE_PEN;
  paintSample($('sample'), brush, brush === ERASER ? FINISHES[0] : finish(), clamp(size(), 2, 62), opacity());
  for (const button of $('finish-list').children) {
    paintSample(button.firstElementChild, BRUSHES[1], FINISHES.find((f) => f.id === button.dataset.id), 34, 1);
  }
  if (Toys.dressed === hex()) return;
  Toys.dressed = hex();
  Toys.dress(hex());
  for (const icon of document.querySelectorAll('.toys [data-icon], #tabs [data-icon], #pick-button [data-icon]')) {
    Toys.draw(icon, icon.dataset.icon, hex());
  }
};
const showSamplesSoon = later(showSamples, 120);

// ---------- Layers list ----------

const iconKey = (icon, label, onclick, disabled = false) => {
  const b = document.createElement('button');
  b.className = 'key';
  b.setAttribute('aria-label', label);
  b.title = label;
  b.disabled = disabled;
  const canvas = document.createElement('canvas');
  canvas.dataset.icon = icon;
  Toys.draw(canvas, icon, hex());
  b.append(canvas);
  b.onclick = onclick;
  return b;
};

const moveLayer = (layer, by) => {
  const order = [...drawing.layers];
  const from = order.indexOf(layer);
  order.splice(from, 1);
  order.splice(from + by, 0, layer);
  setLayers(order, layer);
};

// There is always one layer, so deleting the last one leaves a fresh, empty one.
const deleteLayer = (layer) => {
  const i = drawing.layers.indexOf(layer);
  const rest = drawing.layers.filter((l) => l !== layer);
  if (!rest.length) rest.push(drawing.createLayer('Layer 1'));
  setLayers(rest, rest[Math.max(0, i - 1)]);
  toast(`${layer.name} deleted. Undo brings it back.`);
};

const wordKey = (icon, word, label, onclick, disabled) => {
  const b = iconKey(icon, label, onclick, disabled);
  b.append(word);
  return b;
};

const showLayers = () => {
  const { layers, active } = drawing;
  $('layer-list').replaceChildren(...[...layers].reverse().map((layer) => {
    const row = document.createElement('li');
    const i = layers.indexOf(layer);
    row.classList.toggle('active', layer === active);
    const name = document.createElement('button');
    name.className = 'name plain';
    name.setAttribute('aria-pressed', layer === active);
    const thumb = document.createElement('canvas');
    thumb.className = 'thumb';
    thumb.width = Math.round(drawing.width / 14);
    thumb.height = Math.round(drawing.height / 14);
    name.append(thumb, layer.name);
    name.onclick = () => {
      drawing.active = layer;
      showLayers();
      showThumbnails();
      saveSoon();
    };
    row.append(
      iconKey(layer.visible ? 'eye' : 'hidden', layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`, () => setLayerValue(layer, 'visible', !layer.visible)),
      name,
    );
    if (layer === active) {
      const actions = document.createElement('div');
      actions.className = 'actions';
      actions.append(
        wordKey('up', 'Up', 'Move layer up', () => moveLayer(layer, 1), i === layers.length - 1),
        wordKey('down', 'Down', 'Move layer down', () => moveLayer(layer, -1), i === 0),
        wordKey('trash', 'Delete', 'Delete layer', () => deleteLayer(layer)),
      );
      row.append(actions);
    }
    return row;
  }));
  // Moving only means something with two layers or more.
  $('layer-list').classList.toggle('single', layers.length === 1);
  $('layer-add').disabled = layers.length >= MAX_LAYERS;
  $('layer-opacity').value = active.opacity * 100;
  $('layer-opacity-value').textContent = `${Math.round(active.opacity * 100)}%`;
};

const showThumbnails = () => {
  const layers = [...drawing.layers].reverse();
  document.querySelectorAll('.thumb').forEach((thumb, i) => {
    const ctx = thumb.getContext('2d');
    ctx.fillStyle = drawing.paper.colour;
    ctx.fillRect(0, 0, thumb.width, thumb.height);
    ctx.drawImage(layers[i].ctx.canvas, 0, 0, thumb.width, thumb.height);
  });
};

// ---------- Paper and phone panels ----------

const showPaperChoices = () => {
  $('paper-colour').value = drawing.paper.colour;
  press($('paper-textures'), drawing.paper.texture);
};

const openSheet = () => document.querySelector('.sheet.open');
const showSheet = (id) => {
  for (const sheet of document.querySelectorAll('.sheet')) sheet.classList.toggle('open', sheet.id === id);
  for (const tab of $('tabs').children) tab.setAttribute('aria-expanded', tab.dataset.sheet === id);
};

// ---------- Premium ----------

// The site only knows the code's fingerprint, so the code is not in this file.
const isPremiumCode = async (code) => {
  const bytes = new TextEncoder().encode(code.trim().toUpperCase());
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('') === SHOP.codeHash;
};

const showLocks = () => document.body.classList.toggle('premium', settings.premium);

const showPremium = () => {
  showLocks();
  $('premium-on').hidden = !settings.premium;
  $('premium-off').hidden = settings.premium;
  $('premium-buy').hidden = !SHOP.link;
  $('premium-buy').href = SHOP.link;
  $('premium-soon').hidden = Boolean(SHOP.link);

  const preview = $('premium-preview').getContext('2d');
  preview.clearRect(0, 0, 640, 400);
  FINISHES.filter((f) => f.premium).forEach((f, i) => {
    const sample = makeCanvas(160, 96);
    paintSample(sample, BRUSHES[1], f, 40, 1);
    preview.drawImage(sample, i * 160, 0);
  });
  STICKERS.forEach((sticker, i) => {
    const picture = makeCanvas(1, 1);
    Toys.draw(picture, sticker.id, hex());
    preview.drawImage(picture, (i % 4) * 160 + 8, 104 + Math.floor(i / 4) * 148, 144, 144);
  });
  if (!$('premium-dialog').open) $('premium-dialog').showModal();
};

// ---------- Button sounds ----------

let audio;
const popSound = (pitch = 1) => {
  if (!settings.sound) return;
  audio ||= new AudioContext();
  audio.resume();
  const now = audio.currentTime;
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.type = 'sine';
  tone.frequency.setValueAtTime(420 * pitch, now);
  tone.frequency.exponentialRampToValueAtTime(980 * pitch, now + 0.07);
  volume.gain.setValueAtTime(0.0001, now);
  volume.gain.exponentialRampToValueAtTime(0.16, now + 0.012);
  volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
  tone.connect(volume).connect(audio.destination);
  tone.start(now);
  tone.stop(now + 0.15);
};

const showSound = () => {
  $('sound-button').setAttribute('aria-pressed', settings.sound);
  Toys.draw($('sound-button').firstElementChild, settings.sound ? 'sound' : 'mute', hex());
};

// ---------- Connecting the buttons ----------

const savePicture = () => {
  const picture = makeCanvas(drawing.width, drawing.height);
  drawing.render(picture.getContext('2d'));
  picture.toBlob((blob) => {
    if (!blob) return toast('The picture could not be made. Try again.');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'squiggly.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    toast(`Picture saved to your downloads, ${drawing.width} by ${drawing.height} pixels`);
  });
};

const connect = () => {
  $('brush-list').append(...BRUSHES.map((b) => toyButton(b, chooseTool)));
  $('tool-list').append(...TOOLS.map((t) => toyButton(t, chooseTool)));
  $('sticker-list').append(...STICKERS.map((s) => toyButton(s, chooseTool)));
  $('finish-list').append(...FINISHES.map((f) => {
    const button = toyButton(f, chooseFinish);
    const sample = button.firstElementChild;
    delete sample.dataset.icon;
    Object.assign(sample, { width: 192, height: 104 });
    return button;
  }));
  for (const icon of document.querySelectorAll('[data-icon]')) Toys.draw(icon, icon.dataset.icon, hex());
  for (const key of document.querySelectorAll('.key[aria-label]')) key.title = key.getAttribute('aria-label');

  $('size').oninput = (e) => {
    settings.sizes[tool().id] = 1 + (e.target.value / 100) ** 2 * 299;
    $('size-value').textContent = Math.round(size());
    showSamplesSoon();
    saveSoon();
  };
  $('opacity').oninput = (e) => {
    settings.opacities[tool().id] = e.target.value / 100;
    $('opacity-value').textContent = `${e.target.value}%`;
    showSamplesSoon();
    saveSoon();
  };
  $('filled').onchange = (e) => {
    settings.filled = e.target.checked;
    saveSoon();
  };

  const shade = $('shade');
  const shadeAt = (e) => {
    const box = shade.getBoundingClientRect();
    setColour({ h: settings.colour.h, s: clamp((e.clientX - box.left) / box.width, 0, 1), v: clamp(1 - (e.clientY - box.top) / box.height, 0, 1) });
  };
  shade.onpointerdown = (e) => {
    shade.setPointerCapture(e.pointerId);
    shadeAt(e);
  };
  shade.onpointermove = (e) => { if (shade.hasPointerCapture(e.pointerId)) shadeAt(e); };
  shade.onkeydown = (e) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!move) return;
    e.preventDefault();
    const { h, s, v } = settings.colour;
    setColour({ h, s: clamp(s + move[0] * 0.02, 0, 1), v: clamp(v + move[1] * 0.02, 0, 1) });
  };
  $('hue').oninput = (e) => setColour({ ...settings.colour, h: Number(e.target.value) });
  $('hex').oninput = (e) => {
    const code = `#${e.target.value.trim().replace('#', '')}`.toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(code)) useCode(code);
    else e.target.classList.add('wrong');
  };
  $('hex').onblur = () => {
    $('hex').value = hex();
    $('hex').classList.remove('wrong');
  };
  $('pick-button').onclick = () => {
    chooseTool('pick');
    showSheet(null);
    toast('Tap the paper to pick its colour');
  };
  const showPalette = () => dots($('palette-list'), PALETTES[settings.palette], useCode);
  $('palette').append(...Object.keys(PALETTES).map((name) => new Option(name)));
  $('palette').value = settings.palette;
  $('palette').onchange = (e) => {
    settings.palette = e.target.value;
    showPalette();
    saveSoon();
  };
  showPalette();
  dots($('recent-list'), settings.recent, useCode);

  $('undo').onclick = () => step('undo');
  $('redo').onclick = () => step('redo');
  $('zoom-in').onclick = () => zoomAt(innerWidth / 2, innerHeight / 2, 1.25);
  $('zoom-out').onclick = () => zoomAt(innerWidth / 2, innerHeight / 2, 0.8);
  $('zoom-fit').onclick = fitPaper;
  $('save-button').onclick = savePicture;
  $('sound-button').onclick = () => {
    settings.sound = !settings.sound;
    showSound();
    saveSoon();
  };
  $('premium-button').onclick = showPremium;
  $('premium-form').onsubmit = async (e) => {
    e.preventDefault();
    const right = await isPremiumCode($('premium-code').value);
    $('premium-wrong').hidden = right;
    if (!right) return;
    settings.premium = true;
    showPremium();
    saveSoon();
  };
  $('mascot-button').onclick = () => Toys.hop();

  $('layer-add').onclick = () => {
    const layer = drawing.createLayer();
    const order = [...drawing.layers];
    order.splice(order.indexOf(drawing.active) + 1, 0, layer);
    setLayers(order, layer);
  };
  let opacityBefore = null;
  $('layer-opacity').oninput = (e) => {
    opacityBefore ??= drawing.active.opacity;
    drawing.active.opacity = e.target.value / 100;
    $('layer-opacity-value').textContent = `${e.target.value}%`;
    showPaper();
  };
  $('layer-opacity').onchange = () => {
    setLayerValue(drawing.active, 'opacity', drawing.active.opacity, opacityBefore ?? drawing.active.opacity);
    opacityBefore = null;
  };

  dots($('paper-colours'), PAPER_COLOURS, (colour) => setPaper({ colour }));
  $('paper-colour').onchange = (e) => setPaper({ colour: e.target.value });
  $('paper-textures').append(...Object.entries(TEXTURE_NAMES).map(([id, name]) => {
    const b = document.createElement('button');
    b.dataset.id = id;
    b.textContent = name;
    b.onclick = () => setPaper({ texture: id });
    return b;
  }));
  $('paper-button').onclick = () => $('paper-dialog').showModal();
  $('clear-button').onclick = () => {
    $('clear-dialog').returnValue = '';
    $('clear-dialog').showModal();
  };
  $('clear-dialog').onclose = (e) => {
    const { active } = drawing;
    if (e.target.returnValue === 'layer') {
      const before = cropCanvas(active.ctx.canvas, drawing.fullRect());
      active.ctx.clearRect(0, 0, drawing.width, drawing.height);
      rememberPaint(active, drawing.fullRect(), before);
      showPaper();
    } else if (e.target.returnValue === 'all') {
      const layer = drawing.createLayer('Layer 1');
      setLayers([layer], layer);
    }
  };

  for (const tab of $('tabs').children) {
    tab.onclick = () => showSheet(openSheet()?.id === tab.dataset.sheet ? null : tab.dataset.sheet);
  }

  // Sounds. Capture runs first, so turning sound off still says goodbye.
  document.addEventListener('click', (e) => {
    const button = e.target.closest('button, a.key, .switch input');
    if (!button) return;
    if (e.detail) button.blur(); // after a mouse click, Space should move the paper
    const row = [...button.parentElement.children];
    popSound(1 + (row.indexOf(button) % 8) * 0.06);
  }, true);

  // Squiggly watches the mouse, but not while you draw.
  let looking = false;
  addEventListener('pointermove', (e) => {
    if (action || looking || e.pointerType !== 'mouse') return;
    looking = true;
    requestAnimationFrame(() => {
      looking = false;
      if (!action) Toys.look((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    });
  });

  addEventListener('keydown', (e) => {
    const typing = e.target.matches('input[type="text"], select');
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !typing && 'zys'.includes(key)) {
      e.preventDefault();
      if (key === 's') savePicture();
      else step(key === 'y' || e.shiftKey ? 'redo' : 'undo');
    } else if (e.key === ' ' && !e.target.closest('button, input, select, dialog')) {
      e.preventDefault();
      spaceHeld = true;
    } else if ('[]'.includes(e.key) && !typing && tool().size) {
      settings.sizes[tool().id] = clamp(size() * (e.key === ']' ? 1.15 : 0.87), 1, 300);
      chooseTool(tool().id);
    }
  });
  addEventListener('keyup', (e) => { if (e.key === ' ') spaceHeld = false; });
  addEventListener('resize', () => { if (camera.fitted) fitPaper(); });
};

// ---------- Start ----------

const newDrawing = () => {
  // Big enough to print on a computer, smaller on phones to save memory.
  const [long, short] = coarse ? [1600, 1200] : [2400, 1800];
  const upright = innerHeight > innerWidth;
  const fresh = new Drawing(upright ? short : long, upright ? long : short);
  fresh.active = fresh.createLayer();
  fresh.layers.push(fresh.active);
  return fresh;
};

const start = async () => {
  let saved = null;
  try {
    saved = await Storage.load();
  } catch (error) {
    console.warn('Could not open the saved drawing:', error);
    toast('Your last drawing could not be opened, so this is a new page.');
  }
  drawing = saved?.drawing ?? newDrawing();
  Object.assign(settings, saved?.settings);
  $('hint').hidden = Boolean(saved);

  const { width, height } = drawing;
  view.width = width;
  view.height = height;
  stroke = new Stroke(width, height);
  base = makeCanvas(width, height).getContext('2d');

  connect();
  $('filled').checked = settings.filled;
  setColour(settings.colour);
  chooseFinish(settings.finish);
  chooseTool(settings.tool);
  showSound();
  showLocks();
  everythingChanged();
  fitPaper();
  document.fonts.ready.then(() => { if (camera.fitted) fitPaper(); });
  Toys.hop();
};

start();

// Lets people install Squiggly on a phone and draw without internet. Some
// browsers block this, and then Squiggly simply needs the internet to open.
if (location.protocol === 'https:') navigator.serviceWorker?.register('sw.js').catch(() => {});
