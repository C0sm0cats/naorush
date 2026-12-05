import { BOSS_DEBRIS, resetBoss, stepBoss, stepHazard } from './boss.js';
import {
  stepColleague,
  stepCr,
  stepIntern,
  stepInvite,
  stepKpi,
  stepVacuum,
  stepVisio,
  stepWave,
} from './enemies.js';
import {
  HARDCORE_TRAPS,
  PERIOD,
  WET,
  sinceSpray,
  stepBeamer,
  stepBottle,
  stepChair,
  stepDrawer,
  stepLoose,
  stepPanel,
  stepPaper,
  stepPrinter,
  stepSprinkler,
  weigh,
  wetUnder,
} from './traps.js';
import {
  DT,
  GRAVITY,
  HERO,
  HERO_STATS,
  TILE,
  blocked,
  dropAhead as dropPast,
  emit,
  hurt,
  inCables,
  make,
  solid,
  standsIn,
  tileAt,
  touches,
} from './world.js';

export { DT, HERO, HERO_STATS, TILE, tileAt };

/**
 * GP-11: loose slabs this far (tiles) ahead of the middle of the hero, or under the
 * feet, are looked through for what waits under them.
 */
const SLAB_NEAR = 1.5;
/** As world.js DROP_DEEP and DROP_VOID (dropAhead). */
const SLAB_DEEP = 4;
const SLAB_VOID = 5;

/**
 * What lies under the loose slabs the hero stands on, hops over or walks towards (GP-11): live
 * cables (their middle), the void (SLAB_VOID tiles down), a floor more than SLAB_DEEP
 * down, or null. A slab gives way under the feet: what it covers is the drop.
 * @param {Sim} s
 * @returns {number | null}
 */
export function slabDrop(s) {
  const hero = s.hero;
  if (hero.state !== 'ground' && hero.state !== 'air') return null;
  const top = Math.floor(hero.y - 0.01);
  const mid = hero.x + HERO.w / 2;
  const a = Math.floor(Math.min(hero.x, mid + hero.facing * SLAB_NEAR));
  const b = Math.floor(Math.max(hero.x + HERO.w, mid + hero.facing * SLAB_NEAR));
  let best = null;
  for (let c = Math.max(0, a); c <= Math.min(s.w - 1, b); c++) {
    // The first thing under the feet (in the air too: a hop on a slab that gives way).
    let r0 = top;
    while (r0 >= 0 && r0 > top - SLAB_DEEP && tileAt(s, c, r0) === TILE.EMPTY) r0--;
    if (tileAt(s, c, r0) !== TILE.LOOSE) continue;
    let r = r0 - 1;
    while (r >= 0 && (tileAt(s, c, r) === TILE.LOOSE || !solid(s, c, r))) {
      if (tileAt(s, c, r) === TILE.HAZARD) break;
      r--;
    }
    const bottom =
      r < 0
        ? s.open
          ? Math.max(-1, hero.y - SLAB_VOID)
          : null
        : tileAt(s, c, r) === TILE.HAZARD
          ? r + 0.5
          : hero.y - (r + 1) > SLAB_DEEP
            ? r + 1
            : null;
    if (bottom !== null && (best === null || bottom < best)) best = bottom;
  }
  return best;
}

/**
 * Where the camera should look before a jump (world.js dropAhead, GP-6), or under the
 * loose slabs at hand (GP-11), the lower of the two; null when nothing needs showing.
 * @param {Sim} s
 * @returns {number | null}
 */
export function dropAhead(s) {
  const drop = dropPast(s);
  const slab = slabDrop(s);
  return drop === null ? slab : slab === null ? drop : Math.min(drop, slab);
}

/**
 * Deterministic platforming simulation, Prince of Persia / Rick Dangerous style:
 * weighty runs, ledge grabs and climbs, telegraphed traps, office enemies and
 * boss duels. Traps live in traps.js, enemies and CRs in enemies.js, bosses in boss.js.
 *
 * @typedef {import('./world.js').Hero} Hero
 * @typedef {import('./world.js').Thing} Thing
 * @typedef {import('./world.js').Input} Input
 * @typedef {import('./world.js').SimEvent} SimEvent
 * @typedef {import('./world.js').LevelDef} LevelDef
 * @typedef {import('./world.js').HeroId} HeroId
 */

export const MAX_FALL = 22;
/** Grace after running off an edge during which a jump still counts. */
const COYOTE = 0.1;
/** A jump pressed this early before landing (or grabbing) is kept. */
const BUFFER = 0.13;
/** Clipping a ledge by less than this with the feet steps onto it. */
export const LIP = 0.25;
/**
 * GP-9: a deck this far above the feet, met from the side while walking (or in coyote time),
 * is stepped onto: near the rest it docks at, it still reads as level with the ledge.
 */
