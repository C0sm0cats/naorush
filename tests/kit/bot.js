import { ROOM_W } from '../../src/data/levels/index.js';
import { step } from '../../src/game/sim.js';
import { solve } from '../../src/game/solver.js';
import { IDLE, journal, roomOf } from './index.js';

/**
 * An imperfect player (IN-0): it follows the solver's path, but presses late (reaction
 * time) and holds every input a little too long or too short (timing jitter), from a
 * seeded random generator, so a run replays exactly. When it drifts off the path or
 * dies, it finds its way back to a point further along with a short search, and
 * replans the whole rest of the stage only when that fails.
 *
 * It stays imperfect (it still dies) but gets out of a bad plan (QA-2): a point of the
 * path counts as reached only with the same lift under the feet, the nearby lifts in
 * the same phase and the same crates and switches; past two failures at the same spot
 * (deaths, or drifting off there) it searches a new way past that spot from where it
 * stands, else a whole new plan; past `maxRetries` it gives up with the status `loop`. Game time (`maxTime`) and the
 * total search (`searchBudget`) are bounded, so no run goes on for ever.
 *
 * @typedef {import('../../src/game/sim.js').Sim} Sim
 * @typedef {import('../../src/game/sim.js').Thing} Thing
 * @typedef {import('../../src/game/sim.js').Input} Input
 * @typedef {import('./index.js').LogEntry} LogEntry
 * @typedef {import('./witness.js').Witnessed} Witnessed
 *
 * @typedef {Object} BotOptions
 * @property {number} [seed] Random seed (default 1).
 * @property {number} [reaction] Each jump or throw is pressed late by up to this (s, default 0.12).
 * @property {number} [jitter] Every held input lasts up to this many frames more or less (default 2).
 * @property {number} [maxTime] Gives up after this much game time (s, default 900): status `time`.
 * @property {number} [maxNodes] Search budget of a full plan (default 200 000; 500 000 is
 *   what `tests/level.test.js` gives boss stages).
 * @property {number} [duelSlip] In a duel, the share of inputs held with the reaction
 *   time and jitter above (default 0.005); the others are held as planned: the fight is
 *   learned by heart. Played sloppily throughout, Julien's fight is never won (QA-9: 13
 *   deaths in 400 s with half the jitter, every drift costing the dearest search); at
 *   0.005, three seeds out of three win in 1 to 124 s.
 * @property {number} [duelDrift] How far (tiles) the hero may drift from the plan in a
 *   duel before it replans (default 0.75, as anywhere: looser, a stale plan walks into
 *   the next attack).
 * @property {number} [bossNodes] Search budget of a full plan from the middle of a duel
 *   (default 500 000, the boss stages' budget): a duel only moves on with the fight, so
 *   off its path the bot replans from the current instant, whatever `maxNodes` (QA-9).
 * @property {number} [bossBudget] Nodes those duel searches may explore together, apart
 *   from `searchBudget` (default 2 × `bossNodes`).
 * @property {number} [repairNodes] Search budget to get back on the path (default 12 000).
 * @property {number} [maxReplans] Full searches allowed after the first (default 12).
 * @property {number} [maxRetries] Failures at one spot (since the last checkpoint) before
 *   the run ends as a `loop` (default 8).
 * @property {number} [searchBudget] Nodes all the searches of a run may explore together,
 *   the first plan included (default 4 × `maxNodes`); past it, a failure ends the run.
 * @property {number} [deadline] A safety net in real time (a `performance.now()` value):
 *   no search starts past it and the run stops with the status `time`. It makes a run
 *   depend on the machine; the budgets above are what keep runs reproducible.
 * @property {Input[]} [plan] A known winning input list from this start (skips the first search).
 * @property {Sim} [restart] A stretch's start (DF-11): after a death whose badge lies two
 *   rooms or more before it, the run goes on from there again (with its deaths and game time so
 *   far) rather than from the badge, rooms behind, where a stretch's budget never finds the
 *   way back (ST-7: the roof's Héliport, badge 66 tiles back, `stuck` every run).
 * @property {(s: Sim) => void} [onStep] Called after every step of the run (the witness of
 *   `./witness.js` follows the run with it); the searches' own steps are not reported.
 * @property {Goal} [goal] A stretch of the stage instead of all of it: the run is won once
 *   `done` (the solver's `goal`, for every full plan; a `plan` given has to reach it). A
 *   goal that is the exit itself (`exit`, the last stretch) is searched with the solver's
 *   own measure, which counts the badge reader, the boss and the key on the way (ST-6).
 *
 * @typedef {{x: number, y: number, done: (s: Sim) => boolean, exit?: boolean}} Goal
 *
 * @typedef {'won' | 'loop' | 'stuck' | 'time'} BotStatus `won` (the exit, or the `goal`); `loop`: it kept failing
 *   at the same spot; `stuck`: no way back to a path within the budgets; `time`: `maxTime` (or the `deadline`).
 *
 * @typedef {Object} BotRun
 * @property {boolean} won The exit (or the `goal`) reached.
 * @property {BotStatus} status
 * @property {number} time Game time at the end (s).
 * @property {number} deaths
 * @property {number} repairs Times it found its way back to the path.
 * @property {number} replans New plans: full searches (the first one included) and new ways
 *   past a spot where it kept failing.
 * @property {number} explored Nodes explored by all its searches.
 * @property {LogEntry[]} log
 */

