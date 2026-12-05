import {
  DT,
  GRAVITY,
  HERO,
  HURT_INSET,
  TILE,
  emit,
  fallThing,
  hurt,
  make,
  solid,
  tileAt,
} from './world.js';

/**
 * Rick Dangerous–style traps. Each one telegraphs (a shake, a rattle, a drip,
 * a blinking LED) and repeats exactly the same way on the second try.
 *
 * @typedef {import('./sim.js').Sim} Sim
 * @typedef {import('./world.js').Thing} Thing
 */

const LOOSE_DELAY = 0.45;
/** Chair wobble before it rolls. */
const WOBBLE = 0.45;

/**
 * « Sans filet »: periodic traps and fuses run this much faster (applied by the
 * step loop of sim.js, which re-exports it).
 */
export const HARDCORE_TRAPS = 1.15;
/** Shortest warning, in real seconds, before a trap can hurt (FEEL target 0.4 s, plus a step of rounding). */
export const WARN_MIN = 0.4 + DT;

/**
 * Length of a warning in the trap's own clock (its fuse or its cycle phase). In
 * « Sans filet » that clock runs {@link HARDCORE_TRAPS}× faster: a warning is cut
 * short with it, but never below {@link WARN_MIN} real seconds.
 * @param {Sim} s @param {number} span Warning length in normal mode.
 */
export const warnSpan = (s, span) =>
  s.hardcore ? Math.max(span, WARN_MIN * HARDCORE_TRAPS) : span;
/** A hidden trapdoor gives only a crack as warning: a little more time to react. */
const HIDDEN_DELAY = 0.55;

/** Periodic traps: cycle length in seconds, offset by position so neighbours differ. */
export const PERIOD = { drawer: 2.8, sprinkler: 3.2, printer: 2.6, beamer: 3.4 };

/** Phase of a periodic trap in seconds. @param {Sim} s @param {Thing} t @param {number} period */
export const phaseOf = (s, t, period) => (s.time + (t.phase ?? 0)) % period;

/**
 * Does the hero's hurt box (smaller than its collision box, IN-15: {@link HURT_INSET})
 * overlap a rectangle? A trap's edge grazing a toe or a shoulder does no harm.
 * @param {Sim} s @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1
 */
const overlaps = (s, x0, y0, x1, y1) => {
  const h = s.hero;
  const { side, top, feet } = HURT_INSET;
  return (
    h.state !== 'dead' &&
    h.x + side < x1 &&
    h.x + HERO.w - side > x0 &&
    h.y + feet < y1 &&
    h.y + HERO.h - top > y0
  );
};

/**
 * Weight on a loose slab (the hero's, a walker's, a rolling chair's) starts its countdown.
 * @param {Sim} s @param {number} c @param {number} r
 */
export function weigh(s, c, r) {
  if (tileAt(s, c, r) !== TILE.LOOSE) return;
  const t = s.things.find((t) => t.kind === 'loose' && t.x === c && Math.round(t.y) === r);
  if (t && t.state === 'idle') {
    t.state = 'shaking';
    t.t = 0;
    emit(s, 'crack', c + 0.5, r + 1);
  }
}

/** @param {Sim} s @param {Thing} t */
export function stepLoose(s, t) {
  if (t.state === 'shaking' && t.t > warnSpan(s, t.hidden ? HIDDEN_DELAY : LOOSE_DELAY)) {
    t.state = 'falling';
    s.tiles[t.x + Math.round(t.y) * s.w] = TILE.EMPTY;
    emit(s, t.hidden ? 'trapdoor' : 'collapse', t.x + 0.5, t.y + 1);
  } else if (t.state === 'falling') {
    t.vy -= GRAVITY * DT;
    const ny = t.y + t.vy * DT;
    // A slab is as heavy as a ceiling panel: it shatters on the floor below and
    // hurts whoever it lands on (the hero riding it down stays on top of it).
    if (solid(s, t.x, Math.floor(ny))) {
      t.y = Math.floor(ny) + 1;
      t.state = 'gone';
      // Over solid ground it just crumbles where it was.
      if ((t.y0 ?? t.y) - t.y > 0.5) emit(s, 'smash', t.x + 0.5, t.y);
    } else t.y = ny;
    if (t.y < -3) t.state = 'gone';
    const hero = s.hero;
    if (
      Math.abs(hero.x + HERO.w / 2 - (t.x + 0.5)) < 0.75 - HURT_INSET.side &&
      t.y < hero.y + HERO.h - HURT_INSET.top &&
      t.y > hero.y + 0.5
    )
      hurt(s, hero, 'panel', t.x + 0.5);
  }
}

