import { describe, expect, it } from 'vitest';
import { EdgeMarks, edgeAhead } from '../src/app/draw-edges.js';
import { LEVELS } from '../src/data/levels/index.js';
import { HERO, TILE, createSim, step, tileAt } from '../src/game/sim.js';
import { solid } from '../src/game/world.js';
import { lethalEdges, slabCover } from '../src/game/traps.js';
import { EDGE_MODELS, RUBALISE, buildThings } from '../src/gfx/things.js';
import { DrawPool } from '../src/gfx/characters.js';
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

  it('draws every rubalise of a stage as one item, and glows the chevron of the rim ahead', () => {
    const s = createSim(LEVELS[0], 'kevin');
    const marks = new EdgeMarks(gl, s);
    const view = fakeView();
    const e = marks.edges.find((k) => k.side === 1);
    if (!e) throw new Error('no rim dropping right');
    // Walking right towards it, two tiles short.
    Object.assign(s.hero, { x: e.x - 2 - HERO.w / 2, y: e.y, facing: 1, state: 'ground' });
    expect(edgeAhead(marks.edges, s)).toBe(e);
    /** @type {import('../src/gfx/renderer.js').DrawItem[]} */
    const items = [];
    marks.draw(view, items, s, 0);
    expect(items[0].mesh).toBe(marks.mesh);
    expect(items[0].noShadow).toBe(true);
    expect(items.filter((it) => it.mesh === marks.mesh)).toHaveLength(1);
    // Back turned to it: no glow.
    s.hero.facing = -1;
    expect(edgeAhead(marks.edges, s)).not.toBe(e);
    // « Repères renforcés »: the thicker, hatched tape.
    items.length = 0;
    marks.draw({ ...view, cues: true }, items, s, 0);
    expect(items[0].mesh).toBe(marks.strong);
  });

  it('stands up facing the screen, in front of the play plane, at the IN-38 height', () => {
    const b = EDGE_MODELS.edgeMarks([{ x: 10, y: 3, side: 1 }]);
    let minZ = Infinity,
      maxY = -Infinity,
      minX = Infinity,
      maxX = -Infinity;
    for (let i = 0; i < b.pos.length; i += 3) {
      minX = Math.min(minX, b.pos[i]);
      maxX = Math.max(maxX, b.pos[i]);
      maxY = Math.max(maxY, b.pos[i + 1]);
      minZ = Math.min(minZ, b.pos[i + 2]);
    }
    // On the floor's front edge, never in the hero's plane.
    expect(minZ).toBeGreaterThan(0.8);
    // Low: the chevron's top is the highest point, under the hero's hips.
    expect(maxY).toBeLessThan(3 + RUBALISE.top + 0.06);
    expect(maxY).toBeGreaterThan(3 + RUBALISE.top - 0.01);
    // On the floor, at the rim: only the chevron's arm reaches past it, by a hair.
    expect(maxX).toBeLessThan(10.1);
    expect(minX).toBeGreaterThan(10 - RUBALISE.far - 0.2);
    expect(RUBALISE.tape).toBe(0.35);
  });
});

describe('IN-47 a slab that shows what it covers', () => {
  for (const [i, level] of LEVELS.entries())
    it(`glows over cables or the void, and only there: ${i} ${level.id}`, () => {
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

  it('draws the glow with the slab: a row of still slabs in few items, a shaking one on its own', () => {
    // Slabs at x 4–9 (y 2): over cables at x 4–8, over a floor at x 9.
    const def = room(16, [
      ...[4, 5, 6, 7, 8, 9].map((x) => /** @type {[string, number, number]} */ (['-', x, 2])),
      ...[4, 5, 6, 7, 8].map((x) => /** @type {[string, number, number]} */ (['^', x, 1])),
      ['S', 2, 3],
    ]);
    const s = sim(def);
    const marks = new EdgeMarks(gl, s);
    const view = fakeView();
    /** @type {import('../src/gfx/renderer.js').DrawItem[]} */
    const items = [];
    marks.draw(view, items, s, 0);
    const M = view.things;
    expect(items.map((it) => it.mesh)).toEqual([M.slabCables4, M.slabCables]);
    // The one at x 6 shakes: it is drawn on its own, the others around it.
    const slab = s.things.find((t) => t.kind === 'loose' && t.x === 6);
    if (!slab) throw new Error('no slab');
    slab.state = 'shaking';
    items.length = 0;
    marks.draw(view, items, s, 0);
    expect(items.map((it) => it.mesh)).toEqual([M.slabCables2, M.slabCables, M.slabCables2]);
  });

  it('keeps a hidden trapdoor secret until it shakes', () => {
    const def = room(12, [
      ['L', 5, 2],
      ['^', 5, 1],
      ['S', 2, 3],
    ]);
    const s = sim(def);
    const marks = new EdgeMarks(gl, s);
    const view = fakeView();
    /** @type {import('../src/gfx/renderer.js').DrawItem[]} */
    const items = [];
    marks.draw(view, items, s, 0);
    expect(items).toEqual([]);
    const door = s.things.find((t) => t.kind === 'loose');
    if (!door) throw new Error('no trapdoor');
    door.state = 'shaking';
    marks.draw(view, items, s, 0);
    expect(items.map((it) => it.mesh)).toEqual([view.things.slabCables]);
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
    /** @param {number} x @param {number} y @param {number} z @param {number} size @param {number[]} color */
    glow: (x, y, z, size, color) => {
      const it = pool.take(things.key, undefined, color, true);
      it.model[12] = x;
      it.model[13] = y;
      it.model[14] = z;
      it.model[0] = size;
      return it;
    },
  };
}
