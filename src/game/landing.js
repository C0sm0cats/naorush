import { APEX_BAND, APEX_GRAVITY, HURT_FALL, LIP, MAX_FALL } from './sim.js';
import { HARDCORE_TRAPS, warnSpan } from './traps.js';
import { DT, GRAVITY, HERO, TILE, blocked, inCables, solid, tileAt } from './world.js';

/**
 * IN-28, GP-10 « Point de chute »: where the current jump or fall will end, and what
 * that costs, read before it happens (an upright phone's camera pulls back to show it,
 * IN-39; the on-screen mark it first fed is gone, UX-1). A pure probe: it replays the hero's flight on its
 * own few numbers (the sim's rules for gravity, walls, ledges, lifts, cables and the
 * void), never allocating; the simulation is left as it was found (GP-5: the tiles of
 * loose slabs that give way during the flight are emptied while it is followed, then
 * put back).
 *
 * The flight rules mirror `step()` of sim.js; `tests/landing.test.js` and
 * `tests/feel.test.js` hold the probe to the real simulation, so a change there that is
 * not carried here fails a test instead of drifting silently.
 *
 * @typedef {import('./sim.js').Sim} Sim
 * @typedef {'none'|'safe'|'heart'|'lethal'} LandingCost
 * @typedef {'none'|'floor'|'lift'|'ledge'|'cables'|'void'} LandingKind
 */

/** The sim's flight constants, from sim.js, and the two it keeps to itself (see below). */
export const FLIGHT = Object.freeze({
  /** A drop higher than this (tiles, from the top of the arc) costs a heart. */
  hurt: HURT_FALL,
  maxFall: MAX_FALL,
  apexBand: APEX_BAND,
  apexGravity: APEX_GRAVITY,
  lip: LIP,
  /** Gravity multiplier while rising with the jump key let go. */
  cut: 2.1,
  /** sim.js COYOTE (not exported): grace after running off an edge. */
  coyote: 0.1,
  /**
   * sim.js DECK_STEP (not exported, QA-10): a deck this far above the feet, met from the
   * side while walking or in coyote time, is stepped onto (GP-9).
   */
  deckStep: 0.5,
  /**
   * traps.js LOOSE_DELAY and HIDDEN_DELAY (not exported, GP-5): a shaking loose slab, or
   * a cracked hidden trapdoor, gives way this long after its crack.
   */
  loose: 0.45,
  trapdoor: 0.55,
  /** traps.js WOBBLE and a rolling chair's speed (GP-5: a chair cracks the slabs it rolls over). */
  wobble: 0.45,
  chairRoll: 6.5,
});

export const LANDING = Object.freeze({
  /** Longest flight followed (steps): 2.5 s, more than any fall of the game. */
  steps: 150,
  /** On the floor, how far ahead a walk off the rim is followed (tiles). */
  walk: 1.2,
  /** Slowest walk followed off a rim (tiles/s): standing still tells nothing. */
  moving: 0.5,
  /** {@link markShown}: a landing this far below the feet (tiles) is worth telling, or a death. */
  show: 1.5,
});

/**
 * The probe's answer (one object, rewritten by landingProbe()).
 * `x`: centre of the hero at the end; `y`: the floor (or lift deck, ledge top, cable
 * tray, or -2 for the void); `fall`: the drop from the top of the arc (tiles);
 * `drop`: how far below the feet at the time of the probe; `steps`: steps until then.
 */
export const LANDED = {
  cost: /** @type {LandingCost} */ ('none'),
  kind: /** @type {LandingKind} */ ('none'),
  x: 0,
  y: 0,
  fall: 0,
  drop: 0,
  steps: 0,
};

/** Lifts of the stage, gathered once per probe (indices into sim.things). */
const LIFTS = new Int32Array(32);
/**
 * GP-5: shaking loose slabs (and cracked trapdoors), gathered once per probe: their tile,
 * what it held, and the probe step from which it is gone (its tile emptied, `lent`).
 */
const SLABS = 32;
const SLAB_TILE = new Int32Array(SLABS);
const SLAB_WAS = new Int32Array(SLABS);
const SLAB_GONE = new Int32Array(SLABS);
const SLAB_LENT = new Uint8Array(SLABS);

