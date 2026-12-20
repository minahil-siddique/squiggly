// Every icon is a small 3D toy, built from simple shapes with Three.js and
// photographed once onto a normal canvas. Only the mascot moves, and it never
// animates while someone is drawing, so the pens stay fast.

const CANDY = {
  strawberry: '#ff7fae', lemon: '#ffd04f', mint: '#5fd9b4', sky: '#66b8ff', grape: '#a98bff',
  peach: '#ffc49b', tangerine: '#ff9d5c', cream: '#fff6e9', plum: '#4b2e5e', silver: '#d9dfea',
};

const Toys = (() => {
  const SIZE = 168;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    document.documentElement.classList.add('no-3d'); // the buttons show words instead
    return { draw() {}, look() {}, hop() {}, dress() {} };
  }
  renderer.setSize(SIZE, SIZE, false);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(19, 1, 0.1, 30);
  camera.position.set(0, 0.35, 7);
  camera.lookAt(0, 0, 0);
  scene.add(new THREE.HemisphereLight('#ffffff', '#e8c9ff', 2.1));
  const sun = new THREE.DirectionalLight('#ffffff', 2.4);
  sun.position.set(-3, 5, 5);
  const side = new THREE.DirectionalLight('#ffd9ec', 0.8);
  side.position.set(4, -1, 3);
  scene.add(sun, side);

  // ---------- Shape helpers ----------

  const paint = (colour) => new THREE.MeshPhysicalMaterial({ color: colour, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.18 });
  const mesh = (geometry, colour, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, paint(colour));
    m.position.set(x, y, z);
    return m;
  };
  const ball = (colour, r, x, y, z) => mesh(new THREE.SphereGeometry(r, 32, 24), colour, x, y, z);
  const pill = (colour, r, length, x, y, z) => mesh(new THREE.CapsuleGeometry(r, length, 10, 28), colour, x, y, z);
  const tube = (colour, top, bottom, h, x, y, z) => mesh(new THREE.CylinderGeometry(top, bottom, h, 36), colour, x, y, z);
  const ring = (colour, r, thick, arc = Math.PI * 2) => mesh(new THREE.TorusGeometry(r, thick, 16, 40, arc), colour);
  const slab = (colour, w, h, depth, radius = 0.2) => {
    const s = new THREE.Shape();
    const x = w / 2 - radius;
    const y = h / 2 - radius;
    s.absarc(x, y, radius, 0, Math.PI / 2);
    s.absarc(-x, y, radius, Math.PI / 2, Math.PI);
    s.absarc(-x, -y, radius, Math.PI, Math.PI * 1.5);
    s.absarc(x, -y, radius, Math.PI * 1.5, Math.PI * 2);
    return puff(s, colour, depth);
  };
  const puff = (shape, colour, depth) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelSize: 0.08, bevelThickness: 0.1, bevelSegments: 6, curveSegments: 20 });
    g.translate(0, 0, -depth / 2);
    return mesh(g, colour);
  };
  const group = (...parts) => new THREE.Group().add(...parts);
  const turn = (object, x = 0, y = 0, z = 0) => {
    object.rotation.set(x, y, z);
    return object;
  };
  const at = (object, x, y, z = 0) => {
    object.position.set(x, y, z);
    return object;
  };
  const stretch = (object, x, y, z) => {
    object.scale.set(x, y, z);
    return object;
  };

  // Two shiny eyes, a smile and pink cheeks.
  const face = (x, y, z, s = 1) => {
    const eye = (side) => group(
      stretch(ball(CANDY.plum, 0.085, side * 0.17, 0, 0), 1, 1.2, 0.6),
      ball('#ffffff', 0.03, side * 0.17 - 0.025, 0.045, 0.05),
    );
    const cheek = (side) => stretch(ball('#ff9cc0', 0.075, side * 0.29, -0.11, -0.03), 1, 0.65, 0.4);
    const smile = turn(ring(CANDY.plum, 0.065, 0.02, Math.PI), 0, 0, Math.PI);
    smile.position.set(0, -0.06, 0.02);
    return stretch(at(group(eye(-1), eye(1), cheek(-1), cheek(1), smile), x, y, z), s, s, s);
  };

  // Pens and brushes are built upright, then leaned over like a held pencil.
  const held = (...parts) => stretch(turn(group(...parts), 0.1, 0, -0.5), 0.84, 0.84, 0.84);
  const arrow = (colour) => group(tube(colour, 0.17, 0.17, 0.75, 0, -0.28), mesh(new THREE.ConeGeometry(0.46, 0.62, 36), colour, 0, 0.38));
  const bentArrow = (colour, direction) => {
    const arc = turn(ring(colour, 0.56, 0.17, Math.PI * 1.25), 0, 0, -Math.PI * 0.35);
    const head = at(turn(mesh(new THREE.ConeGeometry(0.38, 0.55, 32), colour), 0, 0, Math.PI * 0.95), -0.56, -0.12);
    head.position.y = 0.0;
    arc.rotation.z = -Math.PI * 0.25;
    return stretch(at(group(arc, head), 0, -0.05), direction, 1, 1);
  };
  const cross = (colour) => group(pill(colour, 0.2, 1), turn(pill(colour, 0.2, 1), 0, 0, Math.PI / 2));
  const eyeball = (iris) => group(
    stretch(ball('#ffffff', 0.85), 1.1, 0.8, 0.6), ball(iris, 0.38, 0, 0, 0.36),
    ball(CANDY.plum, 0.2, 0, 0, 0.6), ball('#ffffff', 0.08, -0.12, 0.13, 0.78),
  );
  const speaker = (colour) => group(
    turn(tube(colour, 0.68, 0.24, 0.7, -0.1, 0), 0, 0, -Math.PI / 2), at(slab(colour, 0.42, 0.55, 0.4, 0.12), -0.52, 0),
  );
  const bin = () => group(
    tube(CANDY.grape, 0.58, 0.46, 1.1, 0, -0.2), tube('#c6b2ff', 0.7, 0.7, 0.16, 0, 0.44),
    at(ring('#c6b2ff', 0.18, 0.06), 0, 0.58), face(0, -0.12, 0.55, 1.05),
  );
  const droplet = (colour) => {
    const profile = Array.from({ length: 30 }, (_, i) => {
      const t = (i / 29) * Math.PI;
      return new THREE.Vector2(0.78 * Math.sin(t) * Math.pow(Math.sin(t / 2), 1.5), 0.95 * Math.cos(t));
    });
    return mesh(new THREE.LatheGeometry(profile, 40), colour);
  };

  const star = () => {
    const s = new THREE.Shape(Array.from({ length: 10 }, (_, i) => {
      const r = i % 2 ? 0.48 : 0.92;
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r);
    }));
    return turn(group(puff(s, CANDY.lemon, 0.3), face(0, -0.02, 0.28, 1.15)), 0.1, -0.15);
  };

  // ---------- The toys ----------
  // `c` is the colour being painted with, so tips always match the paint.

  const MODELS = {
    pencil: (c) => held(
      tube(CANDY.lemon, 0.36, 0.36, 1.1, 0, 0.18), tube(CANDY.peach, 0.36, 0.13, 0.42, 0, -0.58), tube(c, 0.13, 0.02, 0.2, 0, -0.89),
      tube(CANDY.silver, 0.38, 0.38, 0.16, 0, 0.8), pill(CANDY.strawberry, 0.34, 0.05, 0, 0.98), face(0, 0.25, 0.36),
    ),
    pen: (c) => held(
      pill(CANDY.grape, 0.34, 0.95, 0, 0.35), tube(CANDY.lemon, 0.36, 0.36, 0.12, 0, -0.18),
      tube(CANDY.silver, 0.3, 0.07, 0.55, 0, -0.55), ball(c, 0.1, 0, -0.86), face(0, 0.42, 0.34),
    ),
    calligraphy: (c) => held(
      pill(CANDY.mint, 0.3, 0.95, 0, 0.4), tube(CANDY.plum, 0.32, 0.32, 0.14, 0, -0.14),
      stretch(tube(CANDY.lemon, 0.42, 0.06, 0.62, 0, -0.5), 1, 1, 0.35), stretch(ball(c, 0.12, 0, -0.84), 1, 1, 0.5), face(0, 0.45, 0.3),
    ),
    marker: (c) => held(
      tube(CANDY.sky, 0.44, 0.44, 1.05, 0, 0.3), tube('#ffffff', 0.45, 0.45, 0.2, 0, -0.2), tube(CANDY.sky, 0.4, 0.26, 0.22, 0, -0.42),
      at(slab(c, 0.22, 0.26, 0.12, 0.06), 0, -0.64), pill(c, 0.4, 0.02, 0, 0.78), face(0, 0.32, 0.44),
    ),
    brush: (c) => held(
      pill(CANDY.strawberry, 0.2, 0.95, 0, 0.62), tube(CANDY.silver, 0.26, 0.34, 0.34, 0, -0.06),
      turn(stretch(at(droplet(c), 0, -0.55), 0.6, 0.62, 0.6), Math.PI), face(0, 0.5, 0.2, 0.8),
    ),
    watercolour: (c) => group(droplet(c), face(0, -0.28, 0.72, 1.25)),
    crayon: (c) => held(
      tube(c, 0.4, 0.4, 1.3, 0, 0.2), tube(c, 0.36, 0.14, 0.42, 0, -0.66),
      tube(CANDY.cream, 0.415, 0.415, 0.82, 0, 0.2), face(0, 0.22, 0.42, 1.05),
    ),
    chalk: (c) => group(
      turn(pill(mixHex(c, 0.55), 0.36, 0.85), 0, 0, -0.75), at(turn(face(0, 0, 0, 1), 0, 0, 0), 0, 0.02, 0.36),
      ball(mixHex(c, 0.7), 0.12, -0.75, -0.72), ball(mixHex(c, 0.7), 0.08, -0.45, -0.86), ball(mixHex(c, 0.7), 0.07, -0.95, -0.45),
    ),
    airbrush: (c) => group(
      ball(mixHex(c, 0.35), 0.55, -0.1, -0.05), ball(mixHex(c, 0.35), 0.42, -0.62, -0.2), ball(mixHex(c, 0.35), 0.45, 0.5, -0.16),
      ball(mixHex(c, 0.35), 0.4, 0.25, 0.32), face(-0.05, -0.05, 0.52, 1.15),
    ),
    spray: (c) => group(
      tube(CANDY.tangerine, 0.48, 0.48, 1.05, 0.1, -0.35), stretch(ball(CANDY.silver, 0.46, 0.1, 0.18), 1, 0.55, 1), tube(c, 0.17, 0.2, 0.28, 0.1, 0.56),
      ball(c, 0.1, -0.42, 0.62), ball(c, 0.07, -0.66, 0.8), ball(c, 0.07, -0.68, 0.52), face(0.1, -0.3, 0.48, 1.1),
    ),
    eraser: () => turn(group(
      at(slab(CANDY.strawberry, 0.72, 0.85, 0.5), -0.42, 0), at(slab(CANDY.cream, 0.85, 0.87, 0.52, 0.12), 0.32, 0), face(0.3, 0, 0.4, 1.05),
    ), 0.15, -0.25, 0.3),
    smudge: () => turn(group(
      pill(CANDY.peach, 0.34, 0.75, 0, 0.1), stretch(ball('#ffb1cb', 0.24, 0, -0.32, 0.24), 1, 1.2, 0.5),
      tube(CANDY.sky, 0.46, 0.46, 0.32, 0, 0.78), face(0, 0.2, 0.33, 0.95),
    ), 0.1, 0, -0.45),
    fill: (c) => turn(group(
      tube(CANDY.mint, 0.68, 0.5, 1, 0, -0.2), tube('#d7fff1', 0.73, 0.73, 0.12, 0, 0.32), tube(c, 0.6, 0.6, 0.06, 0, 0.38),
      at(ring(CANDY.silver, 0.64, 0.055, Math.PI), 0, 0.38, -0.05), pill(c, 0.12, 0.3, 0.48, 0.12, 0.42), face(-0.05, -0.25, 0.58, 1.15),
    ), 0.35, 0, 0.12),
    pick: (c) => held(
      ball(CANDY.strawberry, 0.4, 0, 0.8), tube(CANDY.lemon, 0.36, 0.36, 0.16, 0, 0.42), tube('#e8f6ff', 0.24, 0.2, 0.75, 0, 0),
      tube(c, 0.2, 0.06, 0.36, 0, -0.54), ball(c, 0.12, 0, -0.9), face(0, 0.82, 0.37, 0.9),
    ),
    line: () => group(turn(pill(CANDY.sky, 0.15, 1.35), 0, 0, -0.85), ball(CANDY.strawberry, 0.27, -0.66, -0.58), ball(CANDY.lemon, 0.27, 0.66, 0.58)),
    rectangle: () => turn(group(slab(CANDY.lemon, 1.25, 1.1, 0.35), face(0, 0, 0.3, 1.3)), 0.1, -0.2),
    ellipse: () => group(ball(CANDY.mint, 0.82), face(0, 0, 0.78, 1.3)),
    triangle: () => {
      const s = new THREE.Shape([new THREE.Vector2(0, 0.78), new THREE.Vector2(-0.82, -0.6), new THREE.Vector2(0.82, -0.6)]);
      return turn(group(puff(s, CANDY.grape, 0.4), face(0, -0.18, 0.33, 1.2)), 0.1, -0.2);
    },
    move: () => group(...[0, 1, 2, 3].map((i) => {
      const a = turn(group(stretch(at(arrow([CANDY.sky, CANDY.strawberry, CANDY.mint, CANDY.lemon][i]), 0, 0.55), 0.62, 0.62, 0.62)), 0, 0, (i * Math.PI) / 2);
      return a;
    }), ball(CANDY.cream, 0.2)),

    undo: () => bentArrow(CANDY.sky, 1),
    redo: () => bentArrow(CANDY.strawberry, -1),
    plus: () => cross(CANDY.mint),
    minus: () => turn(pill(CANDY.tangerine, 0.22, 1), 0, 0, Math.PI / 2),
    fit: () => turn(group(slab(CANDY.lemon, 1.5, 1.15, 0.2), at(slab('#ffffff', 1.1, 0.75, 0.2, 0.12), 0, 0, 0.15), ball(CANDY.strawberry, 0.17, 0.25, 0.1, 0.35), stretch(ball(CANDY.mint, 0.4, -0.18, -0.3, 0.3), 1.2, 0.5, 0.3)), 0.1, -0.25),
    paper: () => turn(group(at(slab(CANDY.sky, 1, 1.3, 0.1, 0.14), 0.16, 0.06, -0.2), slab(CANDY.cream, 1, 1.3, 0.1, 0.14), face(0, 0.05, 0.18, 1.2)), 0.1, -0.25, 0.1),
    clear: bin,
    trash: bin,
    save: () => group(at(stretch(turn(arrow(CANDY.lemon), 0, 0, Math.PI), 0.9, 0.9, 0.9), 0, 0.28), at(slab(CANDY.strawberry, 1.5, 0.3, 0.5, 0.15), 0, -0.72)),
    sound: () => turn(group(speaker(CANDY.lemon), at(turn(ring(CANDY.strawberry, 0.3, 0.08, 1.8), 0, 0, -0.9), 0.38, 0), at(turn(ring(CANDY.sky, 0.6, 0.08, 1.8), 0, 0, -0.9), 0.38, 0)), 0, 0.15),
    mute: () => turn(group(speaker(CANDY.silver), stretch(at(turn(cross(CANDY.strawberry), 0, 0, Math.PI / 4), 0.72, 0), 0.5, 0.5, 0.5)), 0, 0.15),
    eye: () => eyeball(CANDY.sky),
    hidden: () => group(stretch(ball(CANDY.silver, 0.85), 1.1, 0.8, 0.6), at(turn(ring(CANDY.plum, 0.5, 0.07, Math.PI), 0, 0, Math.PI), 0, 0.15, 0.48)),
    heart: (c) => {
      const s = new THREE.Shape();
      s.moveTo(0, -0.8);
      s.bezierCurveTo(-1.25, 0, -0.85, 0.95, 0, 0.42);
      s.bezierCurveTo(0.85, 0.95, 1.25, 0, 0, -0.8);
      return turn(group(puff(s, c, 0.35), face(0, 0.08, 0.3, 1.2)), 0.1, -0.2);
    },
    star: () => star(),
    flower: (c) => group(...Array.from({ length: 6 }, (_, i) => {
      const a = (i * Math.PI) / 3;
      return stretch(ball(c, 0.4, Math.cos(a) * 0.55, Math.sin(a) * 0.55), 1, 1, 0.6);
    }), stretch(ball(CANDY.lemon, 0.42, 0, 0, 0.12), 1, 1, 0.7), face(0, 0, 0.42, 1)),
    bow: (c) => {
      const loop = (side) => at(turn(stretch(mesh(new THREE.ConeGeometry(0.52, 0.85, 36), c), 1, 1, 0.55), 0, 0, (side * Math.PI) / 2), side * 0.5, 0.12);
      const ribbon = (side) => at(turn(stretch(pill(c, 0.16, 0.6), 1, 1, 0.5), 0, 0, side * 0.45), side * 0.3, -0.5, -0.1);
      return group(loop(-1), loop(1), ribbon(-1), ribbon(1), ball(mixHex(c, 0.35), 0.3, 0, 0.12, 0.1), face(0, 0.12, 0.4, 0.75));
    },
    cat: (c) => {
      const ear = (side) => group(
        at(turn(mesh(new THREE.ConeGeometry(0.3, 0.5, 32), c), 0, 0, -side * 0.35), side * 0.5, 0.62),
        at(turn(mesh(new THREE.ConeGeometry(0.17, 0.3, 32), '#ffd3e2'), 0, 0, -side * 0.35), side * 0.5, 0.6, 0.2),
      );
      const whiskers = (side) => [0, 0.14].map((y) => turn(pill(CANDY.plum, 0.018, 0.28, side * 0.72, -0.14 - y, 0.5), 0, 0, Math.PI / 2 + side * y));
      return group(stretch(ball(c, 0.82), 1.05, 0.88, 0.8), ear(-1), ear(1), ...whiskers(-1), ...whiskers(1), face(0, 0, 0.64, 1.6));
    },
    berry: () => group(
      stretch(turn(droplet('#ff4f74'), Math.PI), 1.08, 0.9, 1), ...[[-0.35, 0.3], [0.35, 0.3], [0, -0.42], [-0.22, -0.16], [0.24, -0.16]].map(([x, y]) => stretch(ball('#ffe48a', 0.05, x, y, 0.62 - Math.abs(y) * 0.35), 0.8, 1.3, 0.6)),
      ...[-0.9, -0.3, 0.3, 0.9].map((a) => at(turn(stretch(pill(CANDY.mint, 0.12, 0.3), 1, 1, 0.6), 0, 0, a), -Math.sin(a) * 0.3, 0.78)), face(0, 0.12, 0.74, 1.15),
    ),
    rainbow: () => at(group(
      ...['#ff6b8f', '#ff9d5c', '#ffd04f', '#5fd9b4', '#66b8ff'].map((colour, i) => {
        const bow = ring(colour, 0.92 - i * 0.135, 0.075, Math.PI);
        return stretch(bow, 1, 1, 1.6);
      }),
      ...[-1, 1].flatMap((side) => [ball('#ffffff', 0.27, side * 0.68, -0.06, 0.12), ball('#ffffff', 0.2, side * 0.92, -0.12, 0.12), ball('#ffffff', 0.2, side * 0.44, -0.12, 0.12)]),
      face(-0.68, -0.06, 0.38, 0.75), face(0.68, -0.06, 0.38, 0.75),
    ), 0, -0.35),
    moon: () => {
      const s = new THREE.Shape();
      s.absarc(0, 0, 0.88, Math.PI * 0.32, Math.PI * 1.68, false);
      s.absarc(0.52, 0, 0.72, Math.PI * 1.5, Math.PI * 0.5, true);
      return turn(group(puff(s, CANDY.lemon, 0.3), face(-0.5, 0, 0.28, 0.95), stretch(at(star(), 0.5, 0.15, 0.1), 0.3, 0.3, 0.3)), 0, -0.1, 0.15);
    },
    crown: () => group(
      tube(CANDY.lemon, 0.8, 0.7, 0.55, 0, -0.35), ...[-0.62, 0, 0.62].map((x) => mesh(new THREE.ConeGeometry(0.3, 0.75, 32), CANDY.lemon, x, 0.25, 0.1)),
      ball(CANDY.strawberry, 0.15, -0.62, 0.66, 0.1), ball(CANDY.sky, 0.15, 0, 0.66, 0.1), ball(CANDY.mint, 0.15, 0.62, 0.66, 0.1), face(0, -0.3, 0.76, 1.2),
    ),
    lock: () => group(at(ring(CANDY.silver, 0.42, 0.13, Math.PI), 0, 0.25), slab(CANDY.lemon, 1.4, 1.1, 0.4, 0.25).translateY(-0.32), face(0, -0.3, 0.32, 1.4)),
    up: () => arrow(CANDY.mint),
    down: () => turn(arrow(CANDY.sky), 0, 0, Math.PI),
    finishes: () => star(),
    palette: (c) => turn(group(
      stretch(tube(CANDY.cream, 0.95, 0.95, 0.26), 1, 1, 0.85), ball(c, 0.22, -0.42, 0.16, 0.3), ball(CANDY.mint, 0.19, 0, 0.16, 0.5),
      ball(CANDY.lemon, 0.19, 0.45, 0.16, 0.25), ball(CANDY.sky, 0.19, 0.5, 0.16, -0.25), ball(CANDY.grape, 0.19, 0, 0.16, -0.45),
    ), 1.0),
    layers: () => group(...[[CANDY.sky, -0.45], [CANDY.strawberry, 0], [CANDY.lemon, 0.45]].map(([colour, y]) => at(turn(slab(colour, 1.15, 1.15, 0.12), -1.05, 0, 0.75), 0, y))),
  };

  function mixHex(hex, t) {
    return rgbToHex(mixRgb(hexToRgb(hex), WHITE, t));
  }

  // ---------- Taking the pictures ----------

  const dispose = (object) => object.traverse((part) => {
    part.geometry?.dispose();
    part.material?.dispose();
  });

  const photograph = (object, canvas, size = SIZE) => {
    if (renderer.domElement.width !== size) renderer.setSize(size, size, false);
    scene.add(object);
    renderer.render(scene, camera);
    scene.remove(object);
    if (canvas.width !== size) canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(renderer.domElement, 0, 0);
  };

  // Finished pictures are kept, because many buttons share the same toy.
  const pictures = new Map();
  const draw = (canvas, id, hex, size = SIZE) => {
    const model = MODELS[id];
    const key = [id, size, model.length ? hex : ''].join();
    if (!pictures.has(key)) {
      if (pictures.size > 120) pictures.clear();
      const toy = model(hex);
      const picture = makeCanvas(size, size);
      photograph(toy, picture, size);
      dispose(toy);
      pictures.set(key, picture);
    }
    canvas.width = canvas.height = size;
    canvas.getContext('2d').drawImage(pictures.get(key), 0, 0);
  };

  // ---------- Squiggly, the mascot ----------

  const mascot = (() => {
    const points = [[-0.95, -0.55], [-0.62, 0.02], [-0.3, -0.5], [0.05, -0.1], [0.3, -0.55], [0.62, -0.1], [0.5, 0.45]];
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)));
    const body = mesh(new THREE.TubeGeometry(curve, 90, 0.2, 20), CANDY.strawberry);
    const tail = ball(CANDY.strawberry, 0.2, -0.95, -0.55);
    const headShape = ball(CANDY.strawberry, 0.5);
    const smile = face(0, -0.02, 0.48, 1.25);
    const head = at(group(headShape, smile), 0.35, 0.5, 0.1);
    return { whole: stretch(group(body, tail, head), 0.85, 0.85, 0.85), head, skins: [body, tail, headShape] };
  })();
  const stage = document.getElementById('mascot');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const showMascot = () => photograph(mascot.whole, stage);

  return {
    draw,
    dress(hex) {
      mascot.skins.forEach((part) => part.material.color.set(hex));
      showMascot();
    },
    // Turn towards a point, given from -1 to 1 in each direction.
    look(x, y) {
      mascot.head.rotation.set(y * 0.4, x * 0.6, 0);
      showMascot();
    },
    hop() {
      if (calm.matches) return;
      const begin = performance.now();
      const frame = (now) => {
        const t = Math.min((now - begin) / 520, 1);
        const jump = Math.sin(t * Math.PI);
        mascot.whole.position.y = jump * 0.22;
        mascot.whole.scale.set(0.85 - jump * 0.05, 0.85 + jump * 0.08, 0.85);
        mascot.whole.rotation.z = Math.sin(t * Math.PI * 2) * 0.12;
        showMascot();
        if (t < 1) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    },
  };
})();