const DECK_STEP = 0.5;
/** Turning around on the ground bites harder than speeding up (full reverse in ≤ 0.20 s). */
const SKID = 2.6;
export const HURT_FALL = 6.5;
/** Seconds the hero stays down after a death: the fall onto the back reads, then straight back. */
const DEATH_PAUSE = 0.85;
/** After a trapdoor gives way, the hero still reads as standing for a frame or two. */
const TRAP_GRACE = 0.1;
/** Shortest hang before a held up or jump pulls the hero up (the grab still reads). */
const HANG_MIN = 0.04;
/** Apex hang: near the top of a held jump, gravity eases off for a beat of control. */
export const APEX_BAND = 1.6;
export const APEX_GRAVITY = 0.55;
/** Holding up or down this long, standing still, makes the camera look that way. */
export const PEEK_DELAY = 0.45;
// « Sans filet »: periodic traps and fuses run HARDCORE_TRAPS× faster (defined in traps.js).
export { HARDCORE_TRAPS };
/** Traps whose own timers (fuses, wind-ups) speed up in « Sans filet ». */
const FUSED = new Set(['loose', 'panel', 'chair']);
/** Traps on a fixed cycle (see PERIOD). */
const CYCLES = /** @type {Record<string, number>} */ (PERIOD);

/** Map characters drawn as solid blocks (with their own look). */
const SOLID_STYLES = '#MBVHQY';

/**
 * @param {LevelDef} def
 * @param {HeroId} heroId
 */