/** Ceiling panels and shelf binders: fall when you walk underneath. @param {Sim} s @param {Thing} t */
export function stepPanel(s, t) {
  const hero = s.hero;
  const hx = hero.x + HERO.w / 2;
  if (t.state === 'armed' && Math.abs(hx - (t.x + 0.5)) < 1.3 && hero.y < t.y && clearBelow(s, t)) {
    t.state = 'shaking';
    t.t = 0;
    emit(s, t.variant === 'binders' ? 'telegraph' : 'crack', t.x + 0.5, t.y);
  } else if (t.state === 'shaking' && t.t > 0.35) {
    t.state = 'falling';
    t.vy = 0;
    if (t.variant === 'binders') emit(s, 'binderFall', t.x + 0.5, t.y);
  } else if (t.state === 'falling') {
    t.vy -= GRAVITY * DT;
    const ny = t.y + t.vy * DT;
    if (solid(s, Math.floor(t.x + 0.5), Math.floor(ny))) {
      t.y = Math.floor(ny) + 1;
      t.state = 'broken';
      emit(s, t.variant === 'binders' ? 'binderFall' : 'smash', t.x + 0.5, t.y);
    } else t.y = ny;
    if (
      Math.abs(hx - (t.x + 0.5)) < 0.75 - HURT_INSET.side &&
      t.y < hero.y + HERO.h - HURT_INSET.top &&
      t.y + 0.3 > hero.y + HURT_INSET.feet
    )
      hurt(s, hero, 'panel', t.x + 0.5);
  }
}

/**
 * Nothing solid between a panel and the hero's head: it only drops on someone it
 * can actually fall on (not on a hero walking a floor further down).
 * @param {Sim} s @param {Thing} t
 */
function clearBelow(s, t) {
  const top = Math.floor(s.hero.y + HERO.h);
  for (let r = Math.ceil(t.y) - 1; r >= top; r--) if (solid(s, t.x, r)) return false;
  return true;
}

/** What a blow (a CR, a rolling bottle or chair) does to each office worker. */
const DOWN = /** @type {Record<string, [string, string, number]>} */ ({
  colleague: ['meeting', 'meeting', 1.6],
  intern: ['stunned', 'internStun', 1.4],
  visio: ['muted', 'visioMute', 1.6],
});

/**
 * Sends an office worker to a meeting, a coffee break or mute.
 * @param {Sim} s @param {Thing} k
 * @returns {boolean} Whether it took effect (false if already down or not a worker).
 */
export function knockDown(s, k) {
  const down = DOWN[k.kind];
  if (!down || k.state === down[0]) return false;
  Object.assign(k, { state: down[0], t: 0 });
  emit(s, down[1], k.x, k.y + down[2]);
  return true;
}

/** Kinds with a body on the floor that a rolling bottle or chair runs into. */
const BODIES = new Set(['colleague', 'intern', 'visio', 'vacuum', 'chair']);

/**
 * Someone (or a chair) standing on the floor right in front of a thing rolling at x.
 * @param {Sim} s @param {Thing} t @param {number} x @param {number} reach
 */
const bodyAhead = (s, t, x, reach) =>
  s.things.find(
    (k) =>
      k !== t &&
      k.alive &&
      BODIES.has(k.kind) &&
      Math.abs(k.y - t.y) < 0.5 &&
      Math.abs(k.x - x) < reach &&
      Math.sign(k.x - t.x) === Math.sign(t.vx),
  );