/** Seeded generator (mulberry32), uniform in [0, 1). @param {number} seed */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {Sim} s */
const isDead = (s) => s.hero.state === 'dead';

/** @param {Input} i */
const keyOf = (i) => `${+i.left}${+i.right}${+i.up}${+i.down}${+i.jump}${+(i.fire ?? false)}`;

/**
 * Consecutive identical inputs, as runs.
 * @param {Input[]} inputs
 * @returns {Array<{input: Input, n: number}>}
 */
export function runsOf(inputs) {
  /** @type {Array<{input: Input, n: number}>} */
  const out = [];
  for (const input of inputs) {
    const last = out[out.length - 1];
    if (last && keyOf(last.input) === keyOf(input)) last.n++;
    else out.push({ input, n: 1 });
  }
  return out;
}

/** Things whose state the path depends on: broken crates, flipped switches. */
const STATEFUL = new Set(['crate', 'switch']);

/**
 * A lift's name that outlives its place in `s.things` (QA-9): things come and go there
 * (a duel's beams, slides and racks), so an index taken at one point of the plan may name
 * another thing, or nothing, later on. Lifts only move up and down: their column, home
 * height and variant name them.
 * @param {Thing} t
 */
export const liftKey = (t) => `${t.x},${t.y0 ?? t.y},${t.variant ?? ''}`;

/**
 * What has to match for two moments to be on the same stretch of the path: the stage's
 * locks, the crates and switches, and the lift the hero rides (by {@link liftKey}, `-`
 * for none).
 * @param {Sim} s
 */
export const progress = (s) =>
  `${+s.doorOpen}${+s.hasKey}${+s.bossActive}${+s.bossDone}` +
  s.things
    .filter((t) => STATEFUL.has(t.kind))
    .map((t) => (t.alive ? t.state[0] : 'x'))
    .join('') +
  `/${s.onLift ? liftKey(s.onLift) : '-'}`;

/** Longest wait for the lifts to come back in phase at a point of the path (frames: 25 s, the
 * Intercontrat's 4.5 s and 5.5 s lifts meet again in phase only after tens of seconds). */
const PHASE_WAIT = 25 * 60;

/** Lifts within this many tiles of the hero have to be in phase. */
const LIFT_NEAR = 7;

/**
 * Heights and directions of the lifts near the hero (`[]` without any), each by its
 * {@link liftKey}.
 * @param {Sim} s
 * @returns {Array<{key: string, y: number, up: boolean}>}
 */
export const liftsNear = (s) =>
  s.things.flatMap((t) =>
    t.kind === 'lift' && t.alive && Math.abs(t.x - s.hero.x) < LIFT_NEAR
      ? [{ key: liftKey(t), y: t.y, up: (t.dy ?? 0) >= 0 }]
      : [],
  );