/** @param {typeof LANDED} out @param {LandingCost} cost @param {LandingKind} kind @param {number} x @param {number} y @param {number} fall @param {number} feet @param {number} n */
function settle(out, cost, kind, x, y, fall, feet, n) {
  out.cost = cost;
  out.kind = kind;
  out.x = x + HERO.w / 2;
  out.y = y;
  out.fall = fall;
  out.drop = feet - y;
  out.steps = n;
  return out;
}

/** Corner of the ledge last found by ledgeTop() (sim.js hero.ledge.x). */
let ledgeX = 0;

/**
 * The ledge a falling hero at (x, y) facing `facing` would catch (sim.js findLedge):
 * its top (its corner in ledgeX), or NaN.
 * @param {Sim} s @param {number} x @param {number} y @param {number} facing
 */
function ledgeTop(s, x, y, facing) {
  const reach = s.stats.reach;
  const hand = y + reach;
  const col = facing > 0 ? Math.floor(x + HERO.w + 0.2) : Math.floor(x - 0.2);
  const gap = facing > 0 ? col - (x + HERO.w) : x - (col + 1);
  if (gap > 0.35) return NaN;
  for (let r = Math.floor(hand) - 1; r <= Math.floor(hand) + 1; r++) {
    const top = r + 1;
    if (Math.abs(hand - top) > 0.55) continue;
    if (!solid(s, col, r) || solid(s, col, r + 1) || solid(s, col, r + 2)) continue;
    if (blocked(s, x, top - reach, HERO.w, HERO.h)) continue;
    ledgeX = facing > 0 ? col : col + 1;
    return top;
  }
  return NaN;
}

/**
 * Height of a lift `n` steps from now (sim.js: ping-pong between y0 and y1 over `home`
 * seconds, eased). A boss's riser, which moves its own way, is taken where it stands.
 * @param {import('./world.js').Thing} l @param {number} time @param {number} n
 */
function liftAt(l, time, n) {
  if (n <= 0 || l.variant || l.y0 === undefined || l.y1 === undefined) return l.y;
  const k = 0.5 - 0.5 * Math.cos(((time + n * DT) * 2 * Math.PI) / (l.home ?? 5));
  return l.y0 + (l.y1 - l.y0) * k;
}

/** Live cables against the hero standing at (x, y) (world.js inCables, without an object). */
const PROBE_BOX = { x: 0, y: 0 };

/**
 * Follows the hero's flight from now, the keys held as they are (`dir`, `jump`, `down`),
 * and tells where and how it ends: `safe` (a floor, a lift, a ledge to hang from, or a
 * hard landing that costs nothing: « Détendu », still blinking from a blow), `heart` (a
 * drop over FLIGHT.hurt) or `lethal` (live cables, the void, or a hard landing on the
 * last heart). On the floor, a walk off the rim ahead (within LANDING.walk tiles,
 * moving) is followed the same way, so the cost reads before the drop. `none`: hanging,
 * climbing, dead, standing, or no drop.
 *
 * By default the keys are those of the last step (sim.js `dirHeld`, `jumpHeld`,
 * `downHeld`), as the simulation will most likely see them next (RV-19, RV-21, QA-12):
 * a jump let go early, a blow with no key held, « bas » held past a ledge.
 * @param {Sim} s
 * @param {number} [dir] Held direction (-1, 0, 1).
 * @param {boolean} [jump] Jump key held.
 * @param {boolean} [down] Down held: no ledge is caught (as step()).
 * @param {typeof LANDED} [out]
 * @returns {typeof LANDED}
 */
export function landingProbe(s, dir, jump, down, out = LANDED) {
  // GP-5: the slabs already shaking give way during the flight, as in step() (a jump off
  // a loose slab and back), and so do those a rolling chair will crack on its way.
  let ns = 0;
  for (let i = 0; i < s.things.length && ns < SLABS; i++) {
    const t = s.things[i];
    if (t.kind === 'loose' && t.state === 'shaking' && t.alive !== false)
      ns = slabGoes(s, t, t.t, 0, ns);
  }
  for (let i = 0; i < s.things.length && ns < SLABS; i++) {
    const c = s.things[i];
    if (c.kind !== 'chair' || c.alive === false) continue;
    if (c.state !== 'rolling' && c.state !== 'wobble') continue;
    if (Math.abs(c.x - s.hero.x) > CHAIR_NEAR) continue;
    ns = chairPath(s, c, i, ns);
  }
  if (ns === 0) return flight(s, dir, jump, down, out, 0);
  try {
    return flight(s, dir, jump, down, out, ns);
  } finally {
    for (let k = 0; k < ns; k++) if (SLAB_LENT[k]) s.tiles[SLAB_TILE[k]] = SLAB_WAS[k];
  }
}

