import { MeshBuilder } from './geometry.js';
import { Mesh } from './renderer.js';
import { MAT, rgb } from './voxels.js';

/**
 * Smooth "designer toy" models for everything that moves or changes state.
 * Units are tiles. Each model is centred on x/z with its origin at the bottom
 * (y = 0), except the floating pickups (ticket, key, badge, envelope, cr, ammo,
 * bottle), which are centred, and `loose`, whose origin is its top face.
 * Fronts face +z, towards the camera.
 */

const { MATTE, EMISSIVE, GLOSSY } = MAT;

const PINK = '#ff4f9a';
const LIME = '#c6f432';
const NAVY = '#27408b';
const PAPER = '#fbfbf6';
const INK = '#5a6b8c';
const ALU = '#c3cad3';
const GRAPHITE = '#2a2f3a';

/** @param {number} a @returns {number[]} */
const rotX = (a) => {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [1, 0, 0, 0, c, -s, 0, s, c];
};
/** @param {number} a @returns {number[]} */
const rotY = (a) => {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
};
/** @param {number} a @returns {number[]} */
const rotZ = (a) => {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
};

/**
 * Rotates then translates every vertex added since `start`.
 * @param {MeshBuilder} b @param {number} start @param {number[]} m @param {number[]} [t]
 */
function place(b, start, m, t = [0, 0, 0]) {
  const P = b.pos,
    N = b.nrm;
  for (let i = start * 3; i < P.length; i += 3) {
    const x = P[i],
      y = P[i + 1],
      z = P[i + 2];
    P[i] = m[0] * x + m[1] * y + m[2] * z + t[0];
    P[i + 1] = m[3] * x + m[4] * y + m[5] * z + t[1];
    P[i + 2] = m[6] * x + m[7] * y + m[8] * z + t[2];
    const a = N[i],
      c = N[i + 1],
      d = N[i + 2];
    N[i] = m[0] * a + m[1] * c + m[2] * d;
    N[i + 1] = m[3] * a + m[4] * c + m[5] * d;
    N[i + 2] = m[6] * a + m[7] * c + m[8] * d;
  }
}

/**
 * Builds a part at the origin, then rotates it and moves it to `t`.
 * @param {MeshBuilder} b @param {number[]} m @param {number[]} t @param {() => void} part
 */
function posed(b, m, t, part) {
  const s = b.mat.length;
  part();
  place(b, s, m, t);
}

/**
 * Rounded box with fewer segments by default: these models are small on screen.
 * @param {MeshBuilder} b @param {number[]} c @param {number[]} h @param {number} r
 * @param {string} color @param {number} [mat] @param {number} [seg]
 */
function rb(b, c, h, r, color, mat = MATTE, seg = 4) {
  b.roundedBox(c, h, r, color, { mat, seg });
}

/**
 * Sharp-edged box (12 triangles) for decals: lines, LEDs, slots.
 * @param {MeshBuilder} b @param {number[]} c @param {number[]} h @param {string} color
 * @param {number} [mat]
 */
function flatBox(b, c, h, color, mat = MATTE) {
  const col = rgb(color);
  for (let axis = 0; axis < 3; axis++)
    for (const s of [-1, 1]) {
      const a1 = (axis + 1) % 3,
        a2 = (axis + 2) % 3;
      b.grid(
        1,
        1,
        (u, v) => {
          const p = [0, 0, 0];
          p[axis] = s * h[axis];
          p[a1] = (u * 2 - 1) * h[a1];
          p[a2] = (v * 2 - 1) * h[a2];
          const n = [0, 0, 0];
          n[axis] = s;
          return { p: p.map((x, i) => x + c[i]), n };
        },
        col,
        mat,
      );
    }
}

/**
 * Disc (short capped cylinder) facing +z, centred on `c`.
 * @param {MeshBuilder} b @param {number[]} c @param {number} r @param {number} depth
 * @param {string} color @param {number} [mat] @param {number} [seg]
 */
function disc(b, c, r, depth, color, mat = MATTE, seg = 18) {
  posed(b, rotX(Math.PI / 2), c, () =>
    b.lathe(
      [0, -depth / 2, 0],
      [
        [0, 0],
        [r, 0],
        [r, depth * 0.7],
        [r * 0.85, depth],
        [0, depth],
      ],
      color,
      { mat, seg },
    ),
  );
}

/**
 * Flat triangle facing +z (or -z when `back`), for envelope flaps and dog-ears.
 * @param {MeshBuilder} b @param {number[][]} tri Three [x, y] corners.
 * @param {number} z @param {string} color @param {number} [mat] @param {boolean} [back]
 */
function tri(b, tri, z, color, mat = MATTE, back = false) {
  const [p0, p1, p2] = back ? [tri[1], tri[0], tri[2]] : tri;
  b.grid(
    1,
    1,
    (u, v) => {
      const x = (p0[0] + (p1[0] - p0[0]) * u) * (1 - v) + p2[0] * v;
      const y = (p0[1] + (p1[1] - p0[1]) * u) * (1 - v) + p2[1] * v;
      return { p: [x, y, z], n: [0, 0, back ? -1 : 1] };
    },
    rgb(color),
    mat,
  );
}

/** Swile meal ticket: glossy pink card, white logo strip, same on both faces (it spins). */
function ticket() {
  const b = new MeshBuilder();
  rb(b, [0, 0, 0], [0.24, 0.33, 0.045], 0.04, PINK, GLOSSY, 5);
  for (const s of [1, -1]) {
    const z = s * 0.047;
    rb(b, [0, 0.13, z], [0.2, 0.075, 0.008], 0.008, '#ffffff', MATTE, 2);
    // The logo: a little pink "S" swoosh made of two dots and a bar.
    rb(b, [-0.1, 0.13, z + s * 0.011], [0.03, 0.03, 0.005], 0.005, PINK, MATTE, 2);
    rb(b, [0.04, 0.13, z + s * 0.011], [0.09, 0.016, 0.005], 0.005, '#ff8cbc', MATTE, 2);
    rb(b, [-0.1, -0.13, z], [0.065, 0.05, 0.008], 0.012, '#ffd1e6', GLOSSY, 2);
    rb(b, [0.11, -0.23, z], [0.07, 0.016, 0.006], 0.006, '#ffd1e6', MATTE, 2);
  }
  return b;
}

/**
 * Five-pointed star facing +z (or -z when `back`), centred on [x, y].
 * @param {MeshBuilder} b @param {number} x @param {number} y @param {number} z @param {number} r
 * @param {string} color @param {number} [mat] @param {boolean} [back]
 */
function star(b, x, y, z, r, color, mat = MATTE, back = false) {
  for (let i = 0; i < 5; i++) {
    const a0 = (i / 5) * Math.PI * 2,
      a1 = a0 + Math.PI / 5,
      a2 = a0 + (Math.PI * 2) / 5;
    const o0 = [x + Math.sin(a0) * r, y + Math.cos(a0) * r];
    const n1 = [x + Math.sin(a1) * r * 0.45, y + Math.cos(a1) * r * 0.45];
    const o2 = [x + Math.sin(a2) * r, y + Math.cos(a2) * r];
    tri(b, [o0, n1, [x, y]], z, color, mat, back);
    tri(b, [n1, o2, [x, y]], z, color, mat, back);
  }
}

/**
 * Céline Dion concert tickets: two gold tickets fanned out, each with a tear-off
 * stub, a pink star and a music note, the same on both faces (they spin).
 */
function concertTickets() {
  const b = new MeshBuilder();
  const GOLD = '#ffc63a';
  for (const [a, dx, dy, dz] of [
    [0.32, -0.05, 0.05, -0.03],
    [-0.14, 0.05, -0.04, 0.03],
  ])
    posed(b, rotZ(a), [dx, dy, dz], () => {
      rb(b, [-0.05, 0, 0], [0.2, 0.12, 0.018], 0.022, GOLD, GLOSSY, 4);
      rb(b, [0.2, 0, 0], [0.052, 0.12, 0.018], 0.02, '#ffe08a', GLOSSY, 3);
      for (const s of [1, -1]) {
        const z = s * 0.02;
        // Perforation between ticket and stub.
        for (let i = 0; i < 5; i++)
          flatBox(b, [0.145, -0.09 + i * 0.045, z], [0.005, 0.01, 0.002], '#b8750f');
        for (const y of [0.095, -0.095]) flatBox(b, [-0.05, y, z], [0.17, 0.005, 0.002], '#d08a16');
        star(b, -0.14, 0, z + s * 0.002, 0.058, PINK, EMISSIVE, s < 0);
        flatBox(b, [0.02, 0.035, z], [0.075, 0.014, 0.002], NAVY);
        flatBox(b, [0.005, -0.008, z], [0.06, 0.008, 0.002], '#a5650d');
        flatBox(b, [0.015, -0.045, z], [0.07, 0.008, 0.002], '#a5650d');
        // Music note on the stub.
        b.ellipsoid([0.19, -0.04, z], [0.02, 0.016, 0.005], NAVY, { seg: 6 });
        flatBox(b, [0.207, 0.0, z], [0.005, 0.042, 0.002], NAVY);
        flatBox(b, [0.222, 0.036, z], [0.016, 0.007, 0.002], NAVY);
      }
    });
  return b;
}

