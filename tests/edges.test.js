import { describe, expect, it } from 'vitest';
import { Camera } from '../src/app/camera.js';
import { placeAt } from '../src/app/devlinks.js';
import { EdgeMarks, LAYOUT, rubaliseModel } from '../src/app/draw-edges.js';
import { heroPose } from '../src/app/poses.js';
import { CAST } from '../src/data/cast.js';
import { LEVELS } from '../src/data/levels/index.js';
import { HERO, TILE, createSim, dropAhead, step, tileAt } from '../src/game/sim.js';
import { ceilingThreat, solid } from '../src/game/world.js';
import { lethalEdges, slabCover } from '../src/game/traps.js';
import { EDGE_MODELS, RUBALISE, buildThings } from '../src/gfx/things.js';
import { DrawPool, buildCharacter, poseCharacter, poseOptions } from '../src/gfx/characters.js';
import { input, room, sim } from './mechanics-kit.js';

/** @typedef {import('./mechanics-kit.js').Sim} Sim */

/** A WebGL2 stand-in: every method is a no-op, every constant is 0. */
const gl = /** @type {WebGL2RenderingContext} */ (
  /** @type {unknown} */ (
    new Proxy(
      {},
      { get: (_, k) => (typeof k === 'string' && k === k.toUpperCase() ? 0 : () => ({})) },
    )
  )
);

const DOWN = input({ down: true });

/**
 * Where a hero dropped down column n from row r ends up, on the bare stage (no
 * enemies, traps or lifts: only the tiles), holding « down » so no ledge catches them.
 * `open` first empties that tile (a slab gone). Real physics: the cause of death, or
 * null once on firm ground.
 * @param {Sim} s @param {number} n @param {number} r
 */
function drop(s, n, r) {
  Object.assign(s.hero, {
    x: n + 0.5 - HERO.w / 2,
    y: r,
    vx: 0,
    vy: 0,
    state: 'air',
    stateTime: 0,
    fallFrom: r,
    invuln: 0,
  });
  for (let i = 0; i < 240; i++) {
    step(s, DOWN);
    if (s.hero.state === 'dead') return s.events.find((e) => e.type === 'death')?.cause ?? 'dead';
    if (s.hero.state === 'ground' && i > 2) return null;
  }
  return 'still falling';
}

/** A bare copy of a stage: tiles only, relaxed mode (lethal causes still kill). @param {import('../src/game/world.js').LevelDef} level */
function bare(level) {
  const s = createSim(level, 'kevin');
  s.things = [];
  s.assist = true;
  return s;
}

/** Floor a hero can stand on: solid, not a slab, two free rows above. @param {Sim} s @param {number} c @param {number} r */
const stand = (s, c, r) =>
  solid(s, c, r - 1) &&
  tileAt(s, c, r - 1) !== TILE.LOOSE &&
  !solid(s, c, r) &&
  !solid(s, c, r + 1) &&
  tileAt(s, c, r) !== TILE.HAZARD;
/** A column the hero fits down. @param {Sim} s @param {number} c @param {number} r */
const fits = (s, c, r) =>
  !solid(s, c, r) &&
  !solid(s, c, r + 1) &&
  tileAt(s, c, r) !== TILE.HAZARD &&
  tileAt(s, c, r + 1) !== TILE.HAZARD;