/** The water-cooler bottle: rolls once the purchase order is taken. @param {Sim} s @param {Thing} t */
export function stepBottle(s, t) {
  const r = Math.round(t.y) - 1;
  if (t.state === 'waiting' || (t.state === 'rolling' && Math.abs(t.y - r - 1) < 0.01)) {
    // As heavy as anyone: it cracks a loose slab it lies or rolls on, and once its
    // support goes (a slab, a box), it falls like a rolling one does.
    weigh(s, Math.floor(t.x), r);
    if (t.state === 'waiting' && !solid(s, Math.floor(t.x), r)) t.state = 'rolling';
  }
  if (t.state !== 'rolling') return;
  const hero = s.hero;
  t.vx = Math.max(-5.2, t.vx - 9 * DT);
  const nx = t.x + t.vx * DT;
  const below = solid(s, Math.floor(nx), Math.floor(t.y - 0.05));
  // Like the hero, anyone in its way is bowled over and it rolls on; it bursts
  // against a wall, and against a chair or a robot vacuum.
  const body = bodyAhead(s, t, nx, 0.6);
  if (body) knockDown(s, body);
  if (
    solid(s, Math.floor(nx - 0.45), Math.floor(t.y + 0.3)) ||
    (body && (body.kind === 'chair' || body.kind === 'vacuum'))
  ) {
    t.state = 'burst';
    emit(s, 'splash', t.x, t.y + 0.4);
  } else t.x = nx;
  if (!below) {
    t.vy -= GRAVITY * DT;
    t.y += t.vy * DT;
    const g2 = Math.floor(t.y);
    if (solid(s, Math.floor(t.x), g2)) {
      // A full water bottle does not survive a fall: it bursts on landing.
      t.y = g2 + 1;
      t.state = 'burst';
      emit(s, 'splash', t.x, t.y + 0.4);
    }
  }
  // The bottle itself: 0.6 across, lying on its side.
  if (overlaps(s, t.x - 0.3, t.y, t.x + 0.3, t.y + 0.6))
    hurt(s, hero, 'bottle', t.x - Math.sign(t.vx));
  if (t.y < -2) t.state = 'burst';
}

/**
 * Office chair: wobbles when you come near on its floor, then rolls at you and
 * stops against the next wall or edge. It re-arms where it stopped. Its weight
 * cracks loose slabs like anyone's, and it drops when the floor goes.
 * @param {Sim} s @param {Thing} t
 */
export function stepChair(s, t) {
  const hero = s.hero;
  const hx = hero.x + HERO.w / 2;
  if (fallThing(s, t)) return;
  weigh(s, Math.floor(t.x), t.y - 1);
  if (t.state === 'idle') {
    if (t.t > 1.2 && Math.abs(hero.y - t.y) < 0.6 && Math.abs(hx - t.x) < 5.5) {
      t.state = 'wobble';
      t.t = 0;
      t.dir = Math.sign(hx - t.x) || 1;
      emit(s, 'telegraph', t.x, t.y + 1);
    }
  } else if (t.state === 'wobble') {
    if (t.t > warnSpan(s, WOBBLE)) {
      t.state = 'rolling';
      t.vx = (t.dir ?? 1) * 6.5;
      emit(s, 'chairRoll', t.x, t.y + 0.5);
    }
  } else if (t.state === 'rolling') {
    const nx = t.x + t.vx * DT;
    const front = Math.floor(nx + Math.sign(t.vx) * 0.32);
    // Stops against a wall, an edge, or someone (or another chair) in its way:
    // they take the blow like the hero would.
    const body = bodyAhead(s, t, nx, 0.6);
    if (body) knockDown(s, body);
    if (solid(s, front, Math.floor(t.y + 0.4)) || !solid(s, front, Math.floor(t.y) - 1) || body) {
      t.state = 'idle';
      t.t = 0;
      t.vx = 0;
      emit(s, 'chairBump', t.x, t.y + 0.6);
    } else t.x = nx;
    // Only the seat and the base hurt: a jump that clears the seat clears the chair.
    // Ramming the hero stops it, as ramming anyone does.
    if (t.state === 'rolling' && overlaps(s, t.x - 0.3, t.y, t.x + 0.3, t.y + 0.7)) {
      hurt(s, hero, 'chair', t.x - Math.sign(t.vx));
      Object.assign(t, { state: 'idle', t: 0, vx: 0 });
      emit(s, 'chairBump', t.x, t.y + 0.6);
    }
  }
}

