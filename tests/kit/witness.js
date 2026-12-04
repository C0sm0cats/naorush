import { Camera } from '../../src/app/camera.js';
import { devLink, roomOf } from '../../src/app/devlinks.js';
import { fightFocus } from '../../src/app/staging.js';
import * as sim from '../../src/game/sim.js';
import { ceilingThreat } from '../../src/game/world.js';

const { HERO, TILE, tileAt } = sim;
/**
 * The bottom of a drop ahead, for the camera's look before a jump (GP-6), when the
 * simulation has it (read by name: the witness runs before and after it exists).
 * @type {((s: Sim) => number | null) | undefined}
 */
const dropAhead = /** @type {any} */ (sim).dropAhead;

/**
 * Witness of every death (ST-4, IN-16): was its cause on screen, and warned, in time?
 *
 * It rides along a run (the bot's `onStep`, or any loop that steps a simulation) and
 * follows the hero with the game's real camera on a PC (16/9) and on an upright phone
 * (9/19.5, the touch pads' lift), the way `src/main.js` does. At each death it finds the
 * cause (the thing that dealt the blow, the cable tile, the bottom of the drop) and asks
 * two things, `LEAD` seconds (0.4 s) before the death:
 * - **seen**: the cause was in the frame then (a thing: in frame without a break since;
 *   a thing born since, a paper sheet or an invite: the spot it came from);
 * - **warned**: its telegraph (rattle, wobble, crack, drip, blink, ring, a director's
 *   tell, a rack's shadow, a zone's glow) had started by then. `null` for causes that
 *   need none (cables, the void, a fall, a walker).
 * A death is witnessed when it was seen on both screens and warned (or needs no warning).
 *
 * Everything kept per step is preallocated: the camera matrices of the last LEAD seconds
 * in a ring, the recent warnings in a ring; one small record per thing, made once.
 *
 * @typedef {import('../../src/game/sim.js').Sim} Sim
 * @typedef {import('../../src/game/sim.js').Thing} Thing
 * @typedef {import('../../src/data/levels/index.js').Level} Level
 *
 * @typedef {Object} Witnessed
 * @property {number} t Simulation time of the death (s).
 * @property {number} room
 * @property {number} x Hero position at the death.
 * @property {number} y
 * @property {string} cause The death's cause (`cables`, `void`, `drawer`…).
 * @property {{x: number, y: number}} at Where the cause stood (what was checked).
 * @property {Record<DeviceId, boolean>} seen In frame LEAD s before, per screen.
 * @property {Record<DeviceId, [number, number]>} ndc Where the cause was on each screen
 *   then (−1..1 is the screen; a thing seen without a break reads as its spot now).
 * @property {boolean | null} warned Its telegraph started LEAD s before (null: none needed).
 * @property {number | null} lead Seconds between the warning and the death (null: none found).
 * @property {boolean} ok Seen on both screens, and warned when it needs to be.
 * @property {string} link Direct link to the room (`?stage=&room=&hero=&freeze=1`).
 *
 * @typedef {'pc' | 'portrait'} DeviceId
 */

/** Seconds before the death the cause must have been in view and warned. */
export const LEAD = 0.4;
/** Frames in LEAD. */
const LAG = Math.round(LEAD * 60);
/** Matrices kept per screen (one more than LAG). */
const RING = LAG + 8;
/** Things farther than this (tiles) from the hero are not followed (never on screen). */
const NEAR = 12;
/** Warnings kept, and how long back one may be looked for (s). */
const WARNS = 128;
const WARN_BACK = 6;
/** How close (tiles) a warning must be to the cause's spot to count as its own. */
const WARN_NEAR = 2.2;
/** In frame: inside the screen, |ndc| ≤ EDGE. */
const EDGE = 1;

/** Events that announce a danger (see traps.js, enemies.js, boss.js). */
const WARN_EVENTS = new Set(['telegraph', 'crack', 'cableWarn', 'zoneWarn']);
/** Causes named after another kind of thing. */
const KIND_OF = /** @type {Record<string, string>} */ ({
  cable: 'zone',
  spot: 'zone',
  water: 'sprinkler',
  trapdoor: 'loose',
});
/** Things whose own appearance is the warning (a rack's shadow, a zone's glow). */
const BORN_WARNED = new Set(['rack', 'zone']);
/** Things that announce themselves with a warning event first (their own or their source's). */
const TELLS = new Set([
  'panel',
  'chair',
  'drawer',
  'sprinkler',
  'intern',
  'paper',
  'invite',
  'kpi',
  'loose',
]);
/**
 * An intern's states with a tell (they stop and start, a `telegraph`, then rush): in any
 * other, an intern is a walker like a colleague or a vacuum, its body in plain view its
 * only warning, owed nothing more (ST-8).
 */