describe('IN-38 « Rubalise du vide »', () => {
  for (const [i, level] of LEVELS.entries())
    it(`marks every rim a fall from kills, and no safe one: ${i} ${level.id}`, () => {
      const layout = createSim(level, 'kevin');
      const marked = new Set(lethalEdges(layout).map((e) => `${e.x},${e.y},${e.side}`));
      const s = bare(level);
      const missing = [];
      const extra = [];
      let lethal = 0;
      for (let r = 1; r < s.h - 1; r++)
        for (let c = 0; c < s.w; c++) {
          if (!stand(s, c, r)) continue;
          for (const side of [-1, 1]) {
            const n = c + side;
            if (n < 0 || n >= s.w || !fits(s, n, r)) continue;
            const cause = drop(s, n, r);
            const key = `${side > 0 ? c + 1 : c},${r},${side}`;
            const dies = cause === 'cables' || cause === 'void';
            if (dies) lethal++;
            if (dies && !marked.has(key)) missing.push(`${key} ${cause}`);
            if (!dies && marked.has(key)) extra.push(`${key} ${cause}`);
          }
        }
      expect(missing).toEqual([]);
      expect(extra).toEqual([]);
      expect(marked.size).toBe(lethal);
      // Every one of them gets its cones and tape, as drawn.
      const edges = lethalEdges(layout);
      const b = rubaliseModel(edges);
      const R = RUBALISE;
      const top = R.cone * LAYOUT.squat;
      const tape = R.tape * LAYOUT.squat;
      const untaped = [];
      for (const e of edges) {
        let cones = 0,
          ribbon = 0;
        for (let i = 0; i < b.pos.length; i += 3) {
          const [x, y] = [b.pos[i], b.pos[i + 1]];
          if (Math.abs(y - e.y - top) < 1e-4) {
            if (Math.abs(x - (e.x - e.side * R.near)) < 1e-4) cones |= 1;
            if (Math.abs(x - (e.x - e.side * R.far)) < 1e-4) cones |= 2;
          }
          const across = (e.x - x) * e.side;
          if (Math.abs(y - e.y - tape) < 0.06 && across > R.near && across < R.far) ribbon++;
        }
        if (cones !== 3 || ribbon < 4) untaped.push(`${e.x},${e.y},${e.side}`);
      }
      expect(untaped).toEqual([]);
    }, 60_000);

  it('is there from the first stage: the Parking has its cable pits taped off', () => {
    const edges = lethalEdges(createSim(LEVELS[0], 'kevin'));
    expect(edges.length).toBeGreaterThan(4);
    expect(edges.every((e) => e.cause === 'cables')).toBe(true);
  });

  it('tapes both rims of a cable pit, on the side each one drops', () => {
    // Floor y = 0..2; a two-tile pit at x 6–7 with cables at its bottom.
    const def = room(14, [
      [' ', 6, 2],
      [' ', 7, 2],
      ['^', 6, 1],
      ['^', 7, 1],
    ]);
    expect(lethalEdges(sim(def))).toEqual([
      { x: 6, y: 3, side: 1, cause: 'cables' },
      { x: 8, y: 3, side: -1, cause: 'cables' },
    ]);
    // The same hole down to a floor is a step: no tape.
    const safe = room(14, [
      [' ', 6, 2],
      [' ', 7, 2],
    ]);
    expect(lethalEdges(sim(safe))).toEqual([]);
  });

  it('draws every rubalise of a stage as one item, with no glow at the rim ahead', () => {
    const s = createSim(LEVELS[0], 'kevin');
    const marks = new EdgeMarks(gl, s);
    const view = fakeView();
    const e = marks.edges.find((k) => k.side === 1);
    if (!e) throw new Error('no rim dropping right');
    // Walking right towards it, two tiles short.
    Object.assign(s.hero, { x: e.x - 2 - HERO.w / 2, y: e.y, facing: 1, state: 'ground' });
    /** @type {import('../src/gfx/renderer.js').DrawItem[]} */
    const items = [];
    marks.draw(view, items, s, 0);
    expect(items[0].mesh).toBe(marks.mesh);
    expect(items[0].noShadow).toBe(true);
    expect(items.filter((it) => it.mesh === marks.mesh)).toHaveLength(1);
    // The red chevron's glow is gone, and no slab carries a mark: the rubalise alone.
    expect(items).toHaveLength(1);
    // « Repères renforcés »: the thicker, hatched tape.
    items.length = 0;
    marks.draw({ ...view, cues: true }, items, s, 0);
    expect(items[0].mesh).toBe(marks.strong);
  });

  it('stands up facing the screen, at the IN-38 height (the model before it is laid out)', () => {
    const b = EDGE_MODELS.edgeMarks([{ x: 10, y: 3, side: 1 }]);
    let maxY = -Infinity,
      minX = Infinity,
      maxX = -Infinity;
    for (let i = 0; i < b.pos.length; i += 3) {
      minX = Math.min(minX, b.pos[i]);
      maxX = Math.max(maxX, b.pos[i]);
      maxY = Math.max(maxY, b.pos[i + 1]);
    }
    // The cones' tips are the highest point (no chevron over them); nothing past the rim.
    expect(maxY).toBeCloseTo(3 + RUBALISE.cone, 5);
    expect(maxX).toBeLessThan(10);
    expect(minX).toBeGreaterThan(10 - RUBALISE.far - 0.2);
  });

  it('has no red chevron left, on any stage, plain or with « Repères renforcés »', () => {
    expect(Object.keys(RUBALISE).sort()).toEqual(
      ['band', 'bandStrong', 'cone', 'far', 'near', 'tape', 'z'].sort(),
    );
    for (const level of LEVELS) {
      const edges = lethalEdges(createSim(level, 'kevin'));
      for (const strong of [false, true]) {
        const b = rubaliseModel(edges, strong);
        const raw = EDGE_MODELS.edgeMarks(edges, strong);
        // Same triangles as the model, every one under the cones' tips and behind the hero.
        expect(b.pos.length).toBe(raw.pos.length);
        let above = 0,
          front = 0;
        for (let i = 0; i < b.pos.length; i += 9) {
          const e = edges[Math.floor(i / (b.pos.length / edges.length))];
          const tip = e.y + RUBALISE.cone * LAYOUT.squat + 1e-4;
          if (b.pos[i + 1] > tip && b.pos[i + 4] > tip && b.pos[i + 7] > tip) above++;
          if (b.pos[i + 2] > 0 || b.pos[i + 5] > 0 || b.pos[i + 8] > 0) front++;
        }
        expect(above, `${level.id}: a triangle above the cones`).toBe(0);
        expect(front, `${level.id}: a triangle in front of the hero`).toBe(0);
      }
    }
  });
});