/**
 * Whether the lifts near a point of the path stand where they stood then, within `tol`.
 * A lift gone since (a duel's riser taken away) is out of phase (QA-9).
 * @param {Sim} s @param {ReturnType<typeof liftsNear>} want @param {number} tol
 */
export const inPhase = (s, want, tol) =>
  want.every((l) => {
    const t = s.things.find((k) => k.kind === 'lift' && k.alive && liftKey(k) === l.key);
    return t !== undefined && Math.abs(t.y - l.y) < tol && (t.dy ?? 0) >= 0 === l.up;
  });

/**
 * A point of the path: where the hero stands, how, and what has to match there.
 * @param {Sim} s
 */
const pointOf = (s) => ({
  x: s.hero.x,
  y: s.hero.y,
  state: s.hero.state,
  progress: progress(s),
  lifts: liftsNear(s),
});

/**
 * Where the plan stands after each run.
 * @param {Sim} start @param {Array<{input: Input, n: number}>} runs
 */
function waypoints(start, runs) {
  const s = structuredClone(start);
  return runs.map((r) => {
    for (let k = 0; k < r.n; k++) step(s, r.input);
    return pointOf(s);
  });
}

/**
 * Plays a stage like an imperfect player. Mutates `s`.
 * @param {Sim} s A fresh simulation (or one placed somewhere with the kit).
 * @param {BotOptions} [o]
 * @returns {BotRun}
 */
