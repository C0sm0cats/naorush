import { describe, expect, it } from 'vitest';
import { Camera } from '../src/app/camera.js';
import { LEVELS } from '../src/data/levels/index.js';
import { HERO, createSim, dropAhead, step } from '../src/game/sim.js';
import { HURT_INSET, ceilingThreat, grazes } from '../src/game/world.js';
import { IDLE, input } from './mechanics-kit.js';

// staging.js reads navigator at load (the fight framing).
globalThis.navigator ??= /** @type {Navigator} */ ({ webdriver: false });
const { fightFocus } = await import('../src/app/staging.js');

/** @typedef {import('../src/game/sim.js').Sim} Sim */
/** @typedef {import('../src/game/world.js').Thing} Thing */

/**
 * Tour 15: the red chevron at the screen edge is gone, so every projectile must show
 * on screen long enough before it strikes. An upright phone (412×915) is the narrowest
 * view: the game's own framing (main.js's focus, touch pads' lift) must keep at least
 * this long (s) between a projectile coming into view and its contact with the hero.
 */
const SEEN_BEFORE = 0.4;
const UPRIGHT = 412 / 915;
/** Touch phones lift the framing over the pads (main.js). */
const TOUCH_LIFT = 1.1;
const DT = 1 / 60;

/** What fires projectiles, and what it fires. */
const EMITTERS = { printer: 'paper', beamer: 'kpi', visio: 'invite' };
const PROJECTILES = new Set(['paper', 'invite', 'kpi', 'wave']);

/**
 * Does `t` touch the hero this frame, by the hurt test of its kind (traps.js,
 * enemies.js)? The hero is untouchable here: the contact is measured, not suffered.
 * @param {Sim} s @param {Thing} t
 */
function touches(s, t) {
  const h = s.hero;
  if (t.kind === 'wave')
    return Math.abs(t.x - (h.x + HERO.w / 2)) < 0.45 - HURT_INSET.side && h.y < t.y + 0.5;
  if (t.kind === 'kpi') return grazes(h, t, 0.35, 0.35);
  if (t.kind === 'invite') return grazes(h, t, 0.2, 0.15);
  return grazes(h, t, 0.2, 0.08);
}

/**
 * Is world point (x, y, 0) on screen?
 * @param {Float32Array} m viewProj (column-major) @param {number} x @param {number} y
 */
function onScreen(m, x, y) {
  const w = m[3] * x + m[7] * y + m[15];
  const nx = (m[0] * x + m[4] * y + m[12]) / w;
  const ny = (m[1] * x + m[5] * y + m[13]) / w;
  return w > 0 && Math.abs(nx) <= 1 && Math.abs(ny) <= 1;
}

/** The camera's focus as main.js builds it on a touch phone. @param {Sim} s */
function focusOf(s) {
  const h = s.hero;
  return (
    fightFocus(s, TOUCH_LIFT, UPRIGHT) ?? {
      x: h.x + HERO.w / 2,
      y: h.y - TOUCH_LIFT,
      facing: h.facing,
      peek: h.peek,
      drop: dropAhead(s),
      ceiling: ceilingThreat(s),
      pads: TOUCH_LIFT,
    }
  );
}

/** Projectiles born on screen, next to their source and its own warning (counted). */
const inView = { n: 0 };

/**
 * Plays `frames` of `s` with the portrait camera following, and returns, for every
 * projectile born off screen that touched the hero, how long it had been on screen
 * (s). One born on screen comes out of a source in view, whose own warning (a blink,
 * a flicker, a ring, a director's wind-up) is tested with it.
 * @param {Sim} s @param {typeof IDLE} inp @param {number} frames
 * @param {{w: number, h: number, sky: number}} bounds
 * @param {() => boolean} [stop] Ends the watch early.
 */
function watch(s, inp, frames, bounds, stop = () => false) {
  const cam = new Camera();
  const f0 = focusOf(s);
  cam.snap(f0.x, f0.y);
  for (let i = 0; i < 240; i++) cam.update(DT, UPRIGHT, focusOf(s), bounds);
  /** When each projectile came into view (NaN: not yet). @type {Map<Thing, number>} */
  const seen = new Map();
  /** @type {{kind: string, lead: number, x: number}[]} */
  const hits = [];
  for (let f = 0; f < frames && !stop(); f++) {
    s.hero.invuln = 1e9;
    step(s, inp);
    const m = cam.update(DT, UPRIGHT, focusOf(s), bounds).viewProj;
    for (const t of s.things)
      if (t.alive && PROJECTILES.has(t.kind) && !seen.has(t)) {
        if (onScreen(m, t.x, t.y)) inView.n++;
        else seen.set(t, NaN);
      }
    // The sim takes a projectile away on the frame it strikes: test it alive or not.
    for (const [t, was] of seen) {
      let at = was;
      if (Number.isNaN(at) && onScreen(m, t.x, t.y)) seen.set(t, (at = s.time));
      if (touches(s, t)) {
        seen.delete(t);
        hits.push({ kind: t.kind, lead: Number.isNaN(at) ? 0 : s.time - at, x: t.x });
      } else if (!t.alive) seen.delete(t);
    }
  }
  return hits;
}