describe('JN-22 the rubalise never hides the hero at the rim', () => {
  /** A rim on each side, 3 tiles up. */
  const EDGES = [
    { x: 10, y: 3, side: 1 },
    { x: 14, y: 3, side: -1 },
  ];

  it('lays the cones and tape behind the hero, low', () => {
    for (const strong of [false, true]) {
      const raw = EDGE_MODELS.edgeMarks(EDGES, strong);
      const b = rubaliseModel(EDGES, strong);
      expect(b.pos.length).toBe(raw.pos.length);
      expect(b.mat.length).toBe(raw.mat.length);
      for (let i = 0; i < b.pos.length; i += 3) {
        const [y, z] = [b.pos[i + 1], b.pos[i + 2]];
        // Cones and tape: behind the hero's plane, low (the tape at ankle height).
        expect(z).toBeLessThan(-0.45);
        expect(y).toBeLessThan(3 + RUBALISE.cone * LAYOUT.squat + 0.01);
        expect(Number.isFinite(b.nrm[i] + b.nrm[i + 1] + b.nrm[i + 2])).toBe(true);
      }
      // The tape's top stays at the floor (≤ 0.3 tile), whichever cues are on.
      const band = strong ? RUBALISE.bandStrong : RUBALISE.band;
      expect((RUBALISE.tape + band / 2) * LAYOUT.squat).toBeLessThanOrEqual(0.3);
    }
  });

  const casts = {
    kevin: buildCharacter(gl, CAST.kevin),
    charline: buildCharacter(gl, CAST.charline),
  };
  const SCREENS = {
    pc: { aspect: 1280 / 720, lift: 0 },
    portrait: { aspect: 412 / 915, lift: 1.1 },
  };
  // The audit's links (BACKLOG JN-22), each seen on both screens.
  /** @type {Array<{stage: number, room: number, hero: 'kevin' | 'charline', what: string}>} */
  const LINKS = [
    { stage: 5, room: 1, hero: 'kevin', what: 'Intercontrat, la fosse' },
    { stage: 1, room: 0, hero: 'charline', what: 'LCP7, bureau du DP' },
    { stage: 7, room: 2, hero: 'charline', what: 'Séminaire, passerelle' },
    { stage: 4, room: 8, hero: 'kevin', what: 'Toit, panneaux solaires' },
  ];

  /**
   * Where the room audit puts the hero (scripts/captures.js spotsIn, first spot): the
   * floor nearest the middle of the room.
   * @param {Sim} s @param {number} room
   */
  function auditSpot(s, room) {
    const at = (/** @type {number} */ c, /** @type {number} */ r) =>
      r >= s.h ? 0 : r < 0 ? 1 : s.tiles[c + r * s.w];
    const mid = room * 20 + 10;
    for (let d = 0; d < 10; d++)
      for (const c of [mid + d, mid - d - 1])
        for (let r = 1; r < s.h; r++)
          if ((at(c, r - 1) === 1 || at(c, r - 1) === 6) && !at(c, r) && !at(c, r + 1))
            return { x: c + 0.2, y: r };
    throw new Error(`no spot in room ${room}`);
  }

  /** @param {Float32Array} m @param {number} x @param {number} y @param {number} z */
  const ndc = (m, x, y, z) => {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [
      (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
      (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
    ];
  };
  const box = () => ({
    x0: Infinity,
    x1: -Infinity,
    y0: Infinity,
    y1: -Infinity,
    z0: Infinity,
    z1: -Infinity,
  });
  /** @param {ReturnType<typeof box>} b @param {Float32Array} m @param {number} x @param {number} y @param {number} z */
  const grow = (b, m, x, y, z) => {
    const [sx, sy] = ndc(m, x, y, z);
    b.x0 = Math.min(b.x0, sx);
    b.x1 = Math.max(b.x1, sx);
    b.y0 = Math.min(b.y0, sy);
    b.y1 = Math.max(b.y1, sy);
    b.z0 = Math.min(b.z0, z);
    b.z1 = Math.max(b.z1, z);
  };
  /** @param {ReturnType<typeof box>} a @param {ReturnType<typeof box>} b */
  const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

  for (const L of LINKS)
    for (const [screen, S] of Object.entries(SCREENS))
      it(`keeps cones and tape off ${L.hero} at ${L.what} (${screen})`, () => {
        const s = createSim(LEVELS[L.stage], L.hero);
        placeAt(s, L.room, auditSpot(s, L.room));
        const h = s.hero;
        const focus = {
          x: h.x + HERO.w / 2,
          y: h.y - S.lift,
          facing: h.facing,
          peek: 0,
          drop: dropAhead(s),
          ceiling: ceilingThreat(s),
          pads: S.lift,
          land: null,
        };
        const bounds = { w: s.w, h: s.h, sky: LEVELS[L.stage].theme === 'rooftop' ? 4 : 0 };
        const cam = new Camera();
        cam.snap(focus.x, focus.y);
        let out = cam.update(1 / 60, S.aspect, focus, bounds);
        for (let i = 0; i < 300; i++) out = cam.update(1 / 60, S.aspect, focus, bounds);
        const m = out.viewProj;
        // The hero's box: every part of the posed body, its 8 corners projected.
        /** @type {import('../src/gfx/renderer.js').DrawItem[]} */
        const parts = [];
        const o = poseOptions(CAST[L.hero].scale, 1, 0.55);
        poseCharacter(
          casts[L.hero],
          h.x + HERO.w / 2,
          h.y,
          0,
          h.facing,
          heroPose(s, 0, 0),
          o,
          parts,
        );
        const hero = box();
        for (const it of parts) {
          const bx = it.mesh.box;
          if (!bx) continue;
          for (const dx of [-1, 1])
            for (const dy of [-1, 1])
              for (const dz of [-1, 1]) {
                const [x, y, z] = [bx[0] + dx * bx[3], bx[1] + dy * bx[4], bx[2] + dz * bx[5]];
                const q = it.model;
                grow(
                  hero,
                  m,
                  q[0] * x + q[4] * y + q[8] * z + q[12],
                  q[1] * x + q[5] * y + q[9] * z + q[13],
                  q[2] * x + q[6] * y + q[10] * z + q[14],
                );
              }
        }
        // The rims around (the audit saw them at the hero's feet), as drawn.
        const near = lethalEdges(s).filter(
          (e) => Math.abs(e.x - h.x) < 4 && Math.abs(e.y - h.y) < 3,
        );
        expect(near.length, 'a rim near the audit spot').toBeGreaterThan(0);
        for (const e of near) {
          const b = rubaliseModel([e]);
          const cones = box();
          for (let i = 0; i < b.pos.length; i += 3)
            grow(cones, m, b.pos[i], b.pos[i + 1], b.pos[i + 2]);
          const tag = `${e.x},${e.y},${e.side}`;
          // Cones and tape: clear of the hero, or wholly behind him (he is drawn over them).
          if (overlap(cones, hero))
            expect(cones.z1, `${tag}: cones in front of the hero`).toBeLessThan(hero.z0);
        }
      });
});

describe('slabCover agrees with the fall', () => {
  for (const [i, level] of LEVELS.entries())
    it(`names cables or the void under a slab, and only there: ${i} ${level.id}`, () => {
      const layout = createSim(level, 'kevin');
      const s = bare(level);
      const wrong = [];
      for (const th of layout.things) {
        if (th.kind !== 'loose') continue;
        const r = Math.round(th.y);
        // Every slab of that column down from this one gives way.
        const kept = [];
        for (let y = r; y >= 0 && tileAt(s, th.x, y) === TILE.LOOSE; y--) {
          kept.push(y);
          s.tiles[th.x + y * s.w] = TILE.EMPTY;
        }
        // A trapdoor further down, under air: it goes too.
        for (let y = r - 1; y >= 0; y--)
          if (tileAt(s, th.x, y) === TILE.LOOSE) {
            kept.push(y);
            s.tiles[th.x + y * s.w] = TILE.EMPTY;
          } else if (solid(s, th.x, y) || tileAt(s, th.x, y) === TILE.HAZARD) break;
        const cause = drop(s, th.x, r);
        for (const y of kept) s.tiles[th.x + y * s.w] = TILE.LOOSE;
        const dies = cause === 'cables' || cause === 'void';
        const cover = slabCover(layout, th);
        if (dies !== Boolean(cover) || (dies && cover !== cause))
          wrong.push(`${th.x},${r} sim ${cause} mark ${cover}`);
      }
      expect(wrong).toEqual([]);
    }, 60_000);
});

describe('no painted sign on a loose slab (tour 15)', () => {
  it('has no slab glow model left', () => {
    const names = Object.keys(buildThings(gl)).filter((k) => /^slab/i.test(k));
    expect(names).toEqual([]);
    expect(Object.keys(EDGE_MODELS)).toEqual(['edgeMarks']);
  });

  for (const [i, level] of LEVELS.entries())
    it(`draws nothing over any slab, still, shaking or falling, seen or hidden: ${i} ${level.id}`, () => {
      const s = createSim(level, 'kevin');
      const marks = new EdgeMarks(gl, s);
      const view = fakeView();
      const slabs = s.things.filter((th) => th.kind === 'loose');
      // The slabs that give onto cables or the void are the ones that used to glow.
      const deadly = slabs.filter((th) => slabCover(s, th));
      const rubalise = new Set([marks.mesh, marks.strong]);
      const extra = [];
      for (const state of ['idle', 'shaking', 'falling'])
        for (const cues of [false, true])
          for (const th of deadly.length ? deadly : slabs) {
            for (const k of slabs) k.state = 'idle';
            th.state = state;
            s.hero.x = th.x;
            /** @type {import('../src/gfx/renderer.js').DrawItem[]} */
            const items = [];
            marks.draw({ ...view, cues }, items, s, 1.3);
            for (const it of items)
              if (!rubalise.has(it.mesh)) extra.push(`${th.x},${th.y} ${state}`);
          }
      expect(extra).toEqual([]);
    });
});

/** A LevelView stand-in with the real models and a real pool. */
function fakeView() {
  const things = buildThings(gl);
  const pool = new DrawPool();
  return {
    things,
    pool,
    cues: false,
  };
}