/** Rolling chairs farther than this (tiles) from the hero are not followed (GP-5). */
const CHAIR_NEAR = 16;

/**
 * GP-5: a loose slab (or hidden trapdoor) `t` that started shaking: its tile is emptied
 * from the probe step after the one its clock passes its span (step() empties it at the
 * end of that step). Its clock reads `clock` now and first ticks at probe step `from` + 1.
 * @param {Sim} s @param {import('./world.js').Thing} t @param {number} clock
 * @param {number} from @param {number} ns Slabs gathered so far. @returns {number}
 */
function slabGoes(s, t, clock, from, ns) {
  if (ns >= SLABS) return ns;
  const span = warnSpan(s, t.hidden ? FLIGHT.trapdoor : FLIGHT.loose);
  const inc = s.hardcore ? DT * HARDCORE_TRAPS : DT;
  let m = from;
  do {
    clock += inc;
    m++;
  } while (!(clock > span) && m < 2 * LANDING.steps);
  SLAB_GONE[ns] = m + 1;
  SLAB_TILE[ns] = t.x + Math.round(t.y) * s.w;
  SLAB_WAS[ns] = s.tiles[SLAB_TILE[ns]];
  SLAB_LENT[ns] = 0;
  return ns + 1;
}

/**
 * GP-5: the way of a rolling chair (or a wobbling one, about to roll) over the probe's
 * steps, as traps.js stepChair moves it (its weight on the slab under it each step, then
 * on until a wall or an edge; a body in its way is not foreseen, so a slab may be told
 * gone that stays: a cautious error); every idle loose slab it will crack is gathered.
 * @param {Sim} s @param {import('./world.js').Thing} c @param {number} ci Its index in
 *   s.things (a slab listed after it ticks in the same step). @param {number} ns
 * @returns {number}
 */
function chairPath(s, c, ci, ns) {
  const inc = s.hardcore ? DT * HARDCORE_TRAPS : DT;
  let wobble = c.state === 'wobble' ? warnSpan(s, FLIGHT.wobble) : Infinity;
  let vx = c.state === 'rolling' ? (c.vx ?? 0) : 0;
  let x = c.x,
    clock = c.t;
  const row = c.y - 1;
  for (let n = 1; n <= LANDING.steps && ns < SLABS; n++) {
    clock += inc;
    const col = Math.floor(x);
    if (tileAt(s, col, row) === TILE.LOOSE) ns = cracked(s, col, row, n, ci, ns);
    if (vx === 0) {
      if (!(clock > wobble)) continue;
      vx = (c.dir ?? 1) * FLIGHT.chairRoll;
      wobble = Infinity;
      continue;
    }
    const nx = x + vx * DT;
    const front = Math.floor(nx + Math.sign(vx) * 0.32);
    if (solid(s, front, Math.floor(c.y + 0.4)) || !solid(s, front, Math.floor(c.y) - 1)) break;
    x = nx;
  }
  return ns;
}

/**
 * GP-5: the idle loose slab at (`col`, `row`), weighed at probe step `n` by the thing at
 * index `ci`, gathered with the step it goes (once).
 * @param {Sim} s @param {number} col @param {number} row @param {number} n
 * @param {number} ci @param {number} ns @returns {number}
 */
function cracked(s, col, row, n, ci, ns) {
  const at = col + row * s.w;
  for (let k = 0; k < ns; k++) if (SLAB_TILE[k] === at) return ns;
  for (let i = 0; i < s.things.length; i++) {
    const t = s.things[i];
    if (t.kind !== 'loose' || t.x !== col || Math.round(t.y) !== row) continue;
    if (t.state !== 'idle') return ns;
    // Its clock starts at 0 on step n, and ticks in that same step when it comes later.
    return slabGoes(s, t, 0, i > ci ? n - 1 : n, ns);
  }
  return ns;
}