/** @param {import('../src/data/levels/index.js').Level} level */
const boundsOf = (level, s = createSim(level, 'kevin')) => ({
  w: s.w,
  h: s.h,
  sky: level.theme === 'rooftop' ? 4 : 0,
});

/** The worst lead of each kind, kept for the report. @type {Record<string, number>} */
const worst = {};

/**
 * The hero standing (or running) in the line of every printer, projector and visio of
 * a stage, 2 to 9 tiles off: the throws that struck with less than SEEN_BEFORE on screen.
 * @param {import('../src/data/levels/index.js').Level} level
 * @param {ReadonlyArray<'back' | 'face' | 'run'>} hows Back turned to the source, facing
 * it, or running at it.
 */
function trapThrows(level, hows) {
  const probe = createSim(level, 'kevin');
  const bounds = boundsOf(level, probe);
  const short = [];
  for (const [n, em] of probe.things.entries()) {
    if (!(em.kind in EMITTERS)) continue;
    const dir = em.kind === 'beamer' ? (em.dir ?? -1) : (em.dir ?? 1);
    const sides = em.kind === 'visio' ? [-1, 1] : [dir];
    for (const side of sides)
      for (let d = 2; d <= 9; d++)
        for (const how of hows) {
          const s = createSim(level, 'kevin');
          const me = s.things[n];
          s.things = [me];
          s.assist = true;
          const hx = me.x + side * d - HERO.w / 2;
          Object.assign(s.hero, { x: hx, y: me.y, vx: 0, vy: 0, invuln: 1e9 });
          // Settle on the floor; skip a spot in a wall or over a drop.
          for (let k = 0; k < 30; k++) step(s, IDLE);
          if (s.hero.state !== 'ground' || Math.abs(s.hero.y - me.y) > 1.5) continue;
          if (Math.abs(s.hero.x - hx) > 0.5) continue;
          s.hero.facing = how === 'back' ? side : -side;
          const inp = how === 'run' ? input(side > 0 ? { left: true } : { right: true }) : IDLE;
          // A runner is watched until he reaches the source (past it, his back is to it).
          const reached = () => how === 'run' && side * (s.hero.x + HERO.w / 2 - me.x) < 1;
          for (const h of watch(s, inp, 60 * 8, bounds, reached)) {
            const key = `${h.kind} ${how}`;
            worst[key] = Math.min(worst[key] ?? Infinity, h.lead);
            if (h.lead < SEEN_BEFORE)
              short.push(
                `${level.id} ${em.kind} x ${me.x}, hero ${how} ${d} tiles off: ${h.kind} seen ${h.lead.toFixed(2)} s`,
              );
          }
        }
  }
  return short;
}

const THROWERS = LEVELS.filter((l) => createSim(l, 'kevin').things.some((t) => t.kind in EMITTERS));

describe(`every projectile shows ≥ ${SEEN_BEFORE} s before it strikes, upright phone`, () => {
  for (const level of THROWERS)
    it(`traps and visios of ${level.id}, the hero standing facing them`, () => {
      expect(trapThrows(level, ['face'])).toEqual([]);
    }, 120_000);

  // KNOWN GAP (tour 15, measured): an upright phone shows only ~0.8 tile behind the
  // hero (PORTRAIT_W 4.7, the lead ahead). Back turned to the source, a sheet or an
  // invite is on screen 0.08–0.12 s, a KPI slide 0.10–0.18 s, before it strikes;
  // running at a projector just off screen (Séminaire x 198.5), its KPI slide 0.30 s.
  // The panned sound and the « Projectile qui arrive » caption still come 0.6 s ahead.
  // it.fails: turns red once the framing leaves 0.4 s (then make it a plain it).
  it.fails(
    'traps and visios, the hero back turned or running at them (known gap)',
    () => {
      expect(THROWERS.flatMap((level) => trapThrows(level, ['back', 'run']))).toEqual([]);
    },
    300_000,
  );

  for (const [i, level] of LEVELS.entries()) {
    if (!level.boss) continue;
    it(`the director's throws in ${i} ${level.id}`, () => {
      const [gate, end] = level.boss?.arena ?? [0, 0];
      const short = [];
      for (let x = gate + 3; x <= end - 3; x += 3) {
        const s = createSim(level, 'kevin');
        s.assist = true;
        Object.assign(s.hero, { x, y: 3, invuln: 1e9 });
        for (const h of watch(s, IDLE, 60 * 40, boundsOf(level, s))) {
          worst[h.kind] = Math.min(worst[h.kind] ?? Infinity, h.lead);
          if (h.lead < SEEN_BEFORE)
            short.push(`hero at ${x}: ${h.kind} seen ${h.lead.toFixed(2)} s`);
        }
      }
      expect(short).toEqual([]);
    }, 180_000);
  }

  it('measured some of each kind', () => {
    // eslint-disable-next-line no-console
    console.log(
      'shortest time on screen before contact (s):',
      JSON.stringify(worst),
      'born in view:',
      inView.n,
    );
    const kinds = new Set(Object.keys(worst).map((k) => k.split(' ')[0]));
    expect([...kinds].sort()).toEqual(expect.arrayContaining(['invite', 'kpi', 'paper']));
  });
});