export function bot(s, o = {}) {
  const random = rng(o.seed ?? 1);
  const reaction = Math.round((o.reaction ?? 0.12) * 60);
  const jitter = o.jitter ?? 2;
  const duelSlip = o.duelSlip ?? 0.005;
  const duelDrift = o.duelDrift ?? 0.75;
  const maxTime = s.time + (o.maxTime ?? 900);
  const maxNodes = o.maxNodes ?? 200000;
  const repairNodes = o.repairNodes ?? 12000;
  const maxReplans = o.maxReplans ?? 12;
  const maxRetries = o.maxRetries ?? 8;
  const searchBudget = o.searchBudget ?? 4 * maxNodes;
  const bossNodes = o.bossNodes ?? 500000;
  const bossBudget = o.bossBudget ?? 2 * bossNodes;
  const deadline = o.deadline ?? Infinity;
  /** Out of game time, or past the safety net in real time. */
  const late = () => s.time >= maxTime || performance.now() > deadline;
  const log = journal();
  const onStep = o.onStep;
  /** One step of the run itself, journaled and reported. @param {Input} input */
  const advance = (input) => {
    step(s, input);
    log.note(s);
    onStep?.(s);
  };
  let repairs = 0;
  let replans = 0;
  let explored = 0;
  let duelExplored = 0;
  /** Returns to a stretch's start (`restart`), and the game time they cost. */
  let restarts = 0;
  let spent = 0;
  /** In a fight that is not won yet: the plan can only be patched by a new one. */
  const duel = () => s.bossActive && !s.bossDone;
  const bossThing = s.things.find((t) => t.kind === 'boss');
  /** In the fight, or in its room before it: only a plan through the fight gets on. */
  const fight = () =>
    duel() || Boolean(bossThing && !s.bossDone && roomOf(s.hero.x) === roomOf(bossThing.x));
  /** @type {BotStatus | null} */
  let status = null;
  const goal = o.goal;
  let reached = false;
  /** Won the stage, or reached the stretch's end. */
  const won = () => s.won || reached;
  /** @param {number} n */
  const play = (n, /** @type {Input} */ input) => {
    for (let k = 0; k < n && !won() && s.hero.state !== 'dead' && s.time < maxTime; k++) {
      advance(input);
      if (goal?.done(s)) reached = true;
    }
  };
  /** A search within what is left of the run's budget. @param {Parameters<typeof solve>[1]} so */
  const search = (so = {}) => {
    // A duel's searches draw on their own budget (QA-9): the stretch's is sized for rooms.
    const inFight = fight();
    const left = inFight ? bossBudget - duelExplored : searchBudget - (explored - duelExplored);
    if (left <= 0 || late()) return null;
    const found = solve(s, { ...so, maxNodes: Math.min(so.maxNodes ?? maxNodes, left) });
    explored += found.explored;
    if (inFight) duelExplored += found.explored;
    return found;
  };

  /** A full plan from here; false when there is none within the budgets. */
  const replan = () => {
    if (replans > maxReplans) return false;
    replans++;
    // By a boss not beaten yet, from this very instant with the boss stages' budget, and
    // toward the exit rather than the stretch's goal (QA-9): a search toward a goal only
    // measures the distance to it, while the exit's measure counts the boss's hearts, the
    // only way through the fight. Its plan reaches the goal on the way (`play` stops there).
    // The same for the last stretch, whose goal is the exit (ST-6): a search toward the exit's
    // spot is blind to the key still to fetch (the COPIL's Escalier du toit, Kévin hanging
    // under the key's lift: 150 000 nodes for nothing, the solver's measure out in 104).
    const inFight = fight();
    const found = search({
      maxNodes: inFight ? Math.max(maxNodes, bossNodes) : maxNodes,
      goal: inFight || goal?.exit ? undefined : goal,
    });
    if (!found?.won) return false;
    adopt(found.inputs);
    return true;
  };
  /** @type {Array<{input: Input, n: number}>} */
  let runs = [];
  /** @type {ReturnType<typeof waypoints>} */
  let points = [];
  let next = 0;
  /** @param {Input[]} inputs */
  const adopt = (inputs) => {
    runs = runsOf(inputs);
    points = waypoints(s, runs);
    next = 0;
  };

  // Deaths by spot since the last checkpoint (or the last step forward in the stage), and
  // drifts off the path by spot since the last death: after a respawn, the way back from
  // the badge passes the same spots again without that being a loop.
  /** @type {Map<string, number>} */
  const deathsAt = new Map();
  /** @type {Map<string, number>} */
  const driftsAt = new Map();
  let since = '';
  /** Where the last failure happened (where a `loop` is reported). */
  let lastFail = { x: s.hero.x, y: s.hero.y };
  /**
   * Counts one more failure at `at`: a death, or a drift off the path.
   * @param {{x: number, y: number}} at @param {boolean} death
   */
  const failAt = (at, death) => {
    const now = `${s.checkpoint.x},${s.checkpoint.y}/${s.doorOpen}${s.hasKey}${s.bossDone}`;
    if (now !== since) {
      deathsAt.clear();
      driftsAt.clear();
      since = now;
    }
    if (death) driftsAt.clear();
    lastFail = { x: at.x, y: at.y };
    const map = death ? deathsAt : driftsAt;
    const k = `${Math.round(at.x)},${Math.round(at.y)}`;
    const n = (map.get(k) ?? 0) + 1;
    map.set(k, n);
    return n;
  };

  /** Index of the waypoint nearest to the hero on the same stretch, or -1. */
  const nearest = () => {
    const h = s.hero;
    const p = progress(s);
    let best = -1;
    let dist = 6;
    for (let i = 0; i < points.length; i++) {
      if (points[i].progress !== p) continue;
      const d = Math.abs(points[i].x - h.x) + Math.abs(points[i].y - h.y);
      if (d < dist) [dist, best] = [d, i];
    }
    return best;
  };
  /**
   * A short search to the plan's point `j`, with the lifts there in the same phase
   * (reaching the spot with a lift out of phase is reaching it too early or too late:
   * the rest of the plan would fall off, the loop of QA-2).
   * @param {number} j @param {number} nodes
   */
  const toPoint = (j, nodes) => {
    const w = points[j];
    return search({
      maxNodes: nodes,
      goal: {
        x: w.x,
        y: w.y,
        done: (t) =>
          Math.abs(t.hero.x - w.x) < 0.5 &&
          Math.abs(t.hero.y - w.y) < 0.5 &&
          t.hero.state === w.state &&
          progress(t) === w.progress &&
          inPhase(t, w.lifts, 0.5),
      },
    });
  };
  /**
   * Point `j`'s spot reached with a cheap search that leaves its lifts aside, then a wait
   * there until they come back to the phase the plan met them in (they run in cycles): a
   * search for spot and phase together costs its whole budget when the phase is far off
   * (the Intercontrat's lifts over cables with GP-9, the whole run's budget in three tries).
   * False (nothing played) when the spot is out of reach or no wait gets the phase.
   * @param {number} j
   */
  const waitFor = (j) => {
    const w = points[j];
    /** @param {Sim} t */
    const there = (t) =>
      Math.abs(t.hero.x - w.x) < 0.5 &&
      Math.abs(t.hero.y - w.y) < 0.5 &&
      t.hero.state === w.state &&
      progress(t) === w.progress;
    const found = search({
      maxNodes: Math.ceil(repairNodes / 8),
      goal: { x: w.x, y: w.y, done: there },
    });
    if (!found?.won) return false;
    const t = structuredClone(s);
    for (const i of found.inputs) step(t, i);
    for (let k = 0; k <= PHASE_WAIT; k++) {
      if (k) step(t, IDLE);
      if (!there(t)) return false;
      if (!inPhase(t, w.lifts, 0.5)) continue;
      repairs++;
      for (const r of runsOf(found.inputs)) play(r.n, r.input);
      play(k, IDLE);
      if (s.hero.state !== 'dead') next = j + 1;
      return true;
    }
    return false;
  };

  /** Back onto the path a few runs further on, with a short search. */
  const repair = () => {
    // A duel only moves on with the fight itself: a full plan is the only way back.
    if (s.bossActive && !s.bossDone) return false;
    const from = nearest();
    if (from < 0) return false;
    let tried = -1;
    for (const ahead of [2, 5, 10, 20]) {
      // The first point from there where the plan stands on the floor.
      let j = Math.min(points.length - 1, from + ahead);
      while (j < points.length - 1 && points[j].state !== 'ground') j++;
      if (j <= tried) continue;
      tried = j;
      const timed = points[j].lifts.length > 0;
      // By lifts: first to the point's spot, then wait there for their phase (no search).
      if (timed && waitFor(j)) return true;
      const found = toPoint(j, timed ? Math.ceil(repairNodes / 4) : repairNodes);
      if (!found) return false;
      // A timed point out of reach: a whole new plan is cheaper than the points beyond.
      if (!found.won && timed) return false;
      if (!found.won) continue;
      repairs++;
      for (const r of runsOf(found.inputs)) play(r.n, r.input);
      if (s.hero.state === 'dead') return true;
      next = j + 1;
      return true;
    }
    return false;
  };

  /**
   * After a lost fight, back to the first plan's first point on the floor, from the badge
   * (often before the arena, too far for {@link repair}): the fight starts again on the
   * way there, as it did when the plan met it (the point is reached with its gate shut).
   */
  const rejoin = () => {
    const j = points.findIndex((w) => w.state === 'ground');
    if (j < 0) return false;
    const found = toPoint(j, repairNodes * 2);
    if (!found?.won) return false;
    repairs++;
    for (const r of runsOf(found.inputs)) play(r.n, r.input);
    next = j + 1;
    return true;
  };

  /**
   * A new way past the spot where it keeps failing: a fresh search from here to the
   * first point of the plan a few tiles beyond it, then the rest of the plan. The bot
   * follows it like any plan, imprecisely: it can still fail there.
   * @param {{x: number, y: number}} at
   */
  const bypass = (at) => {
    if (s.bossActive && !s.bossDone) return false;
    const p = progress(s);
    const from = Math.max(0, nearest());
    let near = -1;
    let dist = Infinity;
    for (let i = from; i < points.length; i++) {
      if (points[i].progress !== p) continue;
      const d = Math.abs(points[i].x - at.x) + Math.abs(points[i].y - at.y);
      if (d < dist) [dist, near] = [d, i];
    }
    if (near < 0) return false;
    let j = near + 1;
    while (
      j < points.length &&
      (points[j].state !== 'ground' ||
        Math.abs(points[j].x - at.x) + Math.abs(points[j].y - at.y) < 3)
    )
      j++;
    if (j >= points.length) return false;
    const found = toPoint(j, repairNodes * 2);
    if (!found?.won) return false;
    replans++;
    const rest = runs.slice(j + 1).flatMap((r) => Array.from({ length: r.n }, () => r.input));
    adopt([...found.inputs, ...rest]);
    return true;
  };

  /**
   * Off the path: let the hero land first (a search from mid-air is often a fall that
   * is already lost), then get back on it; false when nothing works. Past two failures
   * at the same spot, a new plan from here rather than the old one patched: past that
   * spot, else for the whole rest of the stage.
   * @param {number} failures Failures at this spot so far.
   * @param {{x: number, y: number}} at That spot.
   */
  const recover = (failures, at) => {
    for (let k = 0; k < 120 && s.hero.state === 'air'; k++) advance(IDLE);
    if (failures > 2 && !won() && !isDead(s) && (bypass(at) || replan())) return true;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (won() || s.hero.state === 'dead' || s.time >= maxTime) return true;
      if (repair() || replan()) return true;
      // Nothing gets out unhurt from here (a spray about to land on the last heart):
      // wait a moment, take the hit, and look again.
      play(30, IDLE);
    }
    return won() || s.hero.state === 'dead';
  };

  if (o.plan) adopt(o.plan);
  else replan();
  // The plan from the start: a lost fight starts over from the top, where it is right again.
  const first = { runs, points };

  while (runs.length && !won() && !late()) {
    if (s.hero.state === 'dead') {
      const at = { x: s.hero.x, y: s.hero.y };
      const n = failAt(at, true);
      // The fight starts over with the boss as the first plan met it (QA-9).
      const lost = duel();
      if (lost) [runs, points, next] = [first.runs, first.points, 0];
      // Back at the badge, then back onto the path.
      while (s.hero.state === 'dead') advance(IDLE);
      if (n > maxRetries) {
        status = 'loop';
        break;
      }
      // A stretch's badge two rooms behind or more: back at the stretch's start (ST-7), its
      // plan anew (a badge in the room before is within a stretch's reach, and its way
      // back changes the timing that keeps failing: the roof's Terrasse haute).
      // (`n` still counts the deaths at that spot: the run cannot loop there for ever.)
      const back = o.restart;
      if (back && roomOf(s.hero.x) < roomOf(back.hero.x) - 1) {
        if (++restarts > maxRetries) {
          status = 'loop';
          break;
        }
        spent += s.time - back.time;
        Object.assign(s, structuredClone(back), { deaths: s.deaths });
        log.note(s);
        [runs, points, next] = [first.runs, first.points, 0];
        // Then as after any death: past two at the same spot, a new way past it.
        if (!recover(n, at)) break;
        continue;
      }
      // From a badge before the arena, back to where the first plan enters it.
      if (lost && nearest() < 0 && rejoin()) continue;
      if (!recover(n, at)) break;
      continue;
    }
    if (next >= points.length) {
      if (!replan()) break;
      continue;
    }
    const run = runs[next];
    const after = runs[next + 1];
    // (Outside a duel, no extra draw: the seeds replay the runs they did before.)
    const sloppy = !duel() || random() < duelSlip;
    let n = run.n + (sloppy ? Math.round((random() * 2 - 1) * jitter) : 0);
    // A late press: the input before it lasts longer.
    const press =
      after && ((after.input.jump && !run.input.jump) || (after.input.fire && !run.input.fire));
    if (press && sloppy) n += Math.round(random() * reaction);
    play(Math.max(1, n), run.input);
    // (`play` moved the hero on: a fresh read, not the narrowed one from the loop's top.)
    if (won() || isDead(s) || s.time >= maxTime) continue;
    const w = points[next];
    next++;
    // In a duel, a dodge in the air where the plan stood (or the reverse) is still the same
    // dodge; a drift of more than `duelDrift` costs a new plan (QA-9).
    const loose = duel() && w.progress === progress(s);
    const tol = loose ? duelDrift : 0.75;
    const off =
      Math.abs(w.x - s.hero.x) > tol ||
      Math.abs(w.y - s.hero.y) > tol ||
      (!loose && w.state !== s.hero.state) ||
      w.progress !== progress(s) ||
      (!loose && !inPhase(s, w.lifts, 0.75));
    if (!off) continue;
    const at = { x: s.hero.x, y: s.hero.y };
    const failures = failAt(at, false);
    if (failures > maxRetries) {
      status = 'loop';
      break;
    }
    if (!recover(failures, at)) break;
  }
  status ??= won()
    ? 'won'
    : late()
      ? 'time'
      : Math.max(0, ...deathsAt.values(), ...driftsAt.values()) > 2
        ? 'loop'
        : 'stuck';
  if (!won()) {
    // A loop is reported where it kept failing, the rest where the hero stands.
    const at = status === 'loop' ? lastFail : s.hero;
    log.entries.push({ type: status, t: s.time, room: roomOf(at.x), x: at.x, y: at.y });
  }
  return {
    won: won(),
    status,
    time: s.time + spent,
    deaths: s.deaths,
    repairs,
    replans,
    explored,
    log: log.entries,
  };
}

