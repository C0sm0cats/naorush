import { ROOM_W } from '../data/levels/index.js';
import { PATTERNS, hitBoss } from '../game/boss.js';
import { TILE, step, tileAt } from '../game/sim.js';

/**
 * Dev-only targeting: direct links and frame-by-frame stepping (IN-0).
 *
 * `?stage=4&room=3&hero=c&boss=2&freeze=1&assist=1` opens a stage with a hero, drops
 * them at the start of a room (or straight into the boss fight at a phase), skips the
 * dialogues and can hold the simulation still; `__nao.frame(n)` then steps it by hand.
 * Rooms are counted from 0, like `level.rooms`.
 *
 * The helpers that only touch the simulation (`placeAt`, `setBossPhase`, `snapshot`,
 * `restore`…) are pure and shared with the Node kit (`tests/kit/`). `main.js` imports
 * this module only behind `import.meta.env.DEV`, so none of it reaches a production build.
 *
 * @typedef {import('../game/sim.js').Sim} Sim
 * @typedef {import('../game/sim.js').Input} Input
 * @typedef {import('../game/sim.js').SimEvent} SimEvent
 * @typedef {import('../game/sim.js').HeroId} HeroId
 *
 * @typedef {Object} DevLink
 * @property {number} stage Index in `LEVELS`.
 * @property {number} [room] Room index (0-based).
 * @property {HeroId} [hero]
 * @property {number} [boss] Boss phase to start the fight at (1 to 3).
 * @property {boolean} freeze Hold the simulation once there.
 * @property {boolean} assist Relaxed mode (no heart lost).
 *
 * @typedef {Object} DevHook What `main.js` hands over (its `__nao` object).
 * @property {Sim} sim
 * @property {string} screen
 * @property {{state: () => Input}} input
 * @property {{snap: (x: number, y: number) => void}} camera
 * @property {(i: number) => void} stage Starts a stage (title card, dialogue, play).
 * @property {number} [stageIndex] The stage being played, however it was started (the
 *   menu's Play, Continue, Next or a chapter): what `link()` names.
 * @property {(hero: HeroId) => void} setHero Picks the hero for the next stage.
 * @property {(e: SimEvent) => void} onEvent The game's own event handler (sounds, HUD…).
 * @property {{hold: boolean}} dev The main loop steps nothing while `hold` is set.
 */

/** Hero letters of a link (`k`, `c`) and full names. @type {Record<string, HeroId>} */
export const HERO_KEYS = { k: 'kevin', c: 'charline', kevin: 'kevin', charline: 'charline' };

/** Room of a tile column. @param {number} x */
export const roomOf = (x) => Math.floor(x / ROOM_W);

/**
 * Reads a direct link from a query string; `null` without a `stage`.
 * @param {string} search `location.search`
 * @returns {DevLink | null}
 */
export function parseDevLink(search) {
  const p = new URLSearchParams(search);
  /** @param {string} k */
  const int = (k) => {
    const v = p.get(k);
    return v === null || v === '' || !Number.isInteger(Number(v)) ? undefined : Number(v);
  };
  const stage = int('stage');
  if (stage === undefined) return null;
  /** @param {string} k */
  const on = (k) => p.has(k) && p.get(k) !== '0';
  return {
    stage,
    room: int('room'),
    hero: HERO_KEYS[p.get('hero') ?? ''],
    boss: int('boss'),
    freeze: on('freeze'),
    assist: on('assist'),
  };
}

/**
 * The query string of a direct link (the inverse of {@link parseDevLink}).
 * @param {Partial<DevLink>} o
 */
export function devLink(o) {
  /** @type {string[]} */
  const parts = [`stage=${o.stage ?? 0}`];
  if (o.room !== undefined) parts.push(`room=${o.room}`);
  if (o.hero) parts.push(`hero=${o.hero[0]}`);
  if (o.boss !== undefined) parts.push(`boss=${o.boss}`);
  if (o.freeze) parts.push('freeze=1');
  if (o.assist) parts.push('assist=1');
  return `?${parts.join('&')}`;
}

/** Can the hero stand with the feet on row `r` of column `c`? @param {Sim} s @param {number} c @param {number} r */
function standable(s, c, r) {
  const under = tileAt(s, c, r - 1);
  return (
    r >= 1 &&
    (under === TILE.SOLID || under === TILE.CRATE) &&
    tileAt(s, c, r) === TILE.EMPTY &&
    tileAt(s, c, r + 1) === TILE.EMPTY
  );
}