export function createSim(def, heroId) {
  const h = def.map.length;
  const w = def.map[0].length;
  const tiles = new Uint8Array(w * h);
  /** @type {Thing[]} */
  const things = [];
  let start = { x: 2, y: 3 };
  /** @param {Thing['kind']} kind @param {number} x @param {number} y @param {Partial<Thing>} [extra] */
  const thing = (kind, x, y, extra = {}) => things.push(make(kind, x, y, extra));
  /** @param {number} c @param {number} r */
  const at = (c, r) => (c < 0 || c >= w || r < 0 || r >= h ? '#' : def.map[h - 1 - r][c]);
  for (let row = 0; row < h; row++)
    for (let col = 0; col < w; col++) {
      const c = def.map[row][col];
      const y = h - 1 - row;
      const i = col + y * w;
      if (SOLID_STYLES.includes(c)) tiles[i] = TILE.SOLID;
      else if (c === '-' || c === 'L') {
        tiles[i] = TILE.LOOSE;
        thing('loose', col, y, { hidden: c === 'L', y0: y });
      } else if (c === '^') tiles[i] = TILE.HAZARD;
      else if (c === 'D') tiles[i] = TILE.DOOR;
      else if (c === 'G') tiles[i] = TILE.GATE;
      else if (c === 'A') {
        tiles[i] = TILE.CRATE;
        thing('crate', col, y);
      } else if (c === 'X' && def.boss)
        thing('boss', col + 0.5, y, {
          hp: def.boss.hp,
          home: col + 0.5,
          y0: y,
          phase: 1,
          step: -1,
        });
      else if (c === 'S') start = { x: col + 0.2, y };
      else if (c === '*') thing('secret', col + 0.5, y);
      else if (c === 'k') thing('switch', col + 0.5, y);
      else if (c === 'T') thing('concert', col + 0.5, y + 0.5);
      else if (c === 'J')
        thing('beamer', col + 0.5, y, { dir: -1, phase: (col * 0.41) % PERIOD.beamer });
      else if (c === '$') thing('ticket', col + 0.5, y + 0.5);
      else if (c === 'C') thing('checkpoint', col + 0.5, y);
      else if (c === 'p') thing('reader', col + 0.5, y);
      else if (c === 'K') thing('key', col + 0.5, y + 0.5);
      else if (c === 'E') thing('exit', col + 0.5, y);
      else if (c === 'F') thing('panel', col, y, { state: 'armed', y0: y });
      else if (c === 'O') thing('panel', col, y, { state: 'armed', variant: 'binders', y0: y });
      else if (c === 'R')
        thing('bottle', col + 0.5, y, { state: 'waiting', home: col + 0.5, y0: y });
      else if (c === 'a') thing('ammo', col + 0.5, y + 0.45);
      else if (c === 'h') thing('cup', col + 0.5, y + 0.3);
      else if (c === 'n')
        thing('colleague', col + 0.5, y, { vx: 1.4, state: 'walk', home: col + 0.5, y0: y });
      else if (c === 'i')
        thing('intern', col + 0.5, y, { vx: 2.2, state: 'walk', home: col + 0.5, y0: y });
      else if (c === 'v')
        thing('vacuum', col + 0.5, y, { vx: 3, state: 'walk', home: col + 0.5, y0: y });
      else if (c === 'z') thing('visio', col + 0.5, y, { dir: -1, home: col + 0.5, y0: y });
      else if (c === 'c') thing('chair', col + 0.5, y, { home: col + 0.5, y0: y });
      else if (c === 'd') {
        // Slides out of the wall it is built into.
        const dir = SOLID_STYLES.includes(at(col - 1, y)) ? 1 : -1;
        thing('drawer', col + 0.5, y, { dir, phase: (col * 0.37) % PERIOD.drawer });
      } else if (c === '~' && at(col - 1, y) !== '~') {
        // A puddle on the floor below a run of '~' (IN1), its sign before it.
        let n = 1;
        while (at(col + n, y) === '~') n++;
        thing('puddle', col, y, { w: n, dir: -1 });
      } else if (c === 'w') {
        let r = y;
        while (r > 0 && !SOLID_STYLES.includes(at(col, r - 1))) r--;
        thing('sprinkler', col + 0.5, y, {
          y0: r,
          y1: y + 1,
          phase: (col * 0.53) % PERIOD.sprinkler,
        });
      } else if (c === 'P') {
        // Faces the longer stretch of open floor (archive boxes close it off too:
        // a printer never wastes its paper on a stack of boxes).
        /** @param {number} d */
        const run = (d) => {
          let n = 0;
          while (n < 12 && !`${SOLID_STYLES}A`.includes(at(col + d * (n + 1), y))) n++;
          return n;
        };
        thing('printer', col + 0.5, y, {
          dir: run(1) >= run(-1) ? 1 : -1,
          phase: (col * 0.29) % PERIOD.printer,
        });
      }
    }
  for (const l of def.lifts ?? [])
    thing('lift', l.x, l.y, { y0: l.y, y1: l.top, w: l.w ?? 2, home: l.period ?? 5, dy: 0 });
  const stats = HERO_STATS[heroId];
  /** @type {Hero} */
  const hero = {
    x: start.x,
    y: start.y,
    vx: 0,
    vy: 0,
    facing: 1,
    state: 'ground',
    stateTime: 0,
    coyote: 0,
    buffer: 0,
    airJumps: stats.airJumps,
    fallFrom: start.y,
    hearts: stats.hearts,
    invuln: 0,
    ledge: { x: 0, y: 0 },
    run: 0,
    lookT: 0,
    peek: 0,
    wet: false,
    slip: false,
    spring: false,
  };
  return {
    heroId,
    w,
    h,
    open: Boolean(def.open),
    boss: def.boss ?? null,
    bossActive: false,
    bossDone: false,
    /** Lift the hero stands on, if any. */
    onLift: /** @type {Thing | null} */ (null),
    /**
     * When a hidden trapdoor gave way under the hero (-1: none since they last stood
     * on something): a fall into the void after it is named after the trapdoor.
     */
    trapFall: -1,
    tiles,
    things,
    hero,
    stats,
    checkpoint: { ...start },
    tickets: 0,
    secrets: 0,
    /** Hidden spots: one for each hero's strength. */
    secretTotal: things.filter((t) => t.kind === 'secret').length,
    ammo: stats.ammo,
    fireHeld: false,
    hasKey: false,
    // Levels without a badge reader have nothing to unlock.
    doorOpen: !things.some((t) => t.kind === 'reader'),
    won: false,
    time: 0,
    deaths: 0,
    gameOver: false,
    /** Relaxed mode: obstacles knock you back but cost no heart. */
    assist: false,
    /** Heart capacity (the daily challenge can lower it). */
    maxHearts: stats.hearts,
    /** « Sans filet »: one heart, no coffee, faster traps (see {@link setHardcore}). */
    hardcore: false,
    jumpHeld: false,
    /**
     * Keys held on the last step (RV-19, RV-21, QA-12): the landing probe follows the
     * flight with them, as step() does, never guessing them from the hero's speed.
     */
    dirHeld: 0,
    downHeld: false,
    /** @type {SimEvent[]} */
    events: [],
  };
}

/** @typedef {ReturnType<typeof createSim>} Sim */

/**
 * « Sans filet »: one heart, the coffee cups are gone and traps run
 * {@link HARDCORE_TRAPS}× faster (bosses shorten their PRIMO consults on `s.hardcore`).
 * Call right after {@link createSim}; deterministic like the rest.
 * @param {Sim} s
 */
export function setHardcore(s) {
  s.hardcore = true;
  s.hero.hearts = s.maxHearts = 1;
  for (const t of s.things) if (t.kind === 'cup') t.alive = false;
}

/** Things that walk on the floor (and can fall when it goes). */
const WALKERS = new Set(['colleague', 'intern', 'vacuum', 'visio']);