/** Signed purchase order: yellow folder, paper with typed lines and a green stamp. */
function purchaseOrder() {
  const b = new MeshBuilder();
  // Back cover and tab.
  rb(b, [0, -0.02, -0.04], [0.31, 0.38, 0.018], 0.018, '#ffc94d', MATTE, 4);
  rb(b, [-0.16, 0.37, -0.04], [0.11, 0.035, 0.016], 0.016, '#ffc94d', MATTE, 3);
  // The sheet, slightly askew.
  posed(b, rotZ(0.04), [0.01, 0.0, -0.01], () => {
    rb(b, [0, 0, 0], [0.26, 0.35, 0.01], 0.008, '#fffdf4', MATTE, 3);
    flatBox(b, [-0.06, 0.27, 0.014], [0.14, 0.022, 0.002], NAVY);
    for (let i = 0; i < 5; i++)
      flatBox(
        b,
        [-0.02 + (i % 2) * -0.03, 0.17 - i * 0.07, 0.014],
        [0.19 - (i % 2) * 0.04, 0.012, 0.002],
        '#9aa3ad',
      );
    // Signature squiggle.
    for (let i = 0; i < 4; i++)
      posed(b, rotZ(i % 2 ? -0.7 : 0.7), [-0.17 + i * 0.045, -0.2, 0.015], () =>
        flatBox(b, [0, 0, 0], [0.032, 0.007, 0.002], NAVY),
      );
  });
  // Front pocket.
  rb(b, [0, -0.3, 0.025], [0.31, 0.09, 0.014], 0.014, '#ffd166', MATTE, 4);
  flatBox(b, [0, -0.215, 0.04], [0.29, 0.006, 0.002], '#e8a92e');
  // The stamp: a round green seal, tilted.
  posed(b, rotZ(-0.3), [0.14, -0.14, 0.046], () => {
    disc(b, [0, 0, 0], 0.095, 0.02, '#2fb36b', EMISSIVE, 20);
    disc(b, [0, 0, 0.012], 0.06, 0.012, '#9cf2bf', EMISSIVE, 16);
    flatBox(b, [0, 0, 0.02], [0.04, 0.008, 0.002], '#2fb36b', EMISSIVE);
  });
  return b;
}

/** Visitor badge: white card on a pink lanyard; card from y -0.5 to 0.125. */
function badge() {
  const b = new MeshBuilder();
  // Lanyard: two straps meeting at the clip.
  for (const s of [-1, 1])
    posed(b, rotZ(s * 0.32), [s * 0.075, 0.33, -0.02], () =>
      rb(b, [0, 0, 0], [0.035, 0.19, 0.012], 0.012, PINK, MATTE, 3),
    );
  rb(b, [0, 0.135, -0.005], [0.06, 0.035, 0.03], 0.02, ALU, GLOSSY, 3);
  // Card.
  rb(b, [0, -0.19, 0], [0.3, 0.3, 0.04], 0.04, PAPER, GLOSSY, 5);
  rb(b, [0, 0.055, 0.03], [0.03, 0.012, 0.015], 0.01, '#9aa3ad', MATTE, 2);
  const z = 0.043;
  rb(b, [0, -0.0, z], [0.26, 0.04, 0.006], 0.006, NAVY, MATTE, 2);
  flatBox(b, [-0.05, 0.0, z + 0.009], [0.15, 0.01, 0.002], '#ffffff');
  // Photo: lime background, little navy head and shoulders.
  rb(b, [-0.13, -0.2, z], [0.1, 0.12, 0.006], 0.01, LIME, MATTE, 2);
  b.ellipsoid([-0.13, -0.17, z + 0.01], [0.04, 0.045, 0.01], NAVY, { seg: 6 });
  b.ellipsoid([-0.13, -0.3, z + 0.006], [0.075, 0.04, 0.008], NAVY, { seg: 6, from: 0.5 });
  for (let i = 0; i < 3; i++)
    flatBox(b, [0.12, -0.12 - i * 0.07, z], [0.11 - i * 0.02, 0.012, 0.002], '#9aa3ad');
  rb(b, [0, -0.43, z], [0.26, 0.035, 0.006], 0.006, PINK, MATTE, 2);
  return b;
}

/** The NAO envelope: white body, pink flap, lime wax seal. */
function envelope() {
  const b = new MeshBuilder();
  rb(b, [0, 0, 0], [0.43, 0.3, 0.035], 0.03, '#fffaf0', GLOSSY, 5);
  // Folds of the bottom pocket.
  for (const s of [-1, 1])
    posed(b, rotZ(s * -0.6), [s * 0.2, -0.13, 0.036], () =>
      flatBox(b, [0, 0, 0], [0.26, 0.005, 0.002], '#e6dccb'),
    );
  // Flap, with a thin darker rim drawn behind it.
  tri(
    b,
    [
      [-0.43, 0.3],
      [0.43, 0.3],
      [0, -0.06],
    ],
    0.038,
    '#d93a7f',
  );
  tri(
    b,
    [
      [-0.41, 0.29],
      [0.41, 0.29],
      [0, -0.035],
    ],
    0.041,
    PINK,
    GLOSSY,
  );
  // Wax seal.
  disc(b, [0, -0.04, 0.05], 0.075, 0.024, LIME, EMISSIVE, 20);
  disc(b, [0, -0.04, 0.063], 0.045, 0.012, '#e9ff8a', EMISSIVE, 14);
  return b;
}

/** Cracked floor slab: 1 x 3.75 tiles, top face at y = 0. */
function loose() {
  const b = new MeshBuilder();
  rb(b, [0, -0.1, 0], [0.5, 0.0875, 1.875], 0.02, '#3b4458', MATTE, 3);
  const cuts = [-1.875, -0.95, 0.15, 1.0, 1.875];
  const tilt = [0.02, -0.03, 0.025, -0.015];
  for (let i = 0; i < 4; i++) {
    const z0 = cuts[i] + (i ? 0.025 : 0),
      z1 = cuts[i + 1] - (i < 3 ? 0.025 : 0);
    posed(b, rotX(tilt[i]), [0, -0.035, (z0 + z1) / 2], () =>
      rb(
        b,
        [0, 0, 0],
        [0.49, 0.035, (z1 - z0) / 2],
        0.015,
        i % 2 ? '#7e8ca6' : '#76849e',
        MATTE,
        3,
      ),
    );
  }
  // Zigzag cracks on the top, with a pale chipped edge so they read from afar.
  for (const [z, k] of [
    [1.45, 1],
    [0.55, -1],
    [-0.4, -1],
  ])
    for (let i = 0; i < 4; i++)
      posed(b, rotY(k * (i % 2 ? 0.6 : -0.6)), [-0.36 + i * 0.24, 0.002, z], () => {
        flatBox(b, [0, 0, 0], [0.145, 0.003, 0.016], '#1d2230');
        flatBox(b, [0, 0.001, 0.02], [0.12, 0.003, 0.004], '#94a2ba');
      });
  // Caution checker along the front edge: amber and graphite blocks.
  for (let i = 0; i < 6; i++)
    flatBox(
      b,
      [-0.4 + i * 0.16, -0.1, 1.877],
      [0.08, 0.04, 0.002],
      i % 2 ? '#1f2430' : '#ffb52e',
      i % 2 ? MATTE : EMISSIVE,
    );
  return b;
}

/** Ceiling tile: 1 x 1.6 tiles, 1/8 thick, speckled acoustic underside. */
function panel() {
  const b = new MeshBuilder();
  rb(b, [0, 0.0625, 0], [0.5, 0.0625, 0.8125], 0.02, ALU, MATTE, 3);
  rb(b, [0, 0.06, 0], [0.47, 0.06, 0.78], 0.03, '#f2efe8', MATTE, 3);
  flatBox(b, [0, -0.002, 0], [0.42, 0.002, 0.72], '#e3ded3');
  for (let i = 0; i < 5; i++)
    for (let j = 0; j < 11; j++) {
      const h = Math.sin(i * 12.9 + j * 78.2) * 43758.5;
      const f = h - Math.floor(h);
      flatBox(
        b,
        [-0.34 + i * 0.17 + (f - 0.5) * 0.08, -0.005, -0.65 + j * 0.13 + (f - 0.5) * 0.05],
        [0.018, 0.002, 0.018],
        '#c8c1b3',
      );
    }
  return b;
}

/** Water-cooler bottle lying along z (neck towards -z), rolling around z. */
function bottle() {
  const b = new MeshBuilder();
  const R = 0.3;
  // rotX(-PI/2) maps +y onto -z: the lathe runs from the base (+z) to the neck.
  posed(b, rotX(-Math.PI / 2), [0, 0, 0.5], () => {
    b.lathe(
      [0, 0, 0],
      [
        [0, 0],
        [0.2, 0],
        [0.26, 0.015],
        [R, 0.06],
        [R, 0.2],
        [R - 0.025, 0.23],
        [R, 0.26],
        [R, 0.48],
        [R - 0.025, 0.51],
        [R, 0.54],
        [R, 0.66],
        [0.27, 0.74],
        [0.19, 0.81],
        [0.11, 0.85],
        [0.095, 0.87],
      ],
      '#5fb4f5',
      { mat: GLOSSY, seg: 22 },
    );
    // Label band.
    b.lathe(
      [0, 0, 0],
      [
        [R + 0.006, 0.3],
        [R + 0.006, 0.43],
      ],
      '#ffffff',
      { seg: 22 },
    );
    b.lathe(
      [0, 0, 0],
      [
        [R + 0.008, 0.35],
        [R + 0.008, 0.38],
      ],
      '#2b6cb0',
      { seg: 22 },
    );
    // Cap.
    b.lathe(
      [0, 0, 0],
      [
        [0.105, 0.86],
        [0.115, 0.88],
        [0.115, 0.98],
        [0.09, 1.0],
        [0, 1.0],
      ],
      '#2b6cb0',
      { mat: GLOSSY, seg: 16 },
    );
  });
  // Base end, facing the camera: a pale ring and an off-centre dot so the roll reads.
  disc(b, [0, 0, 0.49], 0.17, 0.012, '#bfe6ff', GLOSSY, 20);
  disc(b, [0, 0, 0.496], 0.12, 0.012, '#5fb4f5', GLOSSY, 18);
  disc(b, [0.2, 0, 0.47], 0.045, 0.02, '#ffffff', MATTE, 10);
  disc(b, [-0.2, 0, 0.47], 0.03, 0.02, '#2b6cb0', MATTE, 10);
  return b;
}