/**
 * Filing-cabinet drawer that slams out of a wall at waist height: rattle, then out.
 * `w` holds the current extension for the renderer.
 * @param {Sim} s @param {Thing} t
 */
export function stepDrawer(s, t) {
  const k = phaseOf(s, t, PERIOD.drawer);
  const prev = t.state;
  let ext = 0;
  if (k < 1.9 - warnSpan(s, 0.4)) t.state = 'closed';
  else if (k < 1.9) t.state = 'rattle';
  else if (k < 2.6) {
    t.state = 'out';
    ext = Math.min(1, (k - 1.9) / 0.08);
  } else {
    t.state = 'closing';
    ext = 1 - (k - 2.6) / 0.2;
  }
  if (t.state !== prev && t.state === 'rattle') emit(s, 'telegraph', t.x, t.y + 0.8);
  if (t.state !== prev && t.state === 'out') emit(s, 'drawerOut', t.x, t.y + 0.8);
  t.w = ext * 1.1;
  const dir = t.dir ?? 1;
  const base = dir > 0 ? t.x - 0.5 : t.x + 0.5;
  const tip = base + dir * (t.w ?? 0);
  if (ext > 0.2 && overlaps(s, Math.min(base, tip), t.y + 0.55, Math.max(base, tip), t.y + 0.95))
    hurt(s, s.hero, 'drawer', base);
}

/** A sprinkler's cycle (see PERIOD): it drips from DRIP, sprays from SPRAY to the end. */
export const SPRINKLER = Object.freeze({ drip: 1.6, spray: 2.2 });

/**
 * IN1, wet floor: a puddle ('~' on the map, a yellow « Attention sol glissant » sign
 * before it) or the floor under a sprinkler, which stays wet `after` seconds once it
 * stops spraying. On it, the hero keeps `grip` of the usual acceleration and braking
 * (and no extra bite when turning): the run carries on, a stop slides. Jumps are untouched.
 * A sprinkler's puddle reaches `reach` either side of its head.
 */
export const WET = Object.freeze({ grip: 0.3, after: 1.5, reach: 0.5, slip: 2.5, margin: 3 });

/**
 * Is the floor under a wet stretch (x0 to x1, top at y) safe to slide on? Solid
 * all along and for {@link WET}.margin tiles on each side (or up to a wall): no gap,
 * no live cables, no loose slab. Water on any other floor drains away (no puddle).
 * @param {Sim} s @param {number} x0 @param {number} x1 @param {number} y
 */
export function safeFloor(s, x0, x1, y) {
  /** @param {number} c */
  const sound = (c) =>
    solid(s, c, y - 1) &&
    tileAt(s, c, y - 1) !== TILE.LOOSE &&
    tileAt(s, c, y - 1) !== TILE.HAZARD &&
    tileAt(s, c, y) !== TILE.HAZARD;
  const c0 = Math.floor(x0),
    c1 = Math.ceil(x1) - 1;
  for (let c = c0; c <= c1; c++) if (!sound(c)) return false;
  for (const [edge, d] of [
    [c0, -1],
    [c1, 1],
  ])
    for (let k = 1; k <= WET.margin; k++) {
      const c = edge + d * k;
      if (solid(s, c, y)) break;
      if (!sound(c)) return false;
    }
  return true;
}