/**
 * The first floor spot from the left of a room (lowest free row of the first column
 * that has one), never on loose floor or cables.
 * @param {Sim} s @param {number} room
 * @returns {{x: number, y: number} | null}
 */
export function spotIn(s, room) {
  const x0 = room * ROOM_W;
  for (let c = Math.max(1, x0 + 1); c < Math.min(s.w - 1, x0 + ROOM_W - 1); c++)
    for (let r = 1; r < s.h - 1; r++) if (standable(s, c, r)) return { x: c + 0.2, y: r };
  return null;
}

/**
 * Drops the hero, standing and still, at the start of a room (or at `at`), with what
 * lies behind done: badge reader, badges, key, boss. Respawns come back here.
 * @param {Sim} s @param {number} room
 * @param {{x?: number, y?: number}} [at] Explicit spot (the room is then only for the progress).
 * @returns {{x: number, y: number}} Where the hero now stands.
 */
export function placeAt(s, room, at = {}) {
  const x0 = room * ROOM_W;
  if (!Number.isInteger(room) || x0 < 0 || x0 >= s.w)
    throw new RangeError(`no room ${room} (${Math.ceil(s.w / ROOM_W)} rooms)`);
  /** @type {{x: number, y: number} | null} */
  let spot = null;
  if (at.x !== undefined) {
    const c = Math.floor(at.x);
    let y = at.y;
    for (let r = 1; y === undefined && r < s.h - 1; r++) if (standable(s, c, r)) y = r;
    spot = y === undefined ? null : { x: at.x, y };
  } else spot = spotIn(s, room);
  if (!spot) throw new Error(`no floor to stand on in room ${room}`);
  for (const t of s.things) {
    if (t.x >= Math.min(x0, spot.x)) continue;
    if (t.kind === 'reader' && t.state !== 'on') {
      t.state = 'on';
      s.doorOpen = true;
    }
    if (t.kind === 'checkpoint') t.state = 'on';
    if (t.kind === 'key' && t.alive) {
      t.alive = false;
      s.hasKey = true;
      for (const b of s.things)
        if (b.kind === 'bottle' && b.state === 'waiting') b.state = 'rolling';
    }
  }
  if (s.boss && s.boss.arena[1] < x0 && !s.bossDone) {
    s.bossDone = true;
    for (const b of s.things)
      if (b.kind === 'boss') Object.assign(b, { hp: 0, state: 'convinced' });
  }
  Object.assign(s.hero, {
    x: spot.x,
    y: spot.y,
    vx: 0,
    vy: 0,
    state: 'ground',
    stateTime: 0,
    coyote: 0,
    buffer: 0,
    fallFrom: spot.y,
    invuln: 0,
    wet: false,
    slip: false,
    spring: false,
  });
  s.onLift = null;
  s.checkpoint = { x: spot.x, y: spot.y };
  return spot;
}

/**
 * Starts the boss fight and moves it on to `phase` (1 to the boss's last), the way a
 * hero would: in the arena, then CRs landed during his consults. The hero is left
 * standing in the arena, between the risers.
 * @param {Sim} s @param {number} phase
 * @returns {SimEvent[]} The events this produced (`bossStart`, `bossPhase`…), for the game to play.
 */
export function setBossPhase(s, phase) {
  const b = s.things.find((t) => t.kind === 'boss');
  if (!b || !s.boss) throw new Error('this stage has no boss');
  const last = PATTERNS[s.boss.id].phases.length + 1;
  if (!Number.isInteger(phase) || phase < 1 || phase > last)
    throw new RangeError(`phase ${phase} out of 1..${last}`);
  /** @type {SimEvent[]} */
  const events = [];
  const idle = { left: false, right: false, up: false, down: false, jump: false, fire: false };
  if (!s.bossActive) {
    const x = s.boss.arena[0] + 6.2;
    placeAt(s, roomOf(x), { x });
  }
  // The gate closes and the director steps out of his idle pose.
  for (let i = 0; i < 120 && (!s.bossActive || b.state === 'idle'); i++) {
    step(s, idle);
    events.push(...s.events);
  }
  if (!s.bossActive) throw new Error('the boss fight did not start');
  while ((b.phase ?? 1) < phase) {
    s.events.length = 0;
    b.state = 'consult';
    hitBoss(s, b);
    events.push(...s.events);
  }
  return events;
}

/**
 * A deep copy of the whole simulation (the solver does the same).
 * @param {Sim} s
 * @returns {Sim}
 */
export const snapshot = (s) => structuredClone(s);