/** Glass office door: aluminium frame, glass pane, frosted lime band, bar handles. */
function door() {
  const b = new MeshBuilder();
  const F = 0.09;
  rb(b, [0, 0.06, 0], [0.12, 0.06, 1.25], 0.025, ALU, GLOSSY, 3);
  rb(b, [0, 1.95, 0], [0.12, 0.05, 1.25], 0.025, ALU, GLOSSY, 3);
  for (const s of [-1, 1])
    rb(b, [0, 1, s * (1.25 - F / 2)], [0.12, 1, F / 2], 0.025, ALU, GLOSSY, 3);
  rb(b, [0, 1.01, 0], [0.025, 0.9, 1.25 - F], 0.01, '#9fd8ff', GLOSSY, 2);
  // Frosted privacy band with a lime accent, both faces.
  for (const s of [-1, 1]) {
    flatBox(b, [s * 0.028, 1.12, 0], [0.003, 0.09, 1.25 - F], '#e8f4fb');
    flatBox(b, [s * 0.032, 1.12, 0], [0.003, 0.018, 1.25 - F], LIME, EMISSIVE);
    // Glints on the glass.
    for (const [y, z] of [
      [1.6, -0.5],
      [0.55, 0.3],
    ])
      posed(b, rotX(0.7), [s * 0.028, y, z], () =>
        flatBox(b, [0, 0, 0], [0.003, 0.18, 0.025], '#e7f6ff', GLOSSY),
      );
  }
  // Bar handles on both sides, near the front edge.
  for (const s of [-1, 1]) {
    rb(b, [s * 0.09, 1, 0.9], [0.018, 0.28, 0.018], 0.018, '#e2e7ec', GLOSSY, 3);
    for (const y of [0.76, 1.24])
      rb(b, [s * 0.055, y, 0.9], [0.035, 0.012, 0.012], 0.012, '#e2e7ec', GLOSSY, 2);
  }
  return b;
}

/**
 * Wall badge reader: dark rounded box, LED bar on top, contactless pad below.
 * @param {string} led
 */
function reader(led) {
  const b = new MeshBuilder();
  rb(b, [0, 0.25, 0], [0.15, 0.25, 0.09], 0.05, GRAPHITE, MATTE, 5);
  rb(b, [0, 0.22, 0.075], [0.115, 0.14, 0.02], 0.02, '#3a4150', GLOSSY, 3);
  // Contactless waves.
  for (let i = 0; i < 3; i++) {
    const r = 0.03 + i * 0.025;
    for (let k = -1; k <= 1; k++) {
      const a = k * 0.45;
      posed(b, rotZ(-a), [Math.sin(a) * r - 0.03, 0.2 + Math.cos(a) * r - r * 0.6, 0.096], () =>
        flatBox(b, [0, 0, 0], [0.012, 0.004, 0.003], '#aeb6c4'),
      );
    }
  }
  rb(b, [0, 0.415, 0.08], [0.09, 0.03, 0.018], 0.016, led, EMISSIVE, 3);
  return b;
}

/**
 * Water shut-off valve on the wall, drawn 0.9 above the floor: a blue riser pipe
 * from the floor, a brass body and a big handwheel facing the camera, with a tag.
 * Open (idle): red wheel and an amber "!" tag. Shut (on): the wheel turned an
 * eighth, green, and a green tag with a tick.
 * @param {boolean} shut
 */
function valve(shut) {
  const b = new MeshBuilder();
  const PIPE = '#3a7bd5';
  // Riser from the floor (y = -0.9) into the ceiling void, with chrome collars.
  b.lathe(
    [0, -0.9, -0.02],
    [
      [0, 0],
      [0.055, 0],
      [0.055, 1.75],
      [0, 1.75],
    ],
    PIPE,
    { mat: GLOSSY, seg: 14 },
  );
  for (const y of [-0.86, 0.02, 0.58])
    b.lathe(
      [0, y, -0.02],
      [
        [0.07, 0],
        [0.07, 0.045],
      ],
      ALU,
      { mat: GLOSSY, seg: 14 },
    );
  // Wall bracket and brass body.
  rb(b, [0, 0.26, -0.07], [0.1, 0.14, 0.02], 0.02, '#6b7484', MATTE, 3);
  rb(b, [0, 0.26, 0.01], [0.085, 0.1, 0.075], 0.04, '#c9a046', GLOSSY, 4);
  // Stem out to the wheel.
  posed(b, rotX(Math.PI / 2), [0, 0.26, 0.08], () =>
    b.lathe(
      [0, 0, 0],
      [
        [0.025, 0],
        [0.025, 0.07],
      ],
      ALU,
      { mat: GLOSSY, seg: 10 },
    ),
  );
  // Handwheel: rim, hub and four spokes, facing +z.
  const wheel = shut ? '#2fbf62' : '#e8323c';
  posed(b, rotZ(shut ? Math.PI / 4 : 0), [0, 0.26, 0.15], () => {
    /** @type {number[][]} */
    const prof = [];
    for (let i = 0; i <= 8; i++) {
      const a = -Math.PI / 2 + (i / 8) * Math.PI * 2;
      prof.push([0.15 + Math.cos(a) * 0.022, Math.sin(a) * 0.022]);
    }
    posed(b, rotX(Math.PI / 2), [0, 0, 0], () =>
      b.lathe([0, 0, 0], prof, wheel, { mat: GLOSSY, seg: 22 }),
    );
    for (let k = 0; k < 2; k++)
      posed(b, rotZ((k * Math.PI) / 2), [0, 0, 0], () =>
        rb(b, [0, 0, 0], [0.14, 0.014, 0.012], 0.012, wheel, GLOSSY, 2),
      );
    disc(b, [0, 0, 0.005], 0.04, 0.03, '#f4f6f8', GLOSSY, 12);
  });
  // Tag on a little chain, hanging from the body.
  rb(b, [0.13, 0.06, 0.05], [0.004, 0.05, 0.004], 0.004, ALU, MATTE, 1);
  posed(b, rotZ(shut ? 0 : 0.12), [0.13, -0.07, 0.055], () => {
    rb(b, [0, 0, 0], [0.065, 0.085, 0.008], 0.015, shut ? '#58ff9a' : '#ffc53d', EMISSIVE, 2);
    if (shut)
      for (const [x, y, a, l] of [
        [-0.018, -0.01, 0.8, 0.022],
        [0.016, 0.006, -0.7, 0.04],
      ])
        posed(b, rotZ(a), [x, y, 0.01], () => flatBox(b, [0, 0, 0], [0.01, l, 0.002], '#0b5d2c'));
    else {
      flatBox(b, [0, 0.015, 0.01], [0.011, 0.04, 0.002], NAVY);
      flatBox(b, [0, -0.052, 0.01], [0.011, 0.011, 0.002], NAVY);
    }
  });
  // Blue "water" plate above: a drop on white.
  rb(b, [0, 0.62, -0.06], [0.09, 0.06, 0.012], 0.015, '#ffffff', MATTE, 2);
  b.ellipsoid([0, 0.605, -0.045], [0.026, 0.03, 0.006], PIPE, { seg: 8 });
  tri(
    b,
    [
      [-0.022, 0.615],
      [0.022, 0.615],
      [0, 0.66],
    ],
    -0.044,
    PIPE,
  );
  return b;
}

/**
 * Chronotime time clock on a post: screen, keypad and card slot.
 * @param {string} screen
 */
function checkpoint(screen) {
  const b = new MeshBuilder();
  b.lathe(
    [0, 0, 0],
    [
      [0, 0],
      [0.17, 0],
      [0.17, 0.03],
      [0.13, 0.05],
      [0, 0.05],
    ],
    '#6b7484',
    { mat: GLOSSY, seg: 20, scaleZ: 0.7 },
  );
  b.lathe(
    [0, 0, 0],
    [
      [0.04, 0.04],
      [0.035, 0.86],
    ],
    '#9aa3ad',
    { mat: GLOSSY, seg: 12 },
  );
  // Head.
  rb(b, [0, 1.1, -0.005], [0.185, 0.27, 0.115], 0.06, '#1e2433', MATTE, 5);
  rb(b, [0, 1.38 - 0.27, 0.1], [0.15, 0.25, 0.02], 0.03, '#2b3346', GLOSSY, 3);
  // Screen.
  rb(b, [0, 1.235, 0.125], [0.12, 0.08, 0.008], 0.012, screen, EMISSIVE, 2);
  flatBox(b, [-0.03, 1.25, 0.137], [0.06, 0.012, 0.002], '#ffffff', EMISSIVE);
  flatBox(b, [-0.05, 1.21, 0.137], [0.04, 0.008, 0.002], '#ffffff', EMISSIVE);
  // Keypad.
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 2; j++)
      rb(
        b,
        [-0.07 + i * 0.07, 1.085 - j * 0.05, 0.118],
        [0.022, 0.016, 0.01],
        0.008,
        '#9aa3ad',
        MATTE,
        2,
      );
  // Card slot with a pink badge half inserted.
  flatBox(b, [0, 0.92, 0.126], [0.1, 0.012, 0.004], '#07090d');
  rb(b, [0.0, 0.885, 0.127], [0.07, 0.035, 0.008], 0.008, PINK, GLOSSY, 2);
  // Brand strip.
  flatBox(b, [0, 1.335, 0.125], [0.08, 0.008, 0.003], LIME, EMISSIVE);
  return b;
}