/**
 * Seconds since the floor under a sprinkler was last sprayed (0 while it sprays).
 * Once the water is shut off (state 'dry'), the shut-off set `t.t` to it and it keeps counting.
 * @param {Sim} s @param {Thing} t
 */
export function sinceSpray(s, t) {
  if (t.state === 'dry') return t.t;
  const k = phaseOf(s, t, PERIOD.sprinkler);
  return k >= SPRINKLER.spray ? 0 : k;
}

/**
 * Stretch of wet floor (from x0 to x1, top at y) that a thing leaves, if any: a
 * puddle always, a sprinkler for {@link WET}.after seconds after each spray.
 * @param {Sim} s @param {Thing} t
 * @returns {{x0: number, x1: number, y: number} | null}
 */
export function wetSpan(s, t) {
  if (t.kind === 'puddle') return { x0: t.x, x1: t.x + (t.w ?? 1), y: t.y };
  if (t.kind !== 'sprinkler' || sinceSpray(s, t) >= WET.after) return null;
  const x0 = t.x - WET.reach,
    x1 = t.x + WET.reach,
    y = t.y0 ?? 0;
  return safeFloor(s, x0, x1, y) ? { x0, x1, y } : null;
}

/**
 * The wet floor the hero stands on (feet on the ground, overlapping it by more than
 * a toe), or null. Lifts are always dry.
 * @param {Sim} s
 * @returns {Thing | null}
 */
export function wetUnder(s) {
  const h = s.hero;
  if (h.state !== 'ground' || s.onLift) return null;
  for (const t of s.things) {
    if (t.kind !== 'puddle' && t.kind !== 'sprinkler') continue;
    // Cheap test first: only a thing right under the feet is checked in full.
    if (Math.abs(t.x - h.x) > (t.w ?? 1) + 1) continue;
    const span = wetSpan(s, t);
    if (
      span &&
      Math.abs(h.y - span.y) < 0.02 &&
      h.x + HERO.w > span.x0 + 0.15 &&
      h.x < span.x1 - 0.15
    )
      return t;
  }
  return null;
}

/**
 * Ceiling sprinkler: drips, then sprays down to the floor below.
 * y0 is the floor top, y1 the ceiling.
 * @param {Sim} s @param {Thing} t
 */
export function stepSprinkler(s, t) {
  // The water falls to the first solid thing below (boxes and slabs too, until they go).
  let floor = Math.ceil(t.y1 ?? t.y + 1) - 1;
  while (floor > 0 && !solid(s, Math.floor(t.x), floor - 1)) floor--;
  t.y0 = floor;
  const k = phaseOf(s, t, PERIOD.sprinkler);
  const prev = t.state;
  t.state = k < SPRINKLER.drip ? 'off' : k < SPRINKLER.spray ? 'drip' : 'on';
  if (t.state !== prev && t.state === 'drip') emit(s, 'telegraph', t.x, (t.y1 ?? t.y) - 0.3);
  if (t.state !== prev && t.state === 'on') emit(s, 'sprayOn', t.x, (t.y1 ?? t.y) - 0.3);
  if (t.state === 'on' && overlaps(s, t.x - 0.28, t.y0 ?? 0, t.x + 0.28, t.y1 ?? t.y))
    hurt(s, s.hero, 'water', t.x);
}

/**
 * Where a warning lands (JN-8, JN-10): the first surface under a ceiling panel or a
 * sprinkler head, that is the top of the first solid tile or the live cables of a
 * pit (`cables`, `y` then the bottom of that tile: the renderer adds the tray height).
 * `k` (0 to 1) is how close the strike is. One object, rewritten by {@link warnMark}.
 */
export const MARK = { x: 0, y: 0, k: 0, cables: false };
/** A hero this close (in tiles) under an armed panel already sees its dust. */
export const PANEL_NEAR = 3;

/**
 * The mark on the first surface below column x, from row `from` down.
 * @param {Sim} s @param {number} x @param {number} from @param {number} k
 */