/** @param {Sim} s */
function respawn(s) {
  const hero = s.hero;
  Object.assign(hero, {
    x: s.checkpoint.x,
    y: s.checkpoint.y,
    vx: 0,
    vy: 0,
    state: 'ground',
    stateTime: 0,
    hearts: s.gameOver ? s.maxHearts : hero.hearts,
    invuln: 1.5,
    fallFrom: s.checkpoint.y,
    // A jump pressed while down is not kept for the badge (QA-4).
    buffer: 0,
    coyote: 0,
    wet: false,
    slip: false,
    spring: false,
  });
  // Rearm the traps so a retry plays the same way.
  for (const t of s.things) {
    if (t.kind === 'loose' && t.state !== 'idle') {
      t.state = 'idle';
      t.t = 0;
      // Back to its own row (a fallen tile has dropped out of the map by now).
      t.y = t.y0 ?? Math.round(t.y);
      t.vy = 0;
      s.tiles[t.x + t.y * s.w] = TILE.LOOSE;
    }
    if (t.kind === 'chair')
      Object.assign(t, {
        x: t.home ?? t.x,
        y: t.y0 ?? t.y,
        state: 'idle',
        t: 0,
        vx: 0,
        vy: 0,
        alive: true,
      });
    // Panels and binders hang back in place, like the slabs.
    if (t.kind === 'panel' && t.state !== 'armed')
      Object.assign(t, { y: t.y0 ?? t.y, state: 'armed', t: 0, vy: 0 });
    // Someone who fell with a slab is back at their post.
    if (WALKERS.has(t.kind) && !t.alive)
      Object.assign(t, { x: t.home ?? t.x, y: t.y0 ?? t.y, vy: 0, t: 0, alive: true });
    // Bottles go back on their shelf; with the key in hand, the chase starts over.
    if (t.kind === 'bottle')
      Object.assign(t, {
        x: t.home ?? t.x,
        y: t.y0 ?? t.y,
        vx: 0,
        vy: 0,
        state: s.hasKey ? 'rolling' : 'waiting',
      });
  }
  s.gameOver = false;
  s.onLift = null;
  s.trapFall = -1;
  // Never back without a single CR: a colleague in a call could block the way for good.
  s.ammo = Math.max(s.ammo, 1);
  // A lost boss fight starts over from the top.
  if (s.bossActive && !s.bossDone) {
    s.bossActive = false;
    for (const b of s.things) if (b.kind === 'boss') resetBoss(s, b);
  }
  s.things = s.things.filter(
    (t) => !BOSS_DEBRIS.has(t.kind) && t.kind !== 'invite' && t.kind !== 'paper',
  );
  emit(s, 'respawn', hero.x, hero.y);
}

/**
 * Looks for a ledge corner in front of the hands.
 * @param {Sim} s @param {Hero} hero
 */
function findLedge(s, hero) {
  const reach = s.stats.reach;
  const hand = hero.y + reach;
  const col = hero.facing > 0 ? Math.floor(hero.x + HERO.w + 0.2) : Math.floor(hero.x - 0.2);
  const gap = hero.facing > 0 ? col - (hero.x + HERO.w) : hero.x - (col + 1);
  if (gap > 0.35) return null;
  for (let r = Math.floor(hand) - 1; r <= Math.floor(hand) + 1; r++) {
    const top = r + 1;
    if (Math.abs(hand - top) > 0.55) continue;
    if (!solid(s, col, r) || solid(s, col, r + 1) || solid(s, col, r + 2)) continue;
    // Room to hang: the hero's own column must be clear at hang height.
    const hangY = top - reach;
    if (blocked(s, hero.x, hangY, HERO.w, HERO.h)) continue;
    return { x: hero.facing > 0 ? col : col + 1, y: top };
  }
  return null;
}

/** Column of the tile the hero hangs from. @param {Hero} hero */
const ledgeCol = (hero) => (hero.facing > 0 ? hero.ledge.x : hero.ledge.x - 1);

/** Is the tile the hero hangs from still there? @param {Sim} s @param {Hero} hero */
const ledgeHolds = (s, hero) => solid(s, ledgeCol(hero), hero.ledge.y - 1);

/**
 * Lands the hero at height `y`: a `land` (or a light `step`) event carrying the drop.
 * @param {Sim} s @param {Hero} hero @param {number} y
 * @returns {number} The drop in tiles from the top of the arc.
 */
function landed(s, hero, y) {
  const fall = Math.max(0, hero.fallFrom - y);
  s.events.push({
    type: fall > 2 ? 'land' : 'step',
    x: hero.x + HERO.w / 2,
    y,
    fall: Math.round(fall * 100) / 100,
  });
  return fall;
}

/**
 * Standing still and holding up or down for PEEK_DELAY: `hero.peek` asks the camera
 * to look that way (above a ledge, down a shaft), until the key is let go or the hero moves.
 * @param {Hero} hero @param {Input} input
 */