/** Meeting report in flight: a sheet folded in two, typed lines on the front. */
function report() {
  const b = new MeshBuilder();
  for (const s of [-1, 1])
    posed(b, rotY(s * -0.14), [s * 0.105, 0, 0], () => {
      rb(b, [0, 0, 0], [0.105, 0.27, 0.01], 0.008, '#ffffff', MATTE, 2);
      for (let i = 0; i < 4; i++)
        flatBox(
          b,
          [s * -0.01, 0.12 - i * 0.08, 0.014],
          [0.07 - ((i * 3 + (s > 0 ? 1 : 0)) % 3) * 0.015, 0.01, 0.002],
          i === 0 && s < 0 ? PINK : INK,
        );
    });
  tri(
    b,
    [
      [0.21, 0.2],
      [0.21, 0.27],
      [0.14, 0.27],
    ],
    0.028,
    '#d9dee6',
  );
  return b;
}

/** Ream of paper: white stack, blue wrapper band with a label. */
function ream() {
  const b = new MeshBuilder();
  rb(b, [0, 0, 0], [0.27, 0.15, 0.18], 0.025, PAPER, MATTE, 4);
  // Sheet edges along the visible top and bottom strips.
  for (const y of [-0.13, -0.115, 0.115, 0.13])
    flatBox(b, [0, y, 0.182], [0.25, 0.002, 0.003], '#d8d8d0');
  rb(b, [0, 0, 0], [0.282, 0.095, 0.188], 0.02, '#3d8bfd', GLOSSY, 3);
  rb(b, [0.03, 0, 0.188], [0.15, 0.055, 0.006], 0.008, '#ffffff', MATTE, 2);
  flatBox(b, [0.0, 0.015, 0.198], [0.09, 0.01, 0.002], NAVY);
  flatBox(b, [0.02, -0.02, 0.198], [0.11, 0.007, 0.002], '#9aa3ad');
  rb(b, [-0.2, 0, 0.19], [0.035, 0.035, 0.005], 0.01, LIME, EMISSIVE, 2);
  return b;
}

/**
 * The pile of files a stunned intern drops: a one-tile step, exactly 1 wide and 1
 * high (origin at the bottom centre) and as deep as a floor tile (1.9). Folders and
 * reams stacked a little askew, but every layer stays inside the tile and the top
 * is flat, so it reads as something to stand on, not an archive box to knock out.
 */
function filePile() {
  const b = new MeshBuilder();
  const folders = ['#f2c14e', PINK, '#4fb3ff', LIME, '#f2c14e'];
  const turn = [0.02, -0.025, 0.015, -0.02, 0.01];
  const shift = [0.0, 0.015, -0.012, 0.01, 0.0];
  for (let i = 0; i < 5; i++) {
    const y0 = i * 0.2;
    const ream = i % 2 === 1;
    posed(b, rotY(turn[i]), [shift[i], y0, 0], () => {
      if (ream) {
        // A ream of paper, sheet edges showing on the front.
        rb(b, [0, 0.1, 0], [0.45, 0.098, 0.9], 0.02, PAPER, MATTE, 3);
        for (let k = 0; k < 6; k++)
          flatBox(b, [0, 0.03 + k * 0.028, 0.902], [0.43, 0.002, 0.002], '#d8d8d0');
        rb(b, [0, 0.1, 0], [0.457, 0.05, 0.905], 0.012, '#3d8bfd', GLOSSY, 2);
      } else {
        // A fat folder: coloured covers round a block of white sheets, label on the spine.
        const c = folders[i];
        rb(b, [0, 0.012, 0], [0.46, 0.012, 0.9], 0.01, c, GLOSSY, 2);
        rb(b, [0, 0.188, 0], [0.46, 0.012, 0.9], 0.01, c, GLOSSY, 2);
        flatBox(b, [-0.01, 0.1, 0], [0.43, 0.078, 0.88], PAPER);
        rb(b, [0, 0.1, 0.89], [0.46, 0.1, 0.014], 0.012, c, GLOSSY, 2);
        flatBox(b, [-0.18, 0.1, 0.906], [0.14, 0.045, 0.002], '#ffffff');
        flatBox(b, [-0.18, 0.11, 0.909], [0.1, 0.008, 0.001], INK);
      }
    });
  }
  // A loose sheet lies on top, flat.
  posed(b, rotY(0.12), [0.04, 1.0, 0.25], () =>
    flatBox(b, [0, -0.003, 0], [0.26, 0.003, 0.34], PAPER),
  );
  return b;
}

/**
 * The way out: a lift doorway facing the camera, set back so characters stand in
 * front of it. Locked (no key item yet): steel doors shut, slate trims and an amber
 * padlock above. Open: doors slid aside on a lit car, lime glow strips, a lit
 * up arrow and threshold.
 * @param {boolean} open
 */
function exitDoor(open) {
  const b = new MeshBuilder();
  const z = -0.4,
    W = 0.62,
    H = 2.15;
  const TRIM = open ? LIME : '#56607a';
  const TRIM_MAT = open ? EMISSIVE : MATTE;
  // Lit lift car behind the opening.
  rb(
    b,
    [0, H / 2, z - 0.12],
    [W, H / 2, 0.05],
    0.02,
    open ? '#e9ffd0' : '#3c4658',
    open ? EMISSIVE : MATTE,
    2,
  );
  rb(b, [0, 0.01, z - 0.02], [W, 0.012, 0.12], 0.008, '#8f99a8', MATTE, 2);
  if (open) {
    // Inside the car: a kick plate, a handrail and a lime running-figure panel.
    rb(b, [0, 0.16, z - 0.065], [W - 0.02, 0.15, 0.008], 0.006, '#b8c2cf', GLOSSY, 2);
    rb(b, [0, 0.95, z - 0.045], [W - 0.12, 0.022, 0.022], 0.02, ALU, GLOSSY, 3);
    rb(b, [0, 1.45, z - 0.064], [0.16, 0.22, 0.008], 0.02, '#0f9d58', EMISSIVE, 2);
    b.ellipsoid([0.02, 1.56, z - 0.05], [0.028, 0.028, 0.008], '#ffffff', {
      mat: EMISSIVE,
      seg: 5,
    });
    for (const [x, y, a, l] of [
      [0, 1.46, 0.3, 0.07],
      [-0.04, 1.33, -0.5, 0.07],
      [0.05, 1.33, 0.5, 0.07],
      [-0.03, 1.48, 1.2, 0.05],
      [0.05, 1.47, -1.0, 0.05],
    ])
      posed(b, rotZ(a), [x, y, z - 0.052], () =>
        flatBox(b, [0, 0, 0], [0.016, l, 0.004], '#ffffff', EMISSIVE),
      );
  }
  // Brushed steel doors: slid aside, or shut with a dark seam down the middle.
  for (const s of [-1, 1]) {
    const cx = open ? s * (W - 0.12) : s * (W / 2),
      hw = open ? 0.11 : W / 2 - 0.004;
    rb(b, [cx, H / 2, z - 0.04], [hw, H / 2 - 0.02, 0.025], 0.01, '#d5dbe2', GLOSSY, 2);
    if (!open)
      for (const y of [0.55, 1.1, 1.65])
        flatBox(b, [cx, y, z - 0.013], [hw - 0.04, 0.004, 0.002], '#b3bcc7');
  }
  if (!open) flatBox(b, [0, H / 2, z - 0.012], [0.006, H / 2 - 0.03, 0.003], '#59626f');
  // Frame: posts and lintel.
  for (const s of [-1, 1]) {
    rb(
      b,
      [s * (W + 0.09), (H + 0.12) / 2, z],
      [0.09, (H + 0.12) / 2, 0.1],
      0.03,
      '#3a4458',
      MATTE,
      3,
    );
    flatBox(b, [s * (W + 0.012), H / 2, z + 0.06], [0.022, H / 2, 0.035], TRIM, TRIM_MAT);
  }
  rb(b, [0, H + 0.08, z], [W + 0.18, 0.1, 0.1], 0.03, '#3a4458', MATTE, 3);
  flatBox(b, [0, H - 0.005, z + 0.06], [W, 0.022, 0.035], TRIM, TRIM_MAT);
  // Call button on the right post.
  rb(b, [W + 0.09, 1.05, z + 0.105], [0.045, 0.08, 0.008], 0.012, '#1b212c', MATTE, 2);
  b.ellipsoid([W + 0.09, 1.05, z + 0.115], [0.022, 0.022, 0.008], open ? LIME : '#ffb02e', {
    mat: EMISSIVE,
    seg: 6,
  });
  // Indicator above the opening: a lit up arrow, or an amber padlock.
  rb(b, [0, H + 0.08, z + 0.1], [0.14, 0.06, 0.008], 0.01, '#10151f', MATTE, 2);
  if (open)
    tri(
      b,
      [
        [-0.05, H + 0.05],
        [0.05, H + 0.05],
        [0, H + 0.12],
      ],
      z + 0.112,
      LIME,
      EMISSIVE,
    );
  else {
    rb(b, [0, H + 0.065, z + 0.112], [0.04, 0.03, 0.004], 0.008, '#ffb02e', EMISSIVE, 2);
    for (const s of [-1, 1])
      flatBox(b, [s * 0.024, H + 0.11, z + 0.112], [0.007, 0.02, 0.003], '#ffb02e', EMISSIVE);
    flatBox(b, [0, H + 0.128, z + 0.112], [0.031, 0.007, 0.003], '#ffb02e', EMISSIVE);
  }
  // Threshold plate and a glowing strip on the floor in front.
  rb(b, [0, 0.012, z + 0.2], [W + 0.18, 0.012, 0.12], 0.008, '#c3cad3', GLOSSY, 2);
  flatBox(b, [0, 0.026, z + 0.3], [W, 0.003, 0.018], TRIM, TRIM_MAT);
  return b;
}

