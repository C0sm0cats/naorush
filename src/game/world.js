/**
 * Shared simulation vocabulary: units, tiles, hero tuning, types and the small
 * helpers every module needs (collision, events, damage).
 *
 * World units are tiles; y points up. One step = 1/60 s.
 */

export const DT = 1 / 60;
export const GRAVITY = 40;

export const TILE = Object.freeze({
  EMPTY: 0,
  SOLID: 1,
  LOOSE: 2,
  HAZARD: 3,
  DOOR: 4,
  GATE: 5,
  /** Archive boxes: solid, and Kévin's heavy CRs knock them out. */
  CRATE: 6,
});

export const HERO = Object.freeze({
  w: 0.62,
  h: 1.62,
});

/** @typedef {'kevin'|'charline'} HeroId */

/**
 * Per-hero tuning. Kévin is steady, grabs higher and his CRs break archive boxes;
 * Charline is faster, double jumps and throws further.
 */
export const HERO_STATS = {
  kevin: {
    run: 6.2,
    accel: 42,
    jump: 11.6,
    airJumps: 0,
    /** How far above the feet the hands reach when grabbing. */
    reach: 2.4,
    /** Seconds to pull up onto a ledge. */
    climb: 0.28,
    hearts: 4,
    ammo: 6,
    shot: 13,
    /** CRs break archive boxes. */
    heavy: true,
  },
  charline: {
    run: 7.0,
    accel: 52,
    jump: 11.0,
    airJumps: 1,
    reach: 2.1,
    climb: 0.24,
    hearts: 3,
    ammo: 5,
    shot: 15,
    heavy: false,
  },
};

/**
 * @typedef {Object} Hero
 * @property {number} x Left edge.
 * @property {number} y Feet.
 * @property {number} vx
 * @property {number} vy
 * @property {number} facing
 * @property {'ground'|'air'|'hang'|'climb'|'dead'} state
 * @property {number} stateTime
 * @property {number} coyote
 * @property {number} buffer
 * @property {number} airJumps
 * @property {number} fallFrom
 * @property {number} hearts
 * @property {number} invuln
 * @property {{x: number, y: number}} ledge Hang point (ledge corner).
 * @property {number} run Distance run (for the walk cycle).
 * @property {number} [lookT] How long up (positive) or down (negative) has been held standing still (s).
 * @property {number} [peek] 1 / -1 once held long enough: the camera looks up / down; 0 otherwise.
 * @property {boolean} [wet] Feet on wet floor (IN1, see traps.js WET).
 * @property {boolean} [slip] Sliding on wet floor while braking or turning.
 * @property {boolean} [spring] Launched by a robot vacuum: the rise is not cut by letting go of jump.
 *
 * @typedef {'ticket'|'checkpoint'|'reader'|'key'|'exit'|'panel'|'bottle'|'colleague'|'loose'
 *   |'ammo'|'cup'|'cr'|'lift'|'boss'|'kpi'|'wave'|'chair'|'drawer'|'sprinkler'|'printer'
 *   |'paper'|'crate'|'secret'|'switch'|'beamer'|'concert'|'intern'|'vacuum'|'visio'|'invite'|'rack'|'zone'
 *   |'puddle'} ThingKind
 *
 * @typedef {Object} Thing
 * @property {ThingKind} kind
 * @property {number} x
 * @property {number} y
 * @property {number} vx
 * @property {number} vy
 * @property {string} state
 * @property {number} t
 * @property {boolean} alive
 * @property {number} [home] Patrol centre.
 * @property {number} [y0] Lift bottom.
 * @property {number} [y1] Lift top.
 * @property {number} [w] Width in tiles (lifts, zones, puddles).
 * @property {number} [hp] Boss arguments left.
 * @property {number} [dy] Lift motion this step.
 * @property {number} [dir] Facing of fixed traps (+1 right, -1 left).
 * @property {number} [phase] Boss phase (1 to 3), trap phase offset.
 * @property {number} [step] Boss attack index.
 * @property {boolean} [hidden] Looks like ordinary floor until it gives way.
 * @property {string} [variant] Visual variant ('binders' for falling panels…).
 *
 * @typedef {Object} Input
 * @property {boolean} left
 * @property {boolean} right
 * @property {boolean} up
 * @property {boolean} down
 * @property {boolean} jump
 * @property {boolean} [fire] Throw a meeting report (CR).
 *
 * @typedef {{type: string, x: number, y: number, cause?: string, fall?: number}} SimEvent
 *   `cause` tells apart events that share a type (a boss on guard vs. a crate).
 *   `fall` is the drop in tiles from the top of the arc on `land` / `step` (squash, dust).
 *
 * @typedef {'techServicesDirector'|'regionalDirector'} BossId
 *
 * @typedef {Object} LevelDef
 * @property {string[]} map
 * @property {boolean} [open] No ceiling: the level is open to the sky (rooftops).
 * @property {Array<{x: number, y: number, top: number, w?: number, period?: number}>} [lifts]
 * @property {{id: BossId, hp: number, arena: [number, number]}} [boss]
 */