const RUSHING = new Set(['notice', 'rush']);
/**
 * Thrown things and the event of their throw, at the spot they leave from (traps.js,
 * enemies.js, boss.js). A thrown thing is followed from its throw, however far from the
 * hero: the spot it came from is where its source warned.
 */
const BIRTHS = /** @type {Record<string, string>} */ ({
  kpi: 'bossThrow',
  paper: 'paperShot',
  invite: 'invite',
});
/** Causes that are a spot of the map, not a thing. */
const TILE_CAUSES = new Set(['cables', 'void', 'fall']);

/** The two screens of the J2 criterion. */
export const SCREENS = /** @type {Record<DeviceId, {aspect: number, lift: number}>} */ ({
  pc: { aspect: 16 / 9, lift: 0 },
  portrait: { aspect: 9 / 19.5, lift: 1.1 },
});
const IDS = /** @type {DeviceId[]} */ (Object.keys(SCREENS));

/**
 * Projects a point of the front plane (z = 0) with a view-projection matrix.
 * @param {Float32Array} m @param {number} off Offset of the matrix in `m`.
 * @param {number} x @param {number} y @param {[number, number]} out
 */
function project(m, off, x, y, out) {
  const w = m[off + 3] * x + m[off + 7] * y + m[off + 15];
  out[0] = (m[off] * x + m[off + 4] * y + m[off + 12]) / w;
  out[1] = (m[off + 1] * x + m[off + 5] * y + m[off + 13]) / w;
  if (!(w > 0)) out[0] = out[1] = Infinity;
  return out;
}
/**
 * Where a thing shows its danger: a panel's or a slab's middle, a sprinkler's spray just
 * above the floor, a zone's middle, else a little above its base.
 * @param {Thing} t @returns {[number, number]}
 */
function spotOf(t) {
  if (t.kind === 'panel' || t.kind === 'loose') return [t.x + 0.5, t.y + 0.5];
  if (t.kind === 'sprinkler') return [t.x, (t.y0 ?? t.y) + 1];
  if (t.kind === 'zone') return [t.x + (t.w ?? 1) / 2, t.y + 0.5];
  return [t.x, t.y + 0.5];
}
/** @param {[number, number]} p */
const inFrame = (p) => Math.abs(p[0]) <= EDGE && Math.abs(p[1]) <= EDGE;

/**
 * What the game's camera follows on a screen (as `src/main.js` builds it): the boss
 * fight's framing, else the hero, lifted over the touch pads on a phone.
 * @param {Sim} s @param {number} lift @param {number} aspect
 */
export function followFocus(s, lift, aspect) {
  const h = s.hero;
  return (
    fightFocus(s, lift, aspect) ?? {
      x: h.x + HERO.w / 2,
      y: h.y - lift,
      facing: h.facing,
      peek: h.peek,
      drop: dropAhead?.(s) ?? null,
      ceiling: ceilingThreat(s),
      pads: lift,
    }
  );
}

/**
 * A witness for one run of a stage.
 * @param {Level} level @param {{stage: number}} o The stage's index, for the links.
 */