// ---- Boss duels: telegraphs, the consult window and the arena's show ----------------
// Overlays are emissive white and tinted when drawn, so one model serves every colour.

const WHITE = '#ffffff';

/**
 * Flat ring lying on the floor (y = 0) between radii r0 and r1, facing up.
 * @param {MeshBuilder} b @param {number} r0 @param {number} r1 @param {string} color
 * @param {number} [from] @param {number} [to] Angle range (radians).
 * @param {number} [seg]
 */
function floorRing(b, r0, r1, color, from = 0, to = Math.PI * 2, seg = 48) {
  b.grid(
    seg,
    1,
    (u, v) => {
      const a = from + (to - from) * u;
      const r = v ? r1 : r0;
      return { p: [Math.cos(a) * r, 0, Math.sin(a) * r], n: [0, 1, 0] };
    },
    rgb(color),
    EMISSIVE,
  );
}

/** A thin glowing ring on the floor, 1 tile across: halos, shock rings, markers. */
function halo() {
  const b = new MeshBuilder();
  floorRing(b, 0.44, 0.5, WHITE);
  return b;
}

/** A shock ring, 1 tile across and thin, to be scaled up as it sweeps the floor. */
function shockRing() {
  const b = new MeshBuilder();
  floorRing(b, 0.47, 0.5, WHITE, 0, Math.PI * 2, 64);
  return b;
}

/** One twelfth of the consult countdown ring (1 tile across), from angle 0. */
function arc() {
  const b = new MeshBuilder();
  floorRing(b, 0.37, 0.5, WHITE, 0.05, (Math.PI * 2) / 12 - 0.05, 6);
  return b;
}

/** Lock-on brackets around a 1 x 1 square on the floor, with a cross in the middle. */
function reticle() {
  const b = new MeshBuilder();
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      flatBox(b, [sx * 0.38, 0.006, sz * 0.5], [0.12, 0.006, 0.035], WHITE, EMISSIVE);
      flatBox(b, [sx * 0.5, 0.006, sz * 0.38], [0.035, 0.006, 0.12], WHITE, EMISSIVE);
    }
  flatBox(b, [0, 0.006, 0], [0.09, 0.006, 0.02], WHITE, EMISSIVE);
  flatBox(b, [0, 0.006, 0], [0.02, 0.006, 0.09], WHITE, EMISSIVE);
  return b;
}

/**
 * Corner brackets around a `w` x `h` frame standing in the screen plane, centred on
 * the origin: the target over a director whose guard is down.
 * @param {number} w @param {number} h
 */
function brackets(w, h) {
  const b = new MeshBuilder();
  const arm = 0.32,
    th = 0.045;
  for (const sx of [-1, 1])
    for (const sy of [-1, 1]) {
      flatBox(b, [sx * (w / 2 - arm / 2), sy * h * 0.5, 0], [arm / 2, th, 0.012], WHITE, EMISSIVE);
      flatBox(b, [sx * w * 0.5, sy * (h / 2 - arm / 2), 0], [th, arm / 2, 0.012], WHITE, EMISSIVE);
    }
  return b;
}

/**
 * A pool of stage light on the floor, 1 tile across (scaled to the zone): soft
 * centre, brighter rim, so it reads as a spotlight rather than a painted mark.
 */
function lightPool() {
  const b = new MeshBuilder();
  floorRing(b, 0, 0.3, '#c8c8c8');
  floorRing(b, 0.3, 0.44, '#9a9a9a');
  floorRing(b, 0.44, 0.5, WHITE);
  return b;
}

/**
 * A live cable run on the floor, 1 tile long (scaled to the run) and 2.4 deep:
 * three crackling zigzags.
 */
function bolts() {
  const b = new MeshBuilder();
  for (const z0 of [-0.75, 0, 0.75]) {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const xa = -0.5 + i / n,
        xb = xa + 1 / n;
      const za = z0 + (i % 2 ? 0.09 : -0.09),
        zb = z0 + (i % 2 ? -0.09 : 0.09);
      const len = Math.hypot(xb - xa, zb - za);
      posed(b, rotY(-Math.atan2(zb - za, xb - xa)), [(xa + xb) / 2, 0.008, (za + zb) / 2], () =>
        flatBox(b, [0, 0, 0], [len / 2 + 0.01, 0.006, 0.022], WHITE, EMISSIVE),
      );
    }
  }
  return b;
}

/**
 * The robot vacuum's springboard: a chrome coil one unit tall (scaled in y by the
 * renderer as it squashes and springs back) under a lime pad the size of its lid.
 * Origin at the bottom of the coil, on the vacuum's top.
 */
function vacuumSpring() {
  const b = new MeshBuilder();
  const TURNS = 4,
    N = 48;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TURNS * Math.PI * 2;
    b.ellipsoid(
      [Math.cos(a) * 0.13, (i / N) * 0.92 + 0.02, Math.sin(a) * 0.13],
      [0.03, 0.03, 0.03],
      ALU,
      {
        mat: GLOSSY,
        seg: 4,
      },
    );
  }
  // The pad the hero lands on: lime, with a white ring that reads from afar.
  b.lathe(
    [0, 0.94, 0],
    [
      [0, 0],
      [0.22, 0],
      [0.24, 0.03],
      [0.22, 0.06],
      [0, 0.06],
    ],
    LIME,
    { mat: GLOSSY, seg: 24 },
  );
  b.lathe(
    [0, 1.0, 0],
    [
      [0.16, 0.002],
      [0.1, 0.002],
    ],
    WHITE,
    { mat: EMISSIVE, seg: 24 },
  );
  return b;
}

/**
 * IN1: the yellow « Attention sol glissant » A-frame that stands before a puddle.
 * Origin on the floor, 0.9 high, 0.5 wide: a black-framed yellow board facing the
 * camera with a black band for the words and the slipping-figure pictogram, a plain
 * board behind it, a black handle on top.
 */
function wetSign() {
  const b = new MeshBuilder();
  const YELLOW = '#ffcf1f',
    BLACK = '#17171c';
  const H = 0.88,
    HW = 0.25,
    TILT = 0.16;
  for (const side of [1, -1])
    posed(b, rotX(-side * TILT), [0, 0, side * H * Math.sin(TILT)], () => {
      rb(b, [0, H / 2, 0], [HW, H / 2, 0.014], 0.012, YELLOW, GLOSSY, 2);
      if (side < 0) return;
      const z = 0.017;
      for (const y of [0.04, H - 0.04]) flatBox(b, [0, y, z], [HW - 0.025, 0.012, 0.003], BLACK);
      for (const x of [-HW + 0.035, HW - 0.035])
        flatBox(b, [x, H / 2, z], [0.012, H / 2 - 0.04, 0.003], BLACK);
      // The band where « ATTENTION » is written.
      flatBox(b, [0, H - 0.13, z], [HW - 0.07, 0.035, 0.003], BLACK);
      // Pictogram: a figure falling backwards, one foot up, over a wet floor line.
      flatBox(b, [0, 0.13, z], [0.16, 0.012, 0.003], BLACK);
      b.ellipsoid([-0.11, 0.53, z], [0.045, 0.045, 0.006], BLACK, { seg: 8 });
      /** @type {Array<[number, number, number, number]>} x, y, half length, angle */
      const limbs = [
        [-0.03, 0.4, 0.1, 0.9],
        [0.08, 0.33, 0.09, -1.2],
        [0.03, 0.24, 0.08, -0.3],
        [0.0, 0.52, 0.065, -0.5],
        [-0.13, 0.36, 0.06, 1.6],
      ];
      for (const [x, y, l, a] of limbs)
        posed(b, rotZ(a), [x, y, z], () => flatBox(b, [0, 0, 0], [0.022, l, 0.003], BLACK));
      for (const [x, y] of [
        [0.12, 0.17],
        [0.16, 0.21],
        [0.18, 0.16],
      ])
        b.ellipsoid([x, y, z], [0.014, 0.02, 0.005], BLACK, { seg: 6 });
    });
  rb(b, [0, H * Math.cos(TILT) + 0.02, 0], [0.13, 0.025, 0.035], 0.02, BLACK, MATTE, 2);
  return b;
}

/**
 * 5 x 7 pixel font of the arena signs (rows top to bottom). É is a full-height E
 * with its accent in three extra rows above the line (accent, gap): it never reads
 * as a lowercase é next to the other capitals.
 * @type {Record<string, string[]>}
 */