/**
 * The parts of the simulation state the helpers rely on (see createSim for the rest).
 * @typedef {Object} World
 * @property {number} w
 * @property {number} h
 * @property {boolean} open
 * @property {Uint8Array} tiles
 * @property {boolean} doorOpen
 * @property {boolean} bossActive
 * @property {boolean} bossDone
 * @property {SimEvent[]} events
 */

/** @param {World} s @param {number} c @param {number} r */
export function tileAt(s, c, r) {
  if (c < 0 || c >= s.w) return TILE.SOLID;
  // Open stages (rooftops) have no ceiling and a gap in the floor is a drop into
  // the void; elsewhere the building's structure closes the map all round.
  if (r < 0 || r >= s.h) return s.open ? TILE.EMPTY : TILE.SOLID;
  return s.tiles[c + r * s.w];
}

/** @param {World} s @param {number} c @param {number} r */
export function solid(s, c, r) {
  const t = tileAt(s, c, r);
  return (
    t === TILE.SOLID ||
    t === TILE.LOOSE ||
    t === TILE.CRATE ||
    (t === TILE.DOOR && !s.doorOpen) ||
    (t === TILE.GATE && s.bossActive && !s.bossDone)
  );
}

/**
 * Does the box overlap a solid tile?
 * @param {World} s @param {number} x @param {number} y @param {number} w @param {number} h
 */
export function blocked(s, x, y, w, h) {
  for (let c = Math.floor(x); c <= Math.floor(x + w - 1e-6); c++)
    for (let r = Math.floor(y); r <= Math.floor(y + h - 1e-6); r++) if (solid(s, c, r)) return true;
  return false;
}

/** @param {World} s @param {string} type @param {number} x @param {number} y @param {string} [cause] */
export const emit = (s, type, x, y, cause) =>
  s.events.push(cause ? { type, x, y, cause } : { type, x, y });

/**
 * A new moving thing.
 * @param {ThingKind} kind @param {number} x @param {number} y @param {Partial<Thing>} [extra]
 * @returns {Thing}
 */
export const make = (kind, x, y, extra = {}) => ({
  kind,
  x,
  y,
  vx: 0,
  vy: 0,
  state: 'idle',
  t: 0,
  alive: true,
  ...extra,
});

/** Causes that send you straight back to the last badge. */
export const LETHAL = new Set(['cables', 'void', 'trapdoor']);

/**
 * @param {World & {deaths: number, gameOver: boolean, assist?: boolean}} s
 * @param {Hero} hero
 * @param {string} cause
 * @param {number} [from] Where the blow comes from: the hero is thrown away from it
 *   (without it, backwards from where the hero faces).
 */
export function hurt(s, hero, cause, from) {
  if (hero.state === 'dead') return;
  if (hero.invuln > 0 && !LETHAL.has(cause)) return;
  // Relaxed mode: knocks still happen and cables or the void still send you back
  // to the last badge, but hearts are never lost (so never a game over).
  if (!s.assist) hero.hearts--;
  emit(
    s,
    cause === 'fall' ? 'hardland' : LETHAL.has(cause) ? 'zap' : 'hurt',
    hero.x + HERO.w / 2,
    hero.y + 0.8,
  );
  if (hero.hearts <= 0 || LETHAL.has(cause)) {
    hero.state = 'dead';
    hero.stateTime = 0;
    hero.vx = 0;
    hero.vy = 0;
    s.deaths++;
    s.gameOver = hero.hearts <= 0;
    emit(s, 'death', hero.x + HERO.w / 2, hero.y + 0.8, cause);
    return;
  }
  hero.invuln = 1.4;
  if (cause !== 'fall') {
    hero.vy = 7;
    const away = from === undefined ? 0 : Math.sign(hero.x + HERO.w / 2 - from);
    hero.vx = (away || -hero.facing) * 4;
    hero.state = 'air';
  }
}

/**
 * Does a thing (centre x, base y, half extents rx / ry around y) touch the hero?
 * @param {Hero} hero @param {Thing} t @param {number} rx @param {number} ry
 */
export function touches(hero, t, rx, ry) {
  const hx = hero.x + HERO.w / 2;
  return Math.abs(t.x - hx) < rx + HERO.w / 2 && t.y + ry > hero.y && t.y - ry < hero.y + HERO.h;
}