/**
 * The flight of {@link landingProbe}, `ns` slabs gathered in SLAB_*.
 * @param {Sim} s @param {number | undefined} dir @param {boolean | undefined} jump
 * @param {boolean | undefined} down @param {typeof LANDED} out @param {number} ns
 * @returns {typeof LANDED}
 */
function flight(s, dir, jump, down, out, ns) {
  const hero = s.hero;
  const st = s.stats;
  const feet = hero.y;
  out.cost = 'none';
  out.kind = 'none';
  out.steps = 0;
  if (hero.state !== 'air' && hero.state !== 'ground') return out;
  const ground0 = hero.state === 'ground';
  let x = hero.x,
    y = hero.y,
    vx = hero.vx,
    vy = hero.vy;
  if (ground0 && Math.abs(vx) < LANDING.moving) return out;
  const d = dir ?? s.dirHeld ?? (Math.abs(vx) > 0.1 ? Math.sign(vx) : 0);
  const held = jump ?? Boolean(s.jumpHeld);
  const grab = !(down ?? Boolean(s.downHeld));
  let facing = d || hero.facing;
  let spring = Boolean(hero.spring);
  let air = !ground0;
  let coyote = ground0 ? FLIGHT.coyote : (hero.coyote ?? 0);
  let top = ground0 ? y : Math.max(hero.fallFrom, y);
  const x0 = x;
  /** The lift the hero rides at the start (it carries them until they walk off it). */
  let nl = 0;
  for (let i = 0; i < s.things.length && nl < LIFTS.length; i++)
    if (s.things[i].kind === 'lift') LIFTS[nl++] = i;
  for (let n = 1; n <= LANDING.steps; n++) {
    // GP-5: slabs gone by this step.
    for (let k = 0; k < ns; k++)
      if (!SLAB_LENT[k] && n >= SLAB_GONE[k]) {
        SLAB_LENT[k] = 1;
        s.tiles[SLAB_TILE[k]] = TILE.EMPTY;
      }
    // Horizontal control, as in step().
    const target = d * st.run;
    const turning = d !== 0 && vx * d < 0;
    const accel = air ? st.accel * (turning ? 0.8 : 0.6) : st.accel;
    if (vx < target) vx = Math.min(target, vx + accel * DT);
    else if (vx > target) vx = Math.max(target, vx - accel * DT);
    coyote = air ? Math.max(0, coyote - DT) : FLIGHT.coyote;
    const xb = x;
    if (vy <= 0 || !air) spring = false;
    let g = vy > 0 && !held && !spring ? GRAVITY * FLIGHT.cut : GRAVITY;
    if (held && air && Math.abs(vy) < FLIGHT.apexBand) g *= FLIGHT.apexGravity;
    vy = Math.max(-FLIGHT.maxFall, vy - g * DT);
    const nx = x + vx * DT;
    const lip = Math.ceil(y) - y;
    if (!blocked(s, nx, y, HERO.w, HERO.h)) x = nx;
    else if (
      air &&
      vy <= 0 &&
      lip > 0 &&
      lip < FLIGHT.lip &&
      !blocked(s, nx, y + lip, HERO.w, HERO.h)
    ) {
      x = nx;
      y += lip;
      vy = 0;
    } else vx = 0;
    // A walk that never leaves the floor within reach: nothing to tell.
    if (!air && Math.abs(x - x0) > LANDING.walk) return out;
    const ny = y + vy * DT;
    // Lifts (one-way decks), where they stand now.
    let deck = NaN,
      land = NaN;
    if (vy <= 0)
      for (let k = 0; k < nl; k++) {
        const l = s.things[LIFTS[k]];
        const lw = l.w ?? 2;
        // Not under the hero: its height is not worked out (most lifts, most steps).
        if (x + HERO.w <= l.x + 0.05 || x >= l.x + lw - 0.05) continue;
        const ly = liftAt(l, s.time, n - 1);
        // How far the deck rose in the last step (on the first, as the sim last moved it).
        const rise = Math.max(0, n === 1 ? (l.dy ?? 0) : ly - liftAt(l, s.time, n - 2));
        // QA-10: walked onto from the side (or in coyote time), a deck a little above
        // the feet is stepped onto, as in step().
        const sideways =
          (!air || coyote > 0) && (xb + HERO.w <= l.x + 0.05 || xb >= l.x + lw - 0.05);
        if (
          y >= ly - rise - (sideways ? FLIGHT.deckStep : 0.02) &&
          ny <= ly &&
          !blocked(s, x, ly, HERO.w, HERO.h)
        ) {
          deck = ly;
          // The rider is carried with the deck as it moves at the end of the step.
          land = liftAt(l, s.time, n);
          break;
        }
      }
    if (!Number.isNaN(deck)) {
      // QA-11: a deck never costs a heart, however high the drop (step() lands on it
      // without a check).
      if (air) return settle(out, 'safe', 'lift', x, land, top - deck, feet, n);
      y = land;
      vy = 0;
    } else if (!blocked(s, x, ny, HERO.w, HERO.h)) {
      y = ny;
      if (!air && vy < 0) {
        air = true;
        top = y;
      }
    } else if (vy < 0) {
      y = Math.floor(ny) + 1;
      if (air) {
        // GP-5: a landing against live cables (the rim of a pit) is the cables' (step()
        // checks them once the feet are down).
        PROBE_BOX.x = x;
        PROBE_BOX.y = y;
        if (inCables(s, PROBE_BOX))
          return settle(out, 'lethal', 'cables', x, cablesTop(s), top - y, feet, n);
        return settle(out, cost(s, top - y, n), 'floor', x, y, top - y, feet, n);
      }
      vy = 0;
    } else {
      y = Math.floor(ny + HERO.h - 1e-6) - HERO.h - 1e-4;
      vy = 0;
    }
    if (air) top = Math.max(top, y);
    if (d) facing = d;
    if (air && vy < 3 && grab) {
      const ledge = ledgeTop(s, x, y, facing);
      if (!Number.isNaN(ledge)) {
        // Hanging there, are the feet in live cables? (step() checks them after the grab.)
        PROBE_BOX.x = facing > 0 ? ledgeX - HERO.w - 0.02 : ledgeX + 0.02;
        PROBE_BOX.y = ledge - st.reach;
        if (inCables(s, PROBE_BOX))
          return settle(out, 'lethal', 'cables', PROBE_BOX.x, cablesTop(s), top - y, feet, n);
        return settle(out, 'safe', 'ledge', x, ledge, 0, feet, n);
      }
    }
    PROBE_BOX.x = x;
    PROBE_BOX.y = y;
    if (inCables(s, PROBE_BOX))
      return settle(out, 'lethal', 'cables', x, cablesTop(s), top - y, feet, n);
    if (y < -2) return settle(out, 'lethal', 'void', x, -2, top - y, feet, n);
  }
  return out;
}