function lookAround(hero, input) {
  const still = hero.state === 'ground' && !input.left && !input.right && Math.abs(hero.vx) < 0.05;
  const look = still ? (input.up ? 1 : 0) - (input.down ? 1 : 0) : 0;
  const t = hero.lookT ?? 0;
  hero.lookT = look === 0 ? 0 : Math.sign(t) === look ? t + look * DT : look * DT;
  hero.peek = Math.abs(hero.lookT) >= PEEK_DELAY ? look : 0;
}

/**
 * Wet floor under the feet (IN1): a `puddle` event as they first touch it, a `slip`
 * as a braking or turning hero starts to slide on it (`hero.slip` while it lasts).
 * @param {Sim} s @param {Hero} hero @param {number} dir Held direction (-1, 0, 1).
 */
function footing(s, hero, dir) {
  const wet = Boolean(wetUnder(s));
  const x = hero.x + HERO.w / 2;
  if (wet && !hero.wet) emit(s, 'puddle', x, hero.y);
  hero.wet = wet;
  const sliding = wet && Math.abs(hero.vx) > (hero.slip ? 0.5 : WET.slip) && dir * hero.vx <= 0;
  if (sliding && !hero.slip) emit(s, 'slip', x, hero.y);
  hero.slip = sliding;
}

/**
 * @param {Sim} s
 * @param {Input} input
 */