/**
 * Forgiving contact (IN-15): the box that takes damage is smaller than the box that
 * collides, the same for both heroes. A toe over live cables or the edge of a trap
 * grazing a shoulder does no harm; a foot inside does.
 * side: off each side; top: off the head; feet: how far a foot must sink into a tile
 * (or under a thing's top) before it hurts.
 */
export const HURT_INSET = Object.freeze({ side: 0.12, top: 0.15, feet: 0.12 });

/**
 * Does a dangerous thing (centre x, base y, half extents rx / ry around y, as in
 * {@link touches}) reach the hero's hurt box ({@link HURT_INSET})? For damage from
 * traps and enemies; pickups, CR hits and bounces keep {@link touches}.
 * @param {Hero} hero @param {Thing | {x: number, y: number}} t @param {number} rx @param {number} ry
 */
export function grazes(hero, t, rx, ry) {
  const hx = hero.x + HERO.w / 2;
  return (
    Math.abs(t.x - hx) < rx + HERO.w / 2 - HURT_INSET.side &&
    t.y + ry > hero.y + HURT_INSET.feet &&
    t.y - ry < hero.y + HERO.h - HURT_INSET.top
  );
}

/**
 * Is the hero in live cables (IN-15)? Their hurt box ({@link HURT_INSET}) must reach
 * into a cable tile: a foot HURT_INSET.feet deep, or the trimmed body against one; or
 * their weight (the middle of the feet) rests on cables flush with the floor. A toe
 * over the edge of a cable pit, or a shoulder brushing a tile, does no harm.
 * @param {World} s @param {{x: number, y: number}} hero
 */
export function inCables(s, hero) {
  const c1 = Math.floor(hero.x + HERO.w - HURT_INSET.side);
  const r1 = Math.floor(hero.y + HERO.h - HURT_INSET.top);
  for (let c = Math.floor(hero.x + HURT_INSET.side); c <= c1; c++)
    for (let r = Math.floor(hero.y + HURT_INSET.feet); r <= r1; r++)
      if (tileAt(s, c, r) === TILE.HAZARD) return true;
  return tileAt(s, Math.floor(hero.x + HERO.w / 2), Math.floor(hero.y - 0.05)) === TILE.HAZARD;
}

/**
 * Columns past the middle of the hero, in the facing direction, scanned for a drop
 * (GP-6): DROP_REACH, plus DROP_RUN seconds of a runner's speed (a running jump
 * carries further).
 */
const DROP_REACH = 3;
const DROP_RUN = 0.35;
/** A drop deeper than this (tiles) is shown before the jump even when it is safe (the roof). */
const DROP_DEEP = 4;
/** How far below the feet the view reaches over the void (no zoom needed on a PC). */
const DROP_VOID = 5;

/**
 * Where the camera should look before a jump (GP-6): within DROP_REACH tiles of a rim
 * (more for a runner), facing it, or right over the drop (riding a lift, hanging from a
 * ledge, in the air over the pit), the height of what waits at the bottom: the top of
 * live cables, the floor of a drop deeper than DROP_DEEP, or DROP_VOID tiles down (at
 * most to the bottom of the map) over the void. Null when nothing there needs showing
 * (a step down, a floor, a short hop).
 * @param {World & {hero: Hero, onLift?: unknown}} s
 * @returns {number | null} World height (tiles) to bring into the bottom of the view.
 */
export function dropAhead(s) {
  const hero = s.hero;
  if (hero.state === 'dead') return null;
  const mid = hero.x + HERO.w / 2;
  const top = Math.floor(hero.y - 0.01);
  let best = null;
  const reach = DROP_REACH + Math.abs(hero.vx) * DROP_RUN;
  for (let i = 0; i <= reach; i++) {
    const c = Math.floor(mid + hero.facing * i);
    if (c < 0 || c >= s.w) break;
    // A wall ahead at head height ends the scan: what lies past it is another room.
    if (i > 0 && solid(s, c, top + 1)) break;
    if (solid(s, c, top)) continue;
    let r = top;
    while (r >= 0 && !solid(s, c, r) && tileAt(s, c, r) !== TILE.HAZARD) r--;
    // The void has no bottom: DROP_VOID tiles down is enough to tell it from a step.
    const bottom =
      r < 0
        ? s.open
          ? Math.max(-1, hero.y - DROP_VOID)
          : null
        : tileAt(s, c, r) === TILE.HAZARD
          ? r + 0.5
          : hero.y - (r + 1) > DROP_DEEP
            ? r + 1
            : null;
    if (bottom !== null && (best === null || bottom < best)) best = bottom;
  }
  return best;
}