export const FONT = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  É: ['...#.', '..#..', '.....', '#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  J: ['..###', '...#.', '...#.', '...#.', '#..#.', '#..#.', '.##..'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  N: ['#...#', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  '&': ['.##..', '#..#.', '#.#..', '.#...', '#.#.#', '#..#.', '.##.#'],
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
};

/**
 * A line of sign text centred on x = 0, bottom at y = `y`, facing +z: square LEDs,
 * or round bulbs for a show marquee. Emissive white, tinted when drawn. Capitals
 * are 7 pixels high; an accent adds 3 above (see {@link SIGN_ROWS}).
 * @param {string} text @param {number} px Pixel pitch. @param {number} y @param {number} z
 * @param {boolean} [bulbs]
 */
function signText(text, px, y, z, bulbs = false) {
  const b = new MeshBuilder();
  const width = text.length * 6 * px - px;
  for (let i = 0; i < text.length; i++) {
    const glyph = FONT[text[i]];
    if (!glyph) continue;
    const x0 = -width / 2 + i * 6 * px;
    for (let r = 0; r < glyph.length; r++)
      for (let c = 0; c < 5; c++) {
        if (glyph[r][c] !== '#') continue;
        const p = [x0 + (c + 0.5) * px, y + (glyph.length - 0.5 - r) * px, z];
        if (bulbs)
          b.ellipsoid(p, [px * 0.36, px * 0.36, px * 0.24], WHITE, { mat: EMISSIVE, seg: 3 });
        else flatBox(b, p, [px * 0.4, px * 0.4, 0.006], WHITE, EMISSIVE);
      }
  }
  return b;
}

/** Rows a sign line may light, accents included: 7 for the capitals, 3 above. */
export const SIGN_ROWS = 10;

/** Julien's supervision display: half width and height (7.6 x 1.8), origin at the bottom centre. */
const SIGN_HW = 3.8,
  SIGN_H = 1.8;

/**
 * Julien's supervision display, hung from the ceiling on two rods: dark glass and
 * a thin lit bezel (the status LEDs and the text are drawn on top of it).
 */
function nocSign() {
  const b = new MeshBuilder();
  rb(b, [0, SIGN_H / 2, -0.06], [SIGN_HW, SIGN_H / 2, 0.06], 0.04, '#141c2b', GLOSSY, 3);
  rb(
    b,
    [0, SIGN_H / 2, -0.005],
    [SIGN_HW - 0.08, SIGN_H / 2 - 0.08, 0.008],
    0.01,
    '#070b14',
    GLOSSY,
    2,
  );
  for (const y of [0.05, SIGN_H - 0.05])
    flatBox(b, [0, y, 0.004], [SIGN_HW - 0.12, 0.008, 0.004], '#3fd6ff', EMISSIVE);
  for (const x of [-SIGN_HW + 0.9, SIGN_HW - 0.9])
    rb(b, [x, SIGN_H + 1.3, -0.06], [0.025, 1.3, 0.025], 0.02, ALU, GLOSSY, 3);
  return b;
}

/** The status LEDs along the bottom of Julien's display (tinted per phase). */
function nocLeds() {
  const b = new MeshBuilder();
  for (let i = 0; i < 24; i++)
    flatBox(b, [-SIGN_HW + 0.35 + i * 0.31, 0.15, 0.006], [0.05, 0.025, 0.004], WHITE, EMISSIVE);
  return b;
}

/** Rodolphe's stage apron: 16 tiles wide from x = 0, 0.9 high, top at y = 0. */
const APRON_W = 16,
  APRON_H = 0.9;
/** The marquee's bulb pitch and baseline: a full line with accents fits the apron. */
export const MARQUEE_PX = 0.08,
  MARQUEE_Y = -APRON_H + 0.05;

/**
 * The LED fascia across the front of Rodolphe's stage: a navy board between two
 * gold trims, facing the audience (the bulb text is drawn on top of it).
 */
function fascia() {
  const b = new MeshBuilder();
  const cx = APRON_W / 2;
  rb(b, [cx, -APRON_H / 2, -0.02], [cx, APRON_H / 2, 0.02], 0.015, '#151a3d', MATTE, 2);
  for (const y of [-0.05, -APRON_H + 0.05])
    rb(b, [cx, y, 0.012], [cx, 0.035, 0.012], 0.01, '#d9a930', GLOSSY, 2);
  return b;
}

/**
 * Footlights along the front edge of Rodolphe's stage, 16 tiles from x = 0: every
 * other bulb (`odd` picks the other half), with the dark housings on the even set.
 * @param {number} odd
 */
function footlights(odd) {
  const b = new MeshBuilder();
  for (let i = 0; i < 32; i++) {
    const x = 0.25 + i * 0.5;
    if (!odd && i % 2 === 0)
      rb(b, [x + 0.25, 0.03, 0], [0.24, 0.03, 0.06], 0.02, GRAPHITE, GLOSSY, 2);
    if (i % 2 === odd)
      b.ellipsoid([x, 0.07, 0.015], [0.06, 0.05, 0.045], WHITE, { mat: EMISSIVE, seg: 3 });
  }
  return b;
}

/** Captions of the arena signs, as the duel goes. */
export const SIGN_TEXT = {
  ts: 'TECHNOLOGIES & SERVICES',
  backup: 'SITE DE SECOURS',
  valid: 'DOSSIER VALIDÉ',
  signed: 'ENVELOPPE SIGNÉE',
  rodolphe: 'RODOLPHE',
  west: 'RÉGION OUEST',
  tour: 'TOURNÉE RÉGIONALE',
  finale: 'GRAND FINAL',
  energy: 'QUELLE ÉNERGIE !',
};

/** @param {WebGL2RenderingContext} gl */
function bossModels(gl) {
  /** @param {MeshBuilder} b */
  const mesh = (b) => new Mesh(gl, b.build());
  /** Julien's captions: small LEDs under his name (accents stop short of it). @param {string} text */
  const led = (text) => mesh(signText(text, 0.05, 0.22, 0.012));
  /** Rodolphe's captions: bulbs on the stage apron, accents inside its top edge. @param {string} text */
  const bulbs = (text) => mesh(signText(text, MARQUEE_PX, MARQUEE_Y, 0.04, true));
  return {
    halo: mesh(halo()),
    shock: mesh(shockRing()),
    arc: mesh(arc()),
    reticle: mesh(reticle()),
    brackets: mesh(brackets(1.5, 2.6)),
    pool: mesh(lightPool()),
    bolts: mesh(bolts()),
    nocSign: mesh(nocSign()),
    nocLeds: mesh(nocLeds()),
    nocName: mesh(signText('JULIEN', 0.12, 0.76, 0.012)),
    fascia: mesh(fascia()),
    footA: mesh(footlights(0)),
    footB: mesh(footlights(1)),
    caption: {
      ts: led(SIGN_TEXT.ts),
      backup: led(SIGN_TEXT.backup),
      valid: led(SIGN_TEXT.valid),
      signed: led(SIGN_TEXT.signed),
      rodolphe: bulbs(SIGN_TEXT.rodolphe),
      west: bulbs(SIGN_TEXT.west),
      tour: bulbs(SIGN_TEXT.tour),
      finale: bulbs(SIGN_TEXT.finale),
      energy: bulbs(SIGN_TEXT.energy),
      signedShow: bulbs(SIGN_TEXT.signed),
    },
  };
}

// ---- Live cables in a pit (JN-1) --------------------------------------------------------
// The `^` tiles: loose cables that snake and loop over the pit's cable tray, a cut
// one whose copper ends curl up and spark, more hanging over the walls, and a yellow
// « danger électrique » triangle at the front. Dark insulation, small copper and red
// sleeves: nothing lies flat and orange across the pit, so it never reads as a step.

/** Dark insulation of the loose cables. */
const SHEATH = ['#1c1d22', '#2a2f3a', '#141417'];
/** Bare copper strands and the red warning sleeves. */
const COPPER = '#d98a4a';
const SLEEVE = '#b3261e';
const SIGN_YELLOW = '#ffcc33';
const SIGN_INK = '#16161a';

/**
 * Where the cut cable of each pit tile sparks, from the tile's centre at the top of
 * its cable tray; and the stripped ends of the cables hanging over a pit wall, from
 * the top of that wall (x into the pit, for a drop of PIT.drop tiles).
 */
export const PIT = {
  /** Height of the cable tray above the bottom of the `^` tile (the voxels' top). */
  bed: 0.625,
  /** Gap in the cut cable, centred on the tile. */
  gap: 0.06,
  spark: [0, 0.29, 0.25],
  /** Drop the hanging cables are modelled for (wall top to tray), scaled to the pit's. */
  drop: 1.375,
  drapeEnds: [
    [0.45, -1.2, -0.3],
    [0.38, -1.28, 0.32],
  ],
};

/** @param {number[]} a @param {number[]} b */
const cross3 = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** @param {number[]} a */
const unit3 = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * A round cable along `path(v)` for v in [0, 1], `n` rings of `seg` sides, its
 * section carried along without twisting.
 * @param {MeshBuilder} b @param {(v: number) => number[]} path @param {number} n
 * @param {number} r @param {string} color @param {number} [mat] @param {number} [seg]
 */