export function step(s, input) {
  s.events.length = 0;
  s.time += DT;
  const hero = s.hero;
  const st = s.stats;
  hero.stateTime += DT;
  hero.invuln = Math.max(0, hero.invuln - DT);
  const pressed = input.jump && !s.jumpHeld;
  s.jumpHeld = input.jump;
  s.dirHeld = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  s.downHeld = Boolean(input.down);
  if (pressed) hero.buffer = BUFFER;
  else hero.buffer = Math.max(0, hero.buffer - DT);
  lookAround(hero, input);

  if (hero.state === 'dead') {
    if (hero.stateTime > DEATH_PAUSE) respawn(s);
    stepThings(s);
    return;
  }

  // The ledge in the hands gave way (a loose slab): let go.
  if ((hero.state === 'hang' || hero.state === 'climb') && !ledgeHolds(s, hero)) {
    hero.state = 'air';
    hero.stateTime = 0;
    hero.fallFrom = hero.y;
    hero.vx = hero.vy = 0;
  }

  if (hero.state === 'hang') {
    hero.vx = hero.vy = 0;
    // Hanging weighs on the ledge like standing on it.
    weigh(s, ledgeCol(hero), hero.ledge.y - 1);
    if (input.down) {
      hero.state = 'air';
      hero.fallFrom = hero.y;
      hero.x -= hero.facing * 0.08;
    } else if ((hero.buffer > 0 || input.up) && hero.stateTime > HANG_MIN) {
      // A jump pressed just as the hands close is remembered: it climbs.
      hero.buffer = 0;
      hero.state = 'climb';
      hero.stateTime = 0;
      emit(s, 'climb', hero.ledge.x, hero.ledge.y);
    }
    stepThings(s);
    return;
  }

  if (hero.state === 'climb') {
    // A jump pressed during the pull-up is kept and fires as the feet land.
    if (hero.buffer > 0) hero.buffer = BUFFER;
    const k = Math.min(1, hero.stateTime / st.climb);
    if (k >= 1) {
      hero.x = hero.facing > 0 ? hero.ledge.x + 0.05 : hero.ledge.x - HERO.w - 0.05;
      hero.y = hero.ledge.y;
      hero.state = 'ground';
      hero.stateTime = 0;
      hero.fallFrom = hero.y;
    }
    stepThings(s);
    return;
  }

  // Throw a CR: limited stock, refilled by ramettes of paper.
  const fire = Boolean(input.fire) && !s.fireHeld;
  s.fireHeld = Boolean(input.fire);
  if (fire && s.ammo > 0) {
    s.ammo--;
    s.things.push({
      kind: 'cr',
      x: hero.x + HERO.w / 2 + hero.facing * 0.4,
      y: hero.y + 1.05,
      vx: hero.facing * st.shot,
      vy: 0,
      state: 'fly',
      t: 0,
      alive: true,
    });
    emit(s, 'throw', hero.x + HERO.w / 2, hero.y + 1.05);
  } else if (fire) emit(s, 'empty', hero.x + HERO.w / 2, hero.y + 1.4);

  // Horizontal control with momentum. Wet floor (IN1) keeps little grip: slow to
  // get going, slow to stop, and no extra bite when turning.
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (dir) hero.facing = dir;
  const target = dir * st.run;
  const turning = dir !== 0 && hero.vx * dir < 0;
  const wet = Boolean(wetUnder(s));
  const accel =
    hero.state === 'ground'
      ? wet
        ? st.accel * WET.grip
        : st.accel * (turning ? SKID : 1)
      : st.accel * (turning ? 0.8 : 0.6);
  if (hero.vx < target) hero.vx = Math.min(target, hero.vx + accel * DT);
  else if (hero.vx > target) hero.vx = Math.max(target, hero.vx - accel * DT);

  if (hero.state === 'ground') {
    hero.coyote = COYOTE;
    hero.airJumps = st.airJumps;
  } else hero.coyote = Math.max(0, hero.coyote - DT);

  if (hero.buffer > 0) {
    if (hero.coyote > 0) {
      hero.vy = st.jump;
      hero.state = 'air';
      hero.coyote = 0;
      hero.buffer = 0;
      hero.fallFrom = hero.y;
      emit(s, 'jump', hero.x + HERO.w / 2, hero.y);
    } else if (
      hero.airJumps > 0 &&
      hero.state === 'air' &&
      // Shooting up off a springboard, a double jump would only slow the rise: kept for later.
      !(hero.spring && hero.vy > st.jump * 0.9)
    ) {
      hero.vy = st.jump * 0.9;
      hero.spring = false;
      hero.airJumps--;
      hero.buffer = 0;
      hero.fallFrom = hero.y;
      emit(s, 'airjump', hero.x + HERO.w / 2, hero.y);
    }
  }
  // Variable height: releasing early cuts the rise; holding it floats the apex a little.
  // A springboard launch (hero.spring) rises in full either way.
  if (hero.vy <= 0 || hero.state !== 'air') hero.spring = false;
  let g = hero.vy > 0 && !input.jump && !hero.spring ? GRAVITY * 2.1 : GRAVITY;
  if (input.jump && hero.state === 'air' && Math.abs(hero.vy) < APEX_BAND) g *= APEX_GRAVITY;
  hero.vy = Math.max(-MAX_FALL, hero.vy - g * DT);

  // Move X.
  const x0 = hero.x;
  const nx = hero.x + hero.vx * DT;
  const lip = Math.ceil(hero.y) - hero.y;
  if (!blocked(s, nx, hero.y, HERO.w, HERO.h)) {
    hero.x = nx;
    if (hero.state === 'ground') hero.run += Math.abs(hero.vx) * DT;
  } else if (
    // Ledge forgiveness: feet a hair under a ledge top, past the apex, step up onto it.
    hero.state === 'air' &&
    hero.vy <= 0 &&
    lip > 0 &&
    lip < LIP &&
    !blocked(s, nx, hero.y + lip, HERO.w, HERO.h)
  ) {
    hero.x = nx;
    hero.y += lip;
    hero.vy = 0;
  } else hero.vx = 0;

  // Move Y. Lifts are one-way platforms: you land on their top and ride them.
  let ny = hero.y + hero.vy * DT;
  if (s.onLift) {
    const l = s.onLift;
    if (hero.x + HERO.w < l.x || hero.x > l.x + (l.w ?? 2) || hero.vy > 0) {
      s.onLift = null;
      if (hero.vy <= 0) {
        hero.state = 'air';
        hero.fallFrom = hero.y;
      }
    } else {
      hero.y = l.y;
      hero.vy = 0;
      ny = hero.y;
      hero.state = 'ground';
    }
  } else if (hero.vy <= 0) {
    const walking = hero.state === 'ground' || hero.coyote > 0;
    for (const l of s.things) {
      if (l.kind !== 'lift') continue;
      const lw = l.w ?? 2;
      // Walked onto from the side this step (never a deck rising or sinking past the feet
      // of a hero already over it): a deck a little above the feet is stepped onto.
      const sideways = walking && (x0 + HERO.w <= l.x + 0.05 || x0 >= l.x + lw - 0.05);
      if (
        hero.x + HERO.w > l.x + 0.05 &&
        hero.x < l.x + lw - 0.05 &&
        // The lift moves after the hero: a deck that rose past the feet this step still catches them.
        hero.y >= l.y - Math.max(0, l.dy ?? 0) - (sideways ? DECK_STEP : 0.02) &&
        ny <= l.y &&
        // Never caught into a wall (a foot over the deck beside a rack).
        !blocked(s, hero.x, l.y, HERO.w, HERO.h)
      ) {
        if (hero.state !== 'ground') landed(s, hero, l.y);
        s.onLift = l;
        hero.y = ny = l.y;
        hero.vy = 0;
        hero.state = 'ground';
        hero.fallFrom = l.y;
        break;
      }
    }
  }
  if (s.onLift) {
    /* riding: vertical position handled by the lift */
  } else if (!blocked(s, hero.x, ny, HERO.w, HERO.h)) {
    hero.y = ny;
    if (hero.state === 'ground' && hero.vy < 0) {
      hero.state = 'air';
      hero.fallFrom = hero.y;
    }
  } else if (hero.vy < 0) {
    hero.y = Math.floor(ny) + 1;
    if (hero.state !== 'ground' && landed(s, hero, hero.y) > HURT_FALL) hurt(s, hero, 'fall');
    hero.vy = 0;
    if (/** @type {string} */ (hero.state) !== 'dead') hero.state = 'ground';
  } else {
    // Corner correction: clipping a ceiling edge by a little slides you past it.
    const nudge = [0.1, -0.1, 0.2, -0.2, 0.3, -0.3].find(
      (dx) => !blocked(s, hero.x + dx, ny, HERO.w, HERO.h),
    );
    if (nudge !== undefined) {
      hero.x += nudge;
      hero.y = ny;
    } else {
      // Head against the underside of the tile above, never inside it.
      hero.y = Math.floor(ny + HERO.h - 1e-6) - HERO.h - 1e-4;
      hero.vy = 0;
      emit(s, 'bonk', hero.x + HERO.w / 2, hero.y + HERO.h);
    }
  }
  if (hero.state === 'air') hero.fallFrom = Math.max(hero.fallFrom, hero.y);

  // Ledge grab while airborne and not rising fast.
  if (hero.state === 'air' && hero.vy < 3 && !input.down) {
    const ledge = findLedge(s, hero);
    if (ledge) {
      hero.state = 'hang';
      hero.stateTime = 0;
      hero.ledge = ledge;
      hero.y = ledge.y - s.stats.reach;
      hero.x = hero.facing > 0 ? ledge.x - HERO.w - 0.02 : ledge.x + 0.02;
      hero.vx = hero.vy = 0;
      hero.airJumps = st.airJumps;
      emit(s, 'grab', ledge.x, ledge.y);
    }
  }

  footing(s, hero, dir);

  // Standing on loose tiles starts their countdown.
  if (hero.state === 'ground') {
    const r = Math.round(hero.y) - 1;
    for (let c = Math.floor(hero.x); c <= Math.floor(hero.x + HERO.w); c++) weigh(s, c, r);
  }

  // Live cables against the hurt box (IN-15): a foot inside, the body against them or
  // the weight on them; a toe over the edge of a pit or a brushed shoulder does no harm.
  if (inCables(s, hero)) hurt(s, hero, 'cables');
  // Back on something firm: a later fall is no longer the trapdoor's doing.
  if (s.trapFall >= 0 && hero.state !== 'air' && s.time - s.trapFall > TRAP_GRACE) s.trapFall = -1;
  if (hero.y < -2) hurt(s, hero, s.trapFall >= 0 ? 'trapdoor' : 'void');
  // Entering a boss arena closes the gate behind you.
  if (
    s.boss &&
    !s.bossActive &&
    !s.bossDone &&
    hero.x > s.boss.arena[0] &&
    hero.state === 'ground'
  ) {
    s.bossActive = true;
    emit(s, 'bossStart', hero.x, hero.y);
  }

  stepThings(s);
}