/**
 * @typedef {Object} Slice A stretch of a known winning plan, room by room (DF-11).
 * @property {number} room Room where the stretch starts.
 * @property {Sim} start The simulation there, as the plan left it.
 * @property {Input[]} inputs The plan's inputs from there to the next room.
 * @property {Goal} goal Standing in the next room (the last stretch: the exit, `exit`).
 */

/**
 * Cuts a winning plan into stretches, one per room: each starts where the plan first
 * stands in a new room and ends where it first stands in the next one. A bot run on a
 * stretch searches only as far as its end, so a long stage costs the sum of short
 * searches instead of whole-stage plans (the roof: DF-11), and the stretches can be
 * played apart. The plan is played once, perfectly.
 * @param {Sim} start @param {Input[]} inputs
 * @returns {Slice[]}
 */
export function slicePlan(start, inputs) {
  const s = structuredClone(start);
  /** @type {Array<{room: number, frame: number, x: number, y: number, at: Sim}>} */
  const cuts = [{ room: roomOf(s.hero.x), frame: 0, x: s.hero.x, y: s.hero.y, at: start }];
  for (let f = 0; f < inputs.length; f++) {
    step(s, inputs[f]);
    const r = roomOf(s.hero.x);
    if (s.hero.state === 'ground' && r > cuts[cuts.length - 1].room)
      cuts.push({ room: r, frame: f + 1, x: s.hero.x, y: s.hero.y, at: structuredClone(s) });
  }
  return cuts.map((c, i) => {
    const next = cuts[i + 1];
    return {
      room: c.room,
      start: c.at,
      inputs: inputs.slice(c.frame, next ? next.frame : inputs.length),
      goal: next
        ? {
            x: next.x,
            y: next.y,
            done: (/** @type {Sim} */ t) =>
              t.hero.state === 'ground' && roomOf(t.hero.x) >= next.room,
          }
        : { x: s.hero.x, y: s.hero.y, exit: true, done: (/** @type {Sim} */ t) => t.won },
    };
  });
}