function markBelow(s, x, from, k) {
  const c = Math.floor(x);
  for (let r = from; r >= 0; r--) {
    const cables = tileAt(s, c, r) === TILE.HAZARD;
    if (cables || solid(s, c, r)) {
      MARK.x = x;
      MARK.y = cables ? r : r + 1;
      MARK.k = k;
      MARK.cables = cables;
      return MARK;
    }
  }
  return null;
}

/**
 * The spot a panel or a sprinkler marks on the surface below while it warns, so the
 * warning reads at the hero's height even with the ceiling out of frame: a panel's
 * dust as the hero walks up to it (faint), shakes and falls; a sprinkler's ring while
 * it drips. Null when it is not warning (or nothing lies below).
 * @param {Sim} s @param {Thing} t
 * @returns {typeof MARK | null} The shared {@link MARK}, valid until the next call.
 */
export function warnMark(s, t) {
  if (t.kind === 'panel') {
    const x = t.x + 0.5;
    let k = 0;
    if (t.state === 'shaking') k = 0.4 + 0.6 * Math.min(1, (t.t ?? 0) / 0.35);
    else if (t.state === 'falling') k = 1;
    else if (t.state === 'armed') {
      const d = Math.abs(s.hero.x + HERO.w / 2 - x);
      if (d < PANEL_NEAR) k = 0.4 * (1 - d / PANEL_NEAR);
    }
    if (k <= 0) return null;
    const m = markBelow(s, x, Math.ceil(t.y) - 1, k);
    // While armed, only for a hero on that floor (not one walking a floor further down).
    if (m && t.state === 'armed' && Math.abs(s.hero.y - m.y) > 1.5) return null;
    return m;
  }
  if (t.kind === 'sprinkler' && t.state !== 'dry') {
    const p = phaseOf(s, t, PERIOD.sprinkler);
    if (p < SPRINKLER.drip || p >= SPRINKLER.spray) return null;
    const k = (p - SPRINKLER.drip) / (SPRINKLER.spray - SPRINKLER.drip);
    return markBelow(s, t.x, Math.ceil(t.y1 ?? t.y + 1) - 1, k);
  }
  return null;
}

/** Half the width of a printer's body (tiles), as drawn (props.js `printer`). */
export const PRINTER_HALF = 0.6;

/**
 * Is the hero over a printer's body (JN-16): their middle above it, feet anywhere from
 * its foot to just above its lid? Climbing on it looks safe, so it is: the sheet that
 * would leave the slot right into their legs jams instead.
 * @param {Sim} s @param {Thing} t
 */
export const onPrinter = (s, t) => {
  const h = s.hero;
  return (
    h.state !== 'dead' &&
    Math.abs(h.x + HERO.w / 2 - t.x) < PRINTER_HALF &&
    h.y > t.y - 0.1 &&
    h.y < t.y + 1.2
  );
};

/** Printer that fires paper sheets along the floor: blink, then shoot. @param {Sim} s @param {Thing} t */
export function stepPrinter(s, t) {
  const k = phaseOf(s, t, PERIOD.printer);
  const prev = t.state;
  t.state = k < 2.0 ? 'idle' : 'blink';
  if (t.state !== prev && t.state === 'blink') emit(s, 'telegraph', t.x, t.y + 1);
  if (prev === 'blink' && t.state === 'idle') {
    const dir = t.dir ?? 1;
    if (onPrinter(s, t)) {
      emit(s, 'poof', t.x + dir * 0.6, t.y + 0.4);
      return;
    }
    s.things.push(make('paper', t.x + dir * 0.7, t.y + 0.35, { vx: dir * 7, state: 'fly' }));
    emit(s, 'paperShot', t.x + dir * 0.6, t.y + 0.4);
  }
}

/**
 * What a fall down column c from row r ends in (IN-38, IN-47): live cables, the void
 * (open stages only: elsewhere the building closes the map), or a floor (`null`).
 * Loose slabs count as floor here: each one wears its own mark ({@link slabCover}).
 * @param {import('./world.js').World} s @param {number} c @param {number} r
 * @returns {'cables' | 'void' | null}
 */