export function witness(level, o) {
  const sky = level.theme === 'rooftop' ? 4 : 0;
  const cams = IDS.map((id) => ({ id, ...SCREENS[id], cam: new Camera() }));
  /** Last RING matrices of each screen, frame `f` at slot `f % RING`. */
  const mats = IDS.map(() => new Float32Array(RING * 16));
  /** Warnings: time, x, y, in a ring. */
  const warns = new Float64Array(WARNS * 3);
  let nWarn = 0;
  let f = -1;
  /** @type {WeakMap<Thing, {born: number, bx: number, by: number, since: Float64Array, step: number}>} */
  const recs = new WeakMap();
  /** Things followed at the previous step (the culprit may be gone by the death's step). */
  let near = /** @type {Thing[]} */ ([]);
  let nearNext = /** @type {Thing[]} */ ([]);
  /** @type {Witnessed[]} */
  const deaths = [];
  /** @type {[number, number]} */
  const p = [0, 0];

  /** The record of a thing, made the first time it is followed. @param {Thing} t @param {number} time */
  const recOf = (t, time) => {
    let r = recs.get(t);
    if (!r) {
      r = { born: time, bx: t.x, by: t.y, since: new Float64Array(IDS.length).fill(NaN), step: -2 };
      recs.set(t, r);
    }
    return r;
  };

  /** Offset of frame `at` in a screen's ring (the oldest kept when the run is younger). */
  const matAt = (/** @type {number} */ at) => (Math.max(at, f - RING + 1, 0) % RING) * 16;

  /**
   * The thing that dealt the blow: the nearest of its kind (a zone by its span).
   * @param {Sim} s @param {string} kind
   */
  const culprit = (s, kind) => {
    const hx = s.hero.x + HERO.w / 2;
    const hy = s.hero.y + HERO.h / 2;
    /** @type {Thing | null} */
    let best = null;
    let dist = 5;
    for (const list of [s.things, near])
      for (const t of list) {
        if (t.kind !== kind) continue;
        const dx =
          kind === 'zone'
            ? Math.max(0, t.x - hx, hx - (t.x + (t.w ?? 1)))
            : t.x + (kind === 'panel' || kind === 'loose' ? 0.5 : 0) - hx;
        const d = Math.hypot(dx, t.y - hy);
        if (d < dist) [dist, best] = [d, t];
      }
    return best;
  };

  /** Latest warning near (x, y) between `from` and `to`; -Infinity if none. */
  const warnedAt = (
    /** @type {number} */ x,
    /** @type {number} */ y,
    /** @type {number} */ span,
    /** @type {number} */ to,
  ) => {
    let best = -Infinity;
    for (let k = 0; k < Math.min(nWarn, WARNS); k++) {
      const t = warns[k * 3];
      if (t > to || t < to - WARN_BACK || t <= best) continue;
      if (Math.abs(warns[k * 3 + 1] - x) < span && Math.abs(warns[k * 3 + 2] - y) < 4) best = t;
    }
    return best;
  };

  /** @param {Sim} s @param {string} cause */
  const judge = (s, cause) => {
    const h = s.hero;
    const now = s.time;
    const lagged = f - LAG;
    /** @type {Record<string, boolean>} */
    const seen = {};
    /** @type {Record<string, [number, number]>} */
    const ndc = {};
    let at = { x: h.x + HERO.w / 2, y: h.y + 0.5 };
    /** @type {boolean | null} */
    let warned = null;
    /** @type {number | null} */
    let lead = null;
    if (TILE_CAUSES.has(cause)) {
      if (cause === 'cables') {
        // The cable tile that touched the hero (the nearest one around the feet).
        let d = Infinity;
        for (let c = Math.floor(h.x) - 1; c <= Math.floor(h.x + HERO.w) + 1; c++)
          for (let r = Math.floor(h.y) - 1; r <= Math.floor(h.y + HERO.h); r++)
            if (tileAt(s, c, r) === TILE.HAZARD) {
              const e = Math.hypot(c + 0.5 - at.x, r + 0.5 - h.y);
              if (e < d) [d, at] = [e, { x: c + 0.5, y: r + 0.7 }];
            }
      } else if (cause === 'void') {
        // The bottom of the drop the hero went down (nothing there: the foot of the map).
        at = { x: h.x + HERO.w / 2, y: 0 };
      } else at = { x: h.x + HERO.w / 2, y: h.y };
      for (let d = 0; d < IDS.length; d++) {
        ndc[IDS[d]] = [...project(mats[d], matAt(lagged), at.x, at.y, p)];
        seen[IDS[d]] = inFrame(p);
      }
    } else {
      const kind = KIND_OF[cause] ?? cause;
      const t = culprit(s, kind);
      if (t) {
        const r = recOf(t, now);
        const young = r.born > now - LEAD - 1e-6;
        const [ax, ay] = spotOf(t);
        at = young ? { x: r.bx, y: r.by + 0.5 } : { x: ax, y: ay };
        for (let d = 0; d < IDS.length; d++) {
          if (young) {
            // Born since: the spot it came from had to be on screen.
            ndc[IDS[d]] = [...project(mats[d], matAt(lagged), at.x, at.y, p)];
            seen[IDS[d]] = inFrame(p);
          } else {
            ndc[IDS[d]] = [...project(mats[d], matAt(lagged), at.x, at.y, p)];
            seen[IDS[d]] = r.step >= f - 1 && r.since[d] <= now - LEAD + 1e-6;
          }
        }
        if (BORN_WARNED.has(kind)) {
          lead = now - r.born;
          warned = lead >= LEAD - 1e-6 || r.born <= 0;
        } else if (TELLS.has(kind) && (kind !== 'intern' || RUSHING.has(t.state))) {
          const span = kind === 'zone' ? (t.w ?? 1) / 2 + WARN_NEAR : WARN_NEAR;
          const w = warnedAt(r.bx, r.by + 0.5, span, now);
          const w2 = w > -Infinity ? w : warnedAt(ax, ay, span, now);
          lead = w2 > -Infinity ? now - w2 : null;
          warned = lead !== null && lead >= LEAD - 1e-6;
        }
      } else {
        // Thrown and spent within this very step (a projector, a printer or a director at
        // point-blank range, ST-8): never listed between two steps, but its throw is among
        // this step's events, where it was born. Judged as a thing just born there.
        const birth = Object.hasOwn(BIRTHS, kind) ? BIRTHS[kind] : null;
        let e = null;
        let dist = 5;
        for (const ev of s.events) {
          if (ev.type !== birth) continue;
          const d = Math.hypot(ev.x - at.x, ev.y - at.y);
          if (d < dist) [dist, e] = [d, ev];
        }
        if (e) {
          at = { x: e.x, y: e.y };
          for (let d = 0; d < IDS.length; d++) {
            ndc[IDS[d]] = [...project(mats[d], matAt(lagged), at.x, at.y, p)];
            seen[IDS[d]] = inFrame(p);
          }
          const w = warnedAt(e.x, e.y, WARN_NEAR, now);
          lead = w > -Infinity ? now - w : null;
          warned = lead !== null && lead >= LEAD - 1e-6;
        } else
          for (const id of IDS) {
            // No thing found (gone without a trace): judged by the hero's own spot.
            ndc[id] = [NaN, NaN];
            seen[id] = false;
          }
      }
    }
    const row = /** @type {Witnessed} */ ({
      t: Math.round(now * 100) / 100,
      room: roomOf(h.x),
      x: Math.round(h.x * 10) / 10,
      y: Math.round(h.y * 10) / 10,
      cause,
      at: { x: Math.round(at.x * 10) / 10, y: Math.round(at.y * 10) / 10 },
      seen,
      ndc: Object.fromEntries(
        Object.entries(ndc).map(([k, v]) => [k, v.map((n) => Math.round(n * 100) / 100)]),
      ),
      warned,
      lead: lead === null ? null : Math.round(lead * 100) / 100,
      ok: IDS.every((id) => seen[id]) && warned !== false,
      link: devLink({ stage: o.stage, room: roomOf(h.x), hero: s.heroId, freeze: true }),
    });
    deaths.push(row);
  };

  return {
    deaths,
    /** Follows one step of the run: call it after every `step(s, …)`. @param {Sim} s */
    onStep(s) {
      f++;
      const h = s.hero;
      if (f === 0) for (const c of cams) c.cam.snap(h.x, h.y + 3);
      for (let d = 0; d < cams.length; d++) {
        const c = cams[d];
        const focus = followFocus(s, c.lift, c.aspect);
        const out = c.cam.update(1 / 60, c.aspect, focus, { w: s.w, h: s.h, sky });
        mats[d].set(out.viewProj, (f % RING) * 16);
      }
      for (const e of s.events)
        if (WARN_EVENTS.has(e.type)) {
          const k = (nWarn++ % WARNS) * 3;
          warns[k] = s.time;
          warns[k + 1] = e.x;
          warns[k + 2] = e.y;
        }
      // Things near the hero: how long each has been in frame without a break.
      nearNext.length = 0;
      for (const t of s.things) {
        if (Math.abs(t.x - h.x) > NEAR || Math.abs(t.y - h.y) > NEAR) {
          // A thrown thing keeps the spot of its throw, its source's (ST-8: a sheet first
          // met mid-flight was judged where it met the hero's surroundings, no tell there).
          if (Object.hasOwn(BIRTHS, t.kind)) recOf(t, s.time);
          continue;
        }
        const r = recOf(t, s.time);
        const [ax, ay] = spotOf(t);
        for (let d = 0; d < IDS.length; d++) {
          const inside = t.alive !== false && inFrame(project(mats[d], (f % RING) * 16, ax, ay, p));
          if (!inside) r.since[d] = NaN;
          else if (r.step < f - 1 || Number.isNaN(r.since[d])) r.since[d] = s.time;
        }
        r.step = f;
        nearNext.push(t);
      }
      for (const e of s.events) if (e.type === 'death') judge(s, e.cause ?? 'hit');
      [near, nearNext] = [nearNext, near];
    },
  };
}

/**
 * Deaths not witnessed, grouped as the command line prints them.
 * @param {Witnessed[]} rows
 */
export function unwitnessed(rows) {
  return rows.filter((r) => !r.ok);
}