/**
 * @typedef {Object} SliceOptions Options of {@link playSlices}: the bot's own (its
 *   `maxNodes` a stretch's budget), plus:
 * @property {number} [sliceTime] Game time of a stretch (s, default 120), or twice the
 *   plan's own time there when longer (a duel alone lasts longer: QA-9).
 * @property {() => {onStep: (s: Sim) => void, deaths: Witnessed[]}} [watch] A fresh witness
 *   for each stretch (`tests/kit/witness.js`); its deaths are gathered in `seen`.
 * @property {(sl: Slice, r: BotRun, deaths: number, ms: number) => void} [report] Called
 *   after each stretch (the command line's `--progress`).
 */

/**
 * One run of a stage played room by room (DF-11): the bot on each stretch of
 * {@link slicePlan}, from where the plan enters its room, its searches reaching the next
 * room only; the run is the sum of its stretches. A run caught by the `deadline` between
 * two stretches is not won (RV-16): it ends as `time`, in the room it did not play, like a
 * stretch caught inside.
 * @param {Slice[]} slices @param {BotOptions & SliceOptions} [o] `seed`: the first
 *   stretch's seed less its room (each stretch draws `seed + room`).
 * @returns {{run: BotRun, seen: Witnessed[]}}
 */
export function playSlices(slices, o = {}) {
  const { sliceTime = 120, watch, report, seed = 1, deadline = Infinity, ...base } = o;
  /** @type {BotRun} */
  const run = {
    won: true,
    status: 'won',
    time: 0,
    deaths: 0,
    repairs: 0,
    replans: 0,
    explored: 0,
    log: [],
  };
  /** @type {Witnessed[]} */
  const seen = [];
  for (const sl of slices) {
    if (performance.now() > deadline) {
      const h = sl.start.hero;
      run.log.push({ type: 'time', t: sl.start.time, room: sl.room, x: h.x, y: h.y });
      if (run.won) Object.assign(run, { won: false, status: 'time' });
      break;
    }
    const w = watch?.();
    const s = structuredClone(sl.start);
    const t0 = s.time;
    const d0 = s.deaths;
    const t1 = performance.now();
    const r = bot(s, {
      ...base,
      deadline,
      seed: seed + sl.room,
      maxTime: Math.max(sliceTime, (2 * sl.inputs.length) / 60),
      plan: sl.inputs,
      goal: sl.goal,
      restart: sl.start,
      onStep: w?.onStep,
    });
    run.time += r.time - t0;
    run.deaths += r.deaths - d0;
    run.repairs += r.repairs;
    run.replans += r.replans;
    run.explored += r.explored;
    run.log.push(...r.log);
    if (!r.won && run.won) Object.assign(run, { won: false, status: r.status });
    if (w) seen.push(...w.deaths);
    report?.(sl, r, r.deaths - d0, performance.now() - t1);
  }
  return { run, seen };
}