export function fallEnd(s, c, r) {
  for (let y = r; y >= 0; y--) {
    if (tileAt(s, c, y) === TILE.HAZARD) return 'cables';
    if (solid(s, c, y)) return null;
  }
  return s.open ? 'void' : null;
}

/**
 * @typedef {{x: number, y: number, side: number, cause: 'cables' | 'void'}} Edge
 *   A lethal rim: `x` the rim's edge (tiles), `y` the floor top, `side` the way the
 *   drop lies (+1 right, -1 left).
 */

/**
 * IN-38 « Rubalise du vide »: every rim a hero can walk off into live cables or the
 * void, from the stage's layout as built (no slab gone, no box knocked out). A rim is
 * a floor tile with room to stand on it (two free rows) next to a column the hero
 * fits down (two free rows at the same height) whose fall ends in cables or the void.
 * Pure; worked out once when the stage is built.
 * @param {import('./world.js').World} s
 * @returns {Edge[]}
 */
export function lethalEdges(s) {
  /** @type {Edge[]} */
  const out = [];
  /** @param {number} c @param {number} r */
  const free = (c, r) => !solid(s, c, r) && tileAt(s, c, r) !== TILE.HAZARD;
  for (let r = 1; r < s.h - 1; r++)
    for (let c = 0; c < s.w; c++) {
      const below = tileAt(s, c, r - 1);
      if (!solid(s, c, r - 1) || below === TILE.LOOSE || !free(c, r) || !free(c, r + 1)) continue;
      for (const side of [-1, 1]) {
        const n = c + side;
        if (n < 0 || n >= s.w || !free(n, r) || !free(n, r + 1)) continue;
        const cause = fallEnd(s, n, r);
        if (cause) out.push({ x: side > 0 ? c + 1 : c, y: r, side, cause });
      }
    }
  return out;
}

/**
 * IN-47: what a loose slab (or a hidden trapdoor) gives onto once it goes: live
 * cables, the void, or `null` over a floor (a step down). Slabs further down fall
 * too, so the look goes through them.
 * @param {import('./world.js').World} s @param {{x: number, y: number}} t The slab (column, row).
 * @returns {'cables' | 'void' | null}
 */
export function slabCover(s, t) {
  const c = Math.floor(t.x);
  for (let y = Math.round(t.y) - 1; y >= 0; y--) {
    const k = tileAt(s, c, y);
    if (k === TILE.HAZARD) return 'cables';
    if (k !== TILE.LOOSE && solid(s, c, y)) return null;
  }
  return s.open ? 'void' : null;
}

/** @param {Sim} s @param {Thing} t */
export function stepPaper(s, t) {
  t.x += t.vx * DT;
  if (t.t > 3 || solid(s, Math.floor(t.x + Math.sign(t.vx) * 0.18), Math.floor(t.y))) {
    t.alive = false;
    emit(s, 'poof', t.x, t.y);
  } else if (overlaps(s, t.x - 0.2, t.y - 0.08, t.x + 0.2, t.y + 0.08)) {
    t.alive = false;
    hurt(s, s.hero, 'paper', t.x - Math.sign(t.vx));
  }
}

/**
 * Meeting-room projector: the screen flickers, then a KPI slide sails out in an arc.
 * @param {Sim} s @param {Thing} t
 */
export function stepBeamer(s, t) {
  const k = phaseOf(s, t, PERIOD.beamer);
  const prev = t.state;
  t.state = k < 2.6 ? 'idle' : 'flicker';
  if (t.state !== prev && t.state === 'flicker') emit(s, 'telegraph', t.x, t.y + 1.2);
  if (prev === 'flicker' && t.state === 'idle') {
    const dir = t.dir ?? -1;
    s.things.push(
      make('kpi', t.x + dir * 0.6, t.y + 1.1, { vx: dir * 5.5, vy: 6.5, state: 'fly' }),
    );
    emit(s, 'bossThrow', t.x, t.y + 1.1);
  }
}