/**
 * Top of the cable tile under the middle of PROBE_BOX (the hero there touches cables):
 * the first `^` from the head down, or the feet when the cables are beside them.
 * @param {Sim} s
 */
function cablesTop(s) {
  const c = Math.floor(PROBE_BOX.x + HERO.w / 2);
  for (let r = Math.floor(PROBE_BOX.y + HERO.h); r >= Math.floor(PROBE_BOX.y - 0.05); r--)
    if (tileAt(s, c, r) === TILE.HAZARD) return r + 1;
  return PROBE_BOX.y;
}

/**
 * What a landing after a drop of `fall` tiles, `n` steps from now, costs (QA-11, as
 * world.js hurt()): nothing up to FLIGHT.hurt, in « Détendu » (no heart is ever lost) or
 * while the hero still blinks from a blow then; the last heart, the game.
 * @param {Sim} s @param {number} fall @param {number} n
 * @returns {LandingCost}
 */
function cost(s, fall, n) {
  if (fall <= FLIGHT.hurt || s.assist) return 'safe';
  const hero = s.hero;
  if (hero.invuln - n * DT > 1e-9) return 'safe';
  return hero.hearts <= 1 ? 'lethal' : 'heart';
}

/**
 * Whether this answer is worth telling: a death, or a landing more than LANDING.show
 * tiles below the feet (the rule of the landing mark removed by UX-1; still read by the
 * deaths' witness, tests/kit/witness.js, and tests/landing.test.js).
 * @param {typeof LANDED} p
 */
export const markShown = (p) =>
  p.cost === 'lethal' || (p.cost !== 'none' && p.kind !== 'ledge' && p.drop > LANDING.show);