/**
 * The bot's deaths on a stage with a hero, room by room as `kit.js deaths --slice` plays
 * it (each stretch from where the plan enters its room, seed `seed + k × 1000 + room`),
 * the duel left out (DF-12: the bot's fight budget is a known limit). For the story's
 * curve (DF-16, `kit.js curve`, `tests/deathmap.test.js`).
 * @param {import('../../src/data/levels/index.js').Level} level
 * @param {Sim} start @param {Input[]} plan A winning plan from `start`.
 * @param {{runs: number, seed?: number, reaction?: number, jitter?: number, deadline?: number}} o
 * @returns {{deaths: number, runs: number}} `runs` played (fewer past the `deadline`).
 */
export function stageDeaths(level, start, plan, o) {
  const arena = level.boss ? Math.floor(level.boss.arena[0] / ROOM_W) : Infinity;
  const slices = slicePlan(start, plan).filter((sl) => sl.room < arena);
  let deaths = 0;
  let runs = 0;
  for (let k = 0; k < o.runs && performance.now() < (o.deadline ?? Infinity); k++, runs++)
    for (const sl of slices) {
      const s = structuredClone(sl.start);
      const before = s.deaths;
      const r = bot(s, {
        reaction: o.reaction ?? 0.12,
        jitter: o.jitter ?? 2,
        maxNodes: 60000,
        searchBudget: 150000,
        maxRetries: 8,
        seed: (o.seed ?? 1) + k * 1000 + sl.room,
        maxTime: Math.max(120, (2 * sl.inputs.length) / 60),
        plan: sl.inputs,
        goal: sl.goal,
        restart: sl.start,
      });
      deaths += r.deaths - before;
    }
  return { deaths, runs };
}