/**
 * Did a hidden trapdoor just give way under the hero (standing on it, or hanging from
 * its edge)? Then {@link Sim.trapFall} remembers when.
 * @param {Sim} s
 */
function trapUnder(s) {
  const hero = s.hero;
  if (hero.state === 'dead') return;
  const hang = hero.state === 'hang' || hero.state === 'climb';
  const feet = hang ? hero.ledge.y : hero.y;
  for (const e of s.events) {
    if (e.type !== 'trapdoor' || Math.abs(feet - e.y) > 0.3) continue;
    const near = hang
      ? Math.abs(hero.ledge.x - e.x) <= 0.55
      : hero.x < e.x + 0.5 && hero.x + HERO.w > e.x - 0.5;
    if (near) s.trapFall = s.time;
  }
}

/** Pickups, switches and the dispatch to traps, enemies and bosses. @param {Sim} s */
function stepThings(s) {
  const hero = s.hero;
  const alive = hero.state !== 'dead';
  for (const t of s.things) {
    if (!t.alive) continue;
    t.t += s.hardcore && FUSED.has(t.kind) ? DT * HARDCORE_TRAPS : DT;
    // « Sans filet »: cycles run ahead (phase kept within one period).
    if (s.hardcore && t.kind in CYCLES)
      t.phase = ((t.phase ?? 0) + DT * (HARDCORE_TRAPS - 1)) % CYCLES[t.kind];
    switch (t.kind) {
      case 'ticket':
        if (alive && touches(hero, t, 0.35, 0.4)) {
          t.alive = false;
          s.tickets++;
          emit(s, 'ticket', t.x, t.y);
        }
        break;
      case 'checkpoint':
        if (t.state !== 'on' && standsIn(hero, t, 0.4, 2)) {
          t.state = 'on';
          s.checkpoint = { x: t.x - HERO.w / 2, y: t.y };
          emit(s, 'checkpoint', t.x, t.y + 1);
        }
        break;
      case 'reader':
        if (t.state !== 'on' && standsIn(hero, t, 0.5, 2)) {
          t.state = 'on';
          s.doorOpen = true;
          emit(s, 'door', t.x, t.y + 1);
        }
        break;
      case 'key':
        if (alive && touches(hero, t, 0.4, 0.6)) {
          t.alive = false;
          s.hasKey = true;
          emit(s, 'key', t.x, t.y);
          for (const b of s.things)
            if (b.kind === 'bottle' && b.state === 'waiting') b.state = 'rolling';
        }
        break;
      case 'exit':
        if (!s.won && s.hasKey && standsIn(hero, t, 0.5, 2)) {
          s.won = true;
          emit(s, 'win', t.x, t.y + 1);
        }
        break;
      case 'ammo':
      case 'cup':
        // Pickups inside a boss arena come back, so a fight can never run dry.
        if (t.state === 'gone') {
          if (t.t > 5) t.state = 'idle';
        } else if (alive && touches(hero, t, 0.4, 0.5)) {
          if (t.kind === 'cup' && hero.hearts >= s.maxHearts) break;
          const arena = s.boss && t.x > s.boss.arena[0];
          if (arena) Object.assign(t, { state: 'gone', t: 0 });
          else t.alive = false;
          if (t.kind === 'ammo') {
            s.ammo = Math.min(9, s.ammo + 3);
            emit(s, 'ammo', t.x, t.y);
          } else {
            hero.hearts++;
            emit(s, 'heart', t.x, t.y);
          }
        }
        break;
      case 'concert':
        // Concert tickets for Céline Dion: a side quest Kévin takes very seriously.
        if (alive && touches(hero, t, 0.4, 0.5)) {
          t.alive = false;
          emit(s, 'concert', t.x, t.y);
        }
        break;
      case 'switch':
        // The water shut-off valve: every sprinkler in the stage stops.
        if (t.state === 'idle' && alive && standsIn(hero, t, 0.5, 1.5)) {
          t.state = 'on';
          // The floor under them dries up from their last spray.
          for (const k of s.things)
            if (k.kind === 'sprinkler') Object.assign(k, { t: sinceSpray(s, k), state: 'dry' });
          emit(s, 'switch', t.x, t.y + 1);
        }
        break;
      case 'secret':
        if (t.state === 'idle' && alive && standsIn(hero, t, 0.6, 1.5)) {
          t.state = 'found';
          s.secrets++;
          emit(s, 'secret', t.x, t.y + 1);
        }
        break;
      case 'lift': {
        // Ping-pong between y0 and y1, easing at both ends.
        const k = 0.5 - 0.5 * Math.cos((s.time * 2 * Math.PI) / (t.home ?? 5));
        const ny = (t.y0 ?? t.y) + ((t.y1 ?? t.y) - (t.y0 ?? t.y)) * k;
        t.dy = ny - t.y;
        t.y = ny;
        if (s.onLift === t) {
          // A rider the deck would carry into a wall, a shelf or a ceiling steps off instead
          // (a foot left on the next ledge keeps them there).
          if (blocked(s, hero.x, t.y, HERO.w, HERO.h)) {
            s.onLift = null;
            hero.state = 'air';
            hero.fallFrom = hero.y;
          } else hero.y = t.y;
        }
        break;
      }
      case 'loose':
        stepLoose(s, t);
        break;
      case 'panel':
        stepPanel(s, t);
        break;
      case 'bottle':
        stepBottle(s, t);
        break;
      case 'chair':
        stepChair(s, t);
        break;
      case 'drawer':
        stepDrawer(s, t);
        break;
      case 'sprinkler':
        if (t.state !== 'dry') stepSprinkler(s, t);
        break;
      case 'printer':
        stepPrinter(s, t);
        break;
      case 'beamer':
        stepBeamer(s, t);
        break;
      case 'paper':
        stepPaper(s, t);
        break;
      case 'colleague':
        stepColleague(s, t);
        break;
      case 'intern':
        stepIntern(s, t);
        break;
      case 'vacuum':
        stepVacuum(s, t);
        break;
      case 'visio':
        stepVisio(s, t);
        break;
      case 'invite':
        stepInvite(s, t);
        break;
      case 'kpi':
        stepKpi(s, t);
        break;
      case 'wave':
        stepWave(s, t);
        break;
      case 'cr':
        stepCr(s, t);
        break;
      case 'boss':
        stepBoss(s, t);
        break;
      case 'rack':
      case 'zone':
        stepHazard(s, t);
        break;
      default:
        break;
    }
  }
  if (s.things.some((t) => !t.alive && TRANSIENT.has(t.kind)))
    s.things = s.things.filter((t) => t.alive || !TRANSIENT.has(t.kind));
  trapUnder(s);
}

/** Short-lived things removed from the list once spent. */
const TRANSIENT = new Set(['cr', 'kpi', 'wave', 'paper', 'invite', 'rack', 'zone']);