function tube(b, path, n, r, color, mat = MATTE, seg = 6) {
  /** @type {number[][]} */
  const P = [];
  /** @type {number[][]} */
  const N1 = [];
  /** @type {number[][]} */
  const N2 = [];
  let prev = /** @type {number[] | null} */ (null);
  for (let j = 0; j <= n; j++) {
    const v = j / n;
    const p = path(v);
    const a = path(Math.max(0, v - 0.002)),
      c = path(Math.min(1, v + 0.002));
    const t = unit3([c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    let n1;
    if (prev) {
      // Parallel transport: last ring's side vector, made square to the new tangent.
      const d = prev[0] * t[0] + prev[1] * t[1] + prev[2] * t[2];
      n1 = unit3([prev[0] - d * t[0], prev[1] - d * t[1], prev[2] - d * t[2]]);
    } else n1 = unit3(cross3(t, Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    prev = n1;
    P.push(p);
    N1.push(n1);
    N2.push(cross3(n1, t));
  }
  b.grid(
    seg,
    n,
    (u, v) => {
      const j = Math.round(v * n);
      const a = u * Math.PI * 2;
      const cs = Math.cos(a),
        sn = Math.sin(a);
      const d = [0, 1, 2].map((k) => cs * N1[j][k] + sn * N2[j][k]);
      return { p: [0, 1, 2].map((k) => P[j][k] + r * d[k]), n: d };
    },
    rgb(color),
    mat,
  );
}

/**
 * A smooth curve through `pts` (Catmull-Rom), as a path for tube().
 * @param {number[][]} pts @returns {(v: number) => number[]}
 */
function spline(pts) {
  const n = pts.length - 1;
  return (v) => {
    const f = Math.min(n - 1e-9, Math.max(0, v) * n);
    const i = Math.floor(f),
      s = f - i;
    const p0 = pts[Math.max(0, i - 1)],
      p1 = pts[i],
      p2 = pts[i + 1],
      p3 = pts[Math.min(n, i + 2)];
    return [0, 1, 2].map(
      (k) =>
        0.5 *
        (2 * p1[k] +
          (-p0[k] + p2[k]) * s +
          (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * s * s +
          (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * s * s * s),
    );
  };
}

/**
 * Bare copper strands fanning out of a cut end at `p`, pointing along `angle` in the
 * screen plane.
 * @param {MeshBuilder} b @param {number[]} p @param {number} angle
 */
function strands(b, p, angle) {
  for (let i = 0; i < 4; i++) {
    const a = angle + (i - 1.5) * 0.32;
    const len = 0.09 + (i % 2) * 0.03;
    posed(
      b,
      rotZ(a),
      [p[0] + Math.cos(a) * len * 0.5, p[1] + Math.sin(a) * len * 0.5, p[2] + (i - 1.5) * 0.012],
      () => flatBox(b, [0, 0, 0], [len / 2, 0.007, 0.007], COPPER, GLOSSY),
    );
  }
}

/** @param {number} a @param {number} b @param {number} x */
const smooth = (a, b, x) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/**
 * `len` tiles of the pit's loose cables, centred on x, origin on the cable tray. The
 * pattern repeats every tile, so runs of these meet seamlessly: two cables loop up
 * and snake back and forth, the front one is cut in the middle of each tile with
 * its ends curled up, copper out.
 * @param {number} len Whole tiles.
 */
function pitCables(len) {
  const b = new MeshBuilder();
  const x0 = -len / 2;
  const frac = (/** @type {number} */ x) => x - Math.floor(x);
  /** @type {Array<[number, number, number, number, number]>} z, sway, loop, phase, radius */
  const loops = [
    [-1.0, 0.12, 0.17, 0.15, 0.045],
    [-0.4, 0.1, 0.27, 0.6, 0.05],
  ];
  loops.forEach(([z0, sway, loop, ph, r], i) => {
    /** @param {number} x */
    const at = (x) => {
      const u = frac(x - x0);
      const hump = Math.max(0, Math.sin((u + ph) * Math.PI * 2));
      return [x, r + loop * hump * hump, z0 + sway * Math.sin((u + ph * 0.5) * Math.PI * 2)];
    };
    tube(b, (v) => at(x0 + v * len), 28 * len, r, SHEATH[i]);
    // Red sleeves where these cables were taped: small, the code colour for danger.
    for (let k = 0; k < len; k++) {
      const s = x0 + k + 0.3;
      tube(b, (v) => at(s + v * 0.07), 2, r + 0.016, SLEEVE);
    }
  });
  // The cut cable: flat on the tray, rising to two bare ends at the middle of each tile.
  const r = PIT.spark[2];
  /** @param {number} x */
  const cut = (x) => {
    const d = Math.abs(frac(x - x0) - 0.5);
    return [x, 0.055 + (PIT.spark[1] - 0.075) * (1 - smooth(PIT.gap, 0.24, d)), r];
  };
  /** @param {number} a @param {number} c */
  const piece = (a, c) =>
    tube(b, (v) => cut(a + v * (c - a)), Math.ceil((c - a) * 28), 0.055, SHEATH[2]);
  piece(x0, x0 + 0.5 - PIT.gap);
  for (let k = 0; k < len; k++) {
    const mid = x0 + k + 0.5;
    if (k < len - 1) piece(mid + PIT.gap, mid + 1 - PIT.gap);
    strands(b, [mid - PIT.gap, PIT.spark[1] - 0.02, r], 0.5);
    strands(b, [mid + PIT.gap, PIT.spark[1] - 0.02, r], Math.PI - 0.5);
  }
  piece(x0 + len - 0.5 + PIT.gap, x0 + len);
  return b;
}

/**
 * Two cables hanging over the top of a pit wall: origin on the wall's top corner,
 * x into the pit, modelled for a drop of PIT.drop. They lie on the ledge, bend over
 * the edge, hang down the wall and curl into the pit, copper out.
 */
function pitDrape() {
  const b = new MeshBuilder();
  const runs = [
    [
      [-0.5, 0.05, -0.3],
      [-0.2, 0.05, -0.31],
      [0.03, 0.0, -0.32],
      [0.07, -0.35, -0.31],
      [0.06, -0.8, -0.3],
      [0.1, -1.18, -0.3],
      [0.28, -1.32, -0.3],
      PIT.drapeEnds[0],
    ],
    [
      [-0.45, 0.05, 0.32],
      [-0.15, 0.05, 0.32],
      [0.03, 0.0, 0.32],
      [0.07, -0.4, 0.32],
      [0.09, -0.95, 0.32],
      [0.2, -1.3, 0.32],
      PIT.drapeEnds[1],
    ],
  ];
  runs.forEach((pts, i) => {
    const path = spline(pts);
    tube(b, path, 40, 0.05, SHEATH[i]);
    tube(b, (v) => path(0.28 + v * 0.04), 2, 0.066, SLEEVE);
    const end = pts[pts.length - 1],
      before = path(0.97);
    strands(b, end, Math.atan2(end[1] - before[1], end[0] - before[0]));
  });
  return b;
}

/**
 * The « danger électrique » sign standing at the front of a pit: a yellow triangle
 * with a black rim and a black lightning bolt, on a short post. Origin at the foot
 * of the post, 0.62 high, facing +z.
 */
function shockSign() {
  const b = new MeshBuilder();
  flatBox(b, [0, 0.13, -0.02], [0.025, 0.13, 0.015], GRAPHITE);
  const cy = 0.4;
  /** @param {number} side @param {number} z @param {string} color @param {number} mat */
  const triangle = (side, z, color, mat) => {
    const h = (side * Math.sqrt(3)) / 2;
    const col = rgb(color);
    for (const p of [
      [-side / 2, cy - h / 3, z],
      [side / 2, cy - h / 3, z],
      [0, cy + (2 * h) / 3, z],
    ])
      b.vertex(p, [0, 0, 1], col, mat);
  };
  triangle(0.5, 0, SIGN_INK, MATTE);
  triangle(0.4, 0.006, SIGN_YELLOW, EMISSIVE);
  // The bolt: a Z of three strokes, the last one ending in a point.
  /** @type {Array<[number, number, number, number]>} */
  const strokes = [
    [0.035, 0.1, -0.03, 0.0],
    [-0.03, 0.0, 0.03, 0.0],
    [0.03, 0.0, -0.025, -0.08],
  ];
  for (const [xa, ya, xb, yb] of strokes) {
    const len = Math.hypot(xb - xa, yb - ya);
    posed(b, rotZ(Math.atan2(yb - ya, xb - xa)), [(xa + xb) / 2, cy + (ya + yb) / 2, 0.012], () =>
      flatBox(b, [0, 0, 0], [len / 2 + 0.012, 0.014, 0.004], SIGN_INK),
    );
  }
  posed(b, rotZ(-0.95), [-0.03, cy - 0.085, 0.012], () =>
    flatBox(b, [0, 0, 0], [0.03, 0.022, 0.004], SIGN_INK),
  );
  return b;
}

/** Builders of the pit models, for the tests. */
export const PIT_MODELS = { pitCables, pitDrape, shockSign };

// IN-38 « Rubalise du vide »: a red and white tape between two little cones at the
// rim of every drop into cables or the void, with a red chevron on the rim's cone
// pointing down. It stands up, facing the screen (a mark flat on a floor above the
// camera's eye would vanish), at the front of the floor, out of the hero's way.

const TAPE_RED = '#ff3b2f';
const TAPE_WHITE = '#f4f2ec';

/** Where the tape stands (tiles): rim side first, from the floor top. */
export const RUBALISE = Object.freeze({
  /** In front of the play plane, on the floor's front edge. */
  z: 1.1,
  /** Cones: one at the rim, one this far back on the floor. */
  near: 0.14,
  far: 0.9,
  cone: 0.42,
  /** Middle of the tape above the floor (IN-38: 0.35). */
  tape: 0.35,
  /** Tape height; « Repères renforcés » makes it thicker and hatched. */
  band: 0.07,
  bandStrong: 0.13,
  /** The chevron on the rim's cone: tip and arms' top above the floor. */
  tip: 0.5,
  top: 0.8,
});

/**
 * A flat quad facing +z, corners given anticlockwise as [x, y].
 * @param {MeshBuilder} b @param {number[][]} q @param {number} z @param {string} color @param {number} mat
 */
function quad(b, q, z, color, mat) {
  const [p0, p1, p2, p3] = q;
  b.grid(
    1,
    1,
    (u, v) => {
      const ax = p0[0] + (p1[0] - p0[0]) * u,
        ay = p0[1] + (p1[1] - p0[1]) * u,
        bx = p3[0] + (p2[0] - p3[0]) * u,
        by = p3[1] + (p2[1] - p3[1]) * u;
      return { p: [ax + (bx - ax) * v, ay + (by - ay) * v, z], n: [0, 0, 1] };
    },
    rgb(color),
    mat,
  );
}

/**
 * A bar from (x0, y0) to (x1, y1), `w` thick, as a quad facing +z.
 * @param {MeshBuilder} b @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1
 * @param {number} w @param {number} z @param {string} color @param {number} mat
 */
function bar(b, x0, y0, x1, y1, w, z, color, mat) {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const nx = (-(y1 - y0) / len) * (w / 2),
    ny = ((x1 - x0) / len) * (w / 2);
  const q = [
    [x0 - nx, y0 - ny],
    [x1 - nx, y1 - ny],
    [x1 + nx, y1 + ny],
    [x0 + nx, y0 + ny],
  ];
  // Anticlockwise seen from +z whichever way the bar runs.
  const cross =
    (q[1][0] - q[0][0]) * (q[3][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[3][0] - q[0][0]);
  quad(b, cross > 0 ? q : [q[0], q[3], q[2], q[1]], z, color, mat);
}

/**
 * One rubalise, added to `b` (IN-38): rim at x, floor top at y, the drop on `side`.
 * @param {MeshBuilder} b @param {number} x @param {number} y @param {number} side
 * @param {boolean} strong « Repères renforcés »: thicker, hatched tape.
 */
function rubalise(b, x, y, side, strong) {
  const R = RUBALISE;
  const z = R.z;
  const near = x - side * R.near,
    far = x - side * R.far;
  for (const cx of [near, far]) {
    const s = b.mat.length;
    rb(b, [0, 0.015, 0], [0.12, 0.015, 0.12], 0.01, GRAPHITE, MATTE, 2);
    // The cone in red, white, red bands.
    /** @type {Array<[number, number, string, number]>} */
    const bands = [
      [0.03, 0.16, TAPE_RED, EMISSIVE],
      [0.16, 0.26, TAPE_WHITE, MATTE],
      [0.26, R.cone, TAPE_RED, EMISSIVE],
    ];
    /** @param {number} h */
    const r = (h) => 0.095 - (h / R.cone) * 0.07;
    for (const [h0, h1, color, mat] of bands)
      b.lathe(
        [0, 0, 0],
        [
          [r(h0), h0],
          [r(h1), h1],
        ],
        color,
        { mat, seg: 8 },
      );
    b.lathe(
      [0, 0, 0],
      [
        [r(R.cone), R.cone],
        [0, R.cone],
      ],
      TAPE_RED,
      { mat: EMISSIVE, seg: 8 },
    );
    place(b, s, [1, 0, 0, 0, 1, 0, 0, 0, 1], [cx, y, z]);
  }
  // The tape: stripes slanted when hatched, square otherwise.
  const h = strong ? R.bandStrong : R.band;
  const y0 = y + R.tape - h / 2,
    y1 = y + R.tape + h / 2;
  const a = Math.min(near, far) + 0.06,
    e = Math.max(near, far) - 0.06;
  const n = Math.max(3, Math.round((e - a) / 0.11));
  const step = (e - a) / n;
  const lean = strong ? h * 0.8 : 0;
  quad(
    b,
    [
      [a, y0],
      [e, y0],
      [e, y1],
      [a, y1],
    ],
    z + 0.005,
    TAPE_WHITE,
    MATTE,
  );
  for (let i = 0; i < n; i += 2) {
    const u0 = a + i * step,
      u1 = Math.min(e, u0 + step);
    quad(
      b,
      [
        [u0, y0],
        [u1, y0],
        [Math.min(e, u1 + lean), y1],
        [Math.min(e, u0 + lean), y1],
      ],
      z + 0.01,
      TAPE_RED,
      EMISSIVE,
    );
  }
  // The chevron on the rim's cone, pointing down, on a dark outline.
  const w = 0.17;
  for (const [t, color, mat, dz] of /** @type {const} */ ([
    [0.1, GRAPHITE, MATTE, 0.02],
    [0.06, TAPE_RED, EMISSIVE, 0.025],
  ])) {
    bar(b, near - w, y + R.top, near, y + R.tip, t, z + dz, color, mat);
    bar(b, near, y + R.tip, near + w, y + R.top, t, z + dz + 0.001, color, mat);
  }
}

/**
 * Every rubalise of a stage in one model (IN-38): one draw for the whole stage,
 * in world coordinates.
 * @param {ReadonlyArray<{x: number, y: number, side: number}>} edges
 * @param {boolean} [strong] With the stronger cues option (thicker, hatched tape).
 */
export function edgeMarks(edges, strong = false) {
  const b = new MeshBuilder();
  for (const e of edges) rubalise(b, e.x, e.y, e.side, strong);
  return b;
}

/** IN-47: what glows through the cracks of a slab: live cables red, the void night blue. */
export const SLAB_GLOW = Object.freeze({ cables: '#ff3b2f', void: '#4a7dff' });

/**
 * IN-47: the glow through the cracks of a run of `n` slabs that give onto live cables
 * (red zigzags, like sparks) or the void (blue chevrons pointing down): on the top
 * cracks and across the front edge, facing the screen. Same origin as `loose` (top
 * face, centred on the run), drawn over it.
 * @param {'cables' | 'void'} cause @param {number} n
 */
function slabGlow(cause, n) {
  const b = new MeshBuilder();
  const color = SLAB_GLOW[cause];
  for (let k = 0; k < n; k++) {
    const cx = -n / 2 + k + 0.5;
    for (const [z, d] of [
      [1.45, 1],
      [0.55, -1],
      [-0.4, -1],
    ])
      for (let i = 0; i < 4; i++)
        posed(b, rotY(d * (i % 2 ? 0.6 : -0.6)), [cx - 0.36 + i * 0.24, 0.004, z], () =>
          flatBox(b, [0, 0, 0], [0.13, 0.002, 0.009], color, EMISSIVE),
        );
    // The front edge (z 1.875, from y -0.19 to 0): the light leaking through.
    const z = 1.882;
    if (cause === 'cables')
      for (let i = 0; i < 5; i++) {
        const x0 = cx - 0.45 + i * 0.18;
        bar(
          b,
          x0,
          i % 2 ? -0.05 : -0.14,
          x0 + 0.18,
          i % 2 ? -0.14 : -0.05,
          0.035,
          z,
          color,
          EMISSIVE,
        );
      }
    else
      for (let i = 0; i < 3; i++) {
        const x0 = cx - 0.3 + i * 0.3;
        bar(b, x0 - 0.08, -0.04, x0, -0.15, 0.035, z, color, EMISSIVE);
        bar(b, x0, -0.15, x0 + 0.08, -0.04, 0.035, z, color, EMISSIVE);
      }
  }
  return b;
}

/** Builders of the IN-38 / IN-47 models, for the tests. */
export const EDGE_MODELS = { edgeMarks, slabGlow };

/**
 * @param {WebGL2RenderingContext} gl
 */
export function buildThings(gl) {
  /** @param {MeshBuilder} b */
  const mesh = (b) => new Mesh(gl, b.build());
  return {
    ticket: mesh(ticket()),
    key: mesh(purchaseOrder()),
    badge: mesh(badge()),
    envelope: mesh(envelope()),
    loose: mesh(loose()),
    panel: mesh(panel()),
    bottle: mesh(bottle()),
    door: mesh(door()),
    reader: mesh(reader('#ff5e5e')),
    readerOn: mesh(reader('#58ff9a')),
    checkpoint: mesh(checkpoint('#4fb3ff')),
    checkpointOn: mesh(checkpoint('#58ff9a')),
    cr: mesh(report()),
    ammo: mesh(ream()),
    exit: mesh(exitDoor(true)),
    exitLocked: mesh(exitDoor(false)),
    concert: mesh(concertTickets()),
    valve: mesh(valve(false)),
    valveOn: mesh(valve(true)),
    wetSign: mesh(wetSign()),
    vacuumSpring: mesh(vacuumSpring()),
    pile: mesh(filePile()),
    pitCables: mesh(pitCables(1)),
    pitCables2: mesh(pitCables(2)),
    pitCables4: mesh(pitCables(4)),
    pitDrape: mesh(pitDrape()),
    shockSign: mesh(shockSign()),
    slabCables: mesh(slabGlow('cables', 1)),
    slabCables2: mesh(slabGlow('cables', 2)),
    slabCables4: mesh(slabGlow('cables', 4)),
    slabVoid: mesh(slabGlow('void', 1)),
    slabVoid2: mesh(slabGlow('void', 2)),
    slabVoid4: mesh(slabGlow('void', 4)),
    boss: bossModels(gl),
  };
}