/** A ceiling panel this close (tiles, across) to the hero's centre is framed (JN-8). */
const CEILING_NEAR = 2;

/** The panel {@link ceilingThreat} hands out: one object, rewritten every call (RV-14). */
const THREAT = { x: 0, y: 0 };

/**
 * Where the camera should look up (JN-8): the middle of the highest ceiling panel or
 * shelf of binders, armed, shaking or falling, within CEILING_NEAR tiles across of the
 * hero and above their head with nothing solid in between (the one that can fall on
 * them). Null when none. Allocates nothing: the answer is the same shared object every
 * call, valid until the next one.
 * @param {World & {hero: Hero, things: {kind: string, state?: string, x: number, y: number}[]}} s
 * @returns {{x: number, y: number} | null} The panel's middle (world tiles), to bring into view.
 */
export function ceilingThreat(s) {
  const hero = s.hero;
  if (hero.state === 'dead') return null;
  const mid = hero.x + HERO.w / 2;
  const head = hero.y + HERO.h;
  let found = false;
  for (const t of s.things) {
    if (t.kind !== 'panel' || t.state === 'broken' || t.state === 'gone') continue;
    if (Math.abs(t.x + 0.5 - mid) >= CEILING_NEAR || t.y < head) continue;
    let clear = true;
    for (let r = Math.ceil(t.y) - 1; r >= Math.floor(head) && clear; r--)
      if (solid(s, Math.floor(t.x + 0.5), r)) clear = false;
    if (clear && (!found || t.y + 0.5 > THREAT.y)) {
      found = true;
      THREAT.x = t.x + 0.5;
      THREAT.y = t.y + 0.5;
    }
  }
  return found ? THREAT : null;
}

/**
 * Does someone or something standing at (centre x, feet y), `h` tall and
 * `rx` half wide, overlap the hero? Unlike {@link touches}, nothing below the
 * feet counts: a floor between them always separates them.
 * @param {Hero} hero @param {{x: number, y: number}} t @param {number} rx @param {number} h
 */
export function standsIn(hero, t, rx, h) {
  const hx = hero.x + HERO.w / 2;
  return Math.abs(t.x - hx) < rx + HERO.w / 2 && t.y + h > hero.y && t.y < hero.y + HERO.h;
}

/**
 * {@link standsIn} for damage (QA-6): does an enemy standing at (centre x, feet y),
 * `h` tall and `rx` half wide, reach the hero's hurt box ({@link HURT_INSET})? A
 * shoulder grazing an intern or a visio does no harm; a step inside does.
 * @param {Hero} hero @param {{x: number, y: number}} t @param {number} rx @param {number} h
 */
export function hurtsIn(hero, t, rx, h) {
  const hx = hero.x + HERO.w / 2;
  return (
    Math.abs(t.x - hx) < rx + HERO.w / 2 - HURT_INSET.side &&
    t.y + h > hero.y + HURT_INSET.feet &&
    t.y < hero.y + HERO.h - HURT_INSET.top
  );
}

/**
 * Gravity for things that walk or roll on the floor: when the floor under their
 * centre goes (a slab gives way, boxes are knocked out), they drop like the hero
 * would, and are lost in live cables or the void.
 * @param {World} s @param {Thing} t
 * @returns {boolean} Whether it is airborne or lost this step (no walking then).
 */
export function fallThing(s, t) {
  const c = Math.floor(t.x);
  if (!t.vy && Number.isInteger(t.y) && solid(s, c, t.y - 1)) return false;
  t.vy = Math.max(-22, (t.vy ?? 0) - GRAVITY * DT);
  const ny = t.y + t.vy * DT;
  if (solid(s, c, Math.floor(ny))) {
    t.y = Math.floor(ny) + 1;
    t.vy = 0;
    emit(s, 'land', t.x, t.y);
  } else t.y = ny;
  if (t.y < -2 || tileAt(s, c, Math.floor(t.y + 0.2)) === TILE.HAZARD) {
    t.alive = false;
    emit(s, 'poof', t.x, t.y + 0.5);
  }
  return true;
}

/** Pushes the hero away from x and hurts. @param {Parameters<typeof hurt>[0]} s @param {Hero} hero @param {number} x @param {string} cause */
export function knock(s, hero, x, cause) {
  if (hero.state === 'dead' || hero.invuln > 0) return;
  hurt(s, hero, cause);
  if (/** @type {string} */ (hero.state) === 'dead') return;
  hero.vx = Math.sign(hero.x + HERO.w / 2 - x || 1) * 7;
  hero.vy = 6;
  hero.state = 'air';
}