/**
 * Puts a simulation back to a snapshot, in place (the game keeps its `sim` object).
 * @param {Sim} s @param {Sim} snap
 */
export function restore(s, snap) {
  const copy = structuredClone(snap);
  for (const k of /** @type {Array<keyof Sim>} */ (Object.keys(copy)))
    /** @type {Record<string, unknown>} */ (s)[k] = copy[k];
  return s;
}

/**
 * Waits for a condition, checked every 50 ms.
 * @param {() => boolean} test @param {number} [ms]
 * @returns {Promise<void>}
 */
const until = (test, ms = 120000) =>
  new Promise((done, fail) => {
    const end = performance.now() + ms;
    const tick = () =>
      test()
        ? done()
        : performance.now() > end
          ? fail(new Error('devlinks: timed out'))
          : setTimeout(tick, 50);
    tick();
  });

/** Waits for `n` animation frames (the game's loop runs once in each). @param {number} n */
const frames = async (n) => {
  for (let i = 0; i < n; i++) await new Promise((done) => requestAnimationFrame(() => done(0)));
};

/** Clicks through any dialogue until play. @param {DevHook} nao */
const skipTalk = async (nao) => {
  await until(() => {
    if (nao.screen === 'talk') document.getElementById('talk')?.click();
    return nao.screen === 'play';
  });
};

/**
 * Adds the dev tools to the hook and follows the page's direct link, if any.
 * `document.body.dataset.devlink` becomes `ready` once there (or `failed`).
 * @param {DevHook} nao @param {string} search `location.search`
 */
export function installDevLinks(nao, search) {
  /** @param {SimEvent[]} events */
  const play = (events) => {
    for (const e of events) nao.onEvent(e);
  };
  const snap = () => nao.camera.snap(nao.sim.hero.x, nao.sim.hero.y + 1);
  // The stage started last through the hook, for `link()` when the game does not say
  // which one it plays (`stageIndex`): the menu starts stages without the hook (RV-10).
  let stage = 0;
  const start = nao.stage;
  nao.stage = (i) => {
    stage = i;
    start(i);
  };
  const playing = () => (Number.isInteger(nao.stageIndex) ? Number(nao.stageIndex) : stage);
  Object.assign(nao, {
    /** Holds the simulation still (`false` lets it run again). @param {boolean} [on] */
    freeze: (on = true) => {
      nao.dev.hold = on;
    },
    /**
     * Steps `n` frames with the keys held right now, holding the game still after.
     * @param {number} [n] @returns {number} The simulation time.
     */
    frame: (n = 1) => {
      nao.dev.hold = true;
      for (let i = 0; i < n; i++) {
        step(nao.sim, nao.input.state());
        play(nao.sim.events);
      }
      return nao.sim.time;
    },
    /** @param {number} r */
    room: (r) => {
      const at = placeAt(nao.sim, r);
      snap();
      return at;
    },
    /** @param {number} p */
    phase: (p) => {
      play(setBossPhase(nao.sim, p));
      snap();
    },
    snapshot: () => snapshot(nao.sim),
    /** @param {Sim} s */
    restore: (s) => restore(nao.sim, s),
    /** The direct link to where the hero stands now. */
    link: () => {
      const s = nao.sim;
      const stage = playing();
      const b = s.bossActive && !s.bossDone ? s.things.find((t) => t.kind === 'boss') : undefined;
      return b
        ? devLink({ stage, hero: s.heroId, boss: b.phase ?? 1, freeze: true })
        : devLink({ stage, room: roomOf(s.hero.x), hero: s.heroId, freeze: true });
    },
  });
  const link = parseDevLink(search);
  if (!link) return;
  const go = async () => {
    await until(() => nao.screen === 'title', 180000);
    if (link.hero) nao.setHero(link.hero);
    nao.stage(link.stage);
    await skipTalk(nao);
    if (link.assist) nao.sim.assist = true;
    if (link.boss !== undefined) play(setBossPhase(nao.sim, link.boss));
    else if (link.room !== undefined) placeAt(nao.sim, link.room);
    snap();
    // A boss fight opens on its own dialogue.
    // The game picks its events up on its next frame (a boss fight opens on a dialogue).
    await frames(3);
    await skipTalk(nao);
    await frames(3);
    await skipTalk(nao);
    if (link.freeze) nao.dev.hold = true;
    document.body.dataset.devlink = 'ready';
  };
  go().catch((e) => {
    document.body.dataset.devlink = 'failed';
    console.warn('devlinks:', e);
  });
}
