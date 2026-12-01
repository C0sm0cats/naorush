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
 * @typedef {import('../../src/game/sim.js').Sim} Sim
 * @typedef {import('../../src/game/sim.js').Input} Input
 * @typedef {import('./index.js').LogEntry} LogEntry
 *
 * @typedef {Object} BotOptions
 * @property {number} [seed] Random seed (default 1).
 * @property {number} [reaction] Each jump or throw is pressed late by up to this (s, default 0.12).
 * @property {number} [jitter] Every held input lasts up to this many frames more or less (default 2).
 * @property {number} [maxTime] Gives up after this much game time (s, default 900).
 * @property {number} [maxNodes] Search budget of a full plan (default 200 000; 500 000 is
 *   what `tests/level.test.js` gives boss stages).
 * @property {number} [repairNodes] Search budget to get back on the path (default 12 000).
 * @property {number} [maxReplans] Full searches allowed after the first (default 6).
 * @property {Input[]} [plan] A known winning input list from this start (skips the first search).
 *
 * @typedef {Object} BotRun
 * @property {boolean} won
 * @property {number} time Game time at the end (s).
 * @property {number} deaths
 * @property {number} repairs Times it found its way back to the path.
 * @property {number} replans Full searches (the first one included).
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

/** What has to match for two moments to be on the same stretch of the path. @param {Sim} s */
const progress = (s) => `${+s.doorOpen}${+s.hasKey}${+s.bossActive}${+s.bossDone}`;

/**
 * Where the plan stands after each run.
 * @param {Sim} start @param {Array<{input: Input, n: number}>} runs
 */
function waypoints(start, runs) {
  const s = structuredClone(start);
  return runs.map((r) => {
    for (let k = 0; k < r.n; k++) step(s, r.input);
    return { x: s.hero.x, y: s.hero.y, state: s.hero.state, progress: progress(s) };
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
  const maxTime = s.time + (o.maxTime ?? 900);
  const maxNodes = o.maxNodes ?? 200000;
  const repairNodes = o.repairNodes ?? 12000;
  const log = journal();
  let repairs = 0;
  let replans = 0;
  /** @param {number} n */
  const play = (n, /** @type {Input} */ input) => {
    for (let k = 0; k < n && !s.won && s.hero.state !== 'dead'; k++) {
      step(s, input);
      log.note(s);
    }
  };

  /** A full plan from here; false when there is none within the budget. */
  const replan = () => {
    if (replans > (o.maxReplans ?? 6)) return false;
    replans++;
    const found = solve(s, { maxNodes });
    if (!found.won) return false;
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
      const w = points[j];
      const found = solve(s, {
        maxNodes: repairNodes,
        goal: {
          x: w.x,
          y: w.y,
          done: (t) =>
            Math.abs(t.hero.x - w.x) < 0.5 &&
            Math.abs(t.hero.y - w.y) < 0.5 &&
            t.hero.state === w.state &&
            progress(t) === w.progress,
        },
      });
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
   * Off the path: let the hero land first (a search from mid-air is often a fall that
   * is already lost), then get back on it; false when nothing works.
   */
  const recover = () => {
    for (let k = 0; k < 120 && s.hero.state === 'air'; k++) {
      step(s, IDLE);
      log.note(s);
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      if (s.won || s.hero.state === 'dead') return true;
      if (repair() || replan()) return true;
      // Nothing gets out unhurt from here (a spray about to land on the last heart):
      // wait a moment, take the hit, and look again.
      play(30, IDLE);
    }
    return s.won || s.hero.state === 'dead';
  };

  if (o.plan) adopt(o.plan);
  else replan();

  while (runs.length && !s.won && s.time < maxTime) {
    if (s.hero.state === 'dead') {
      // Back at the badge, then back onto the path.
      while (s.hero.state === 'dead') {
        step(s, IDLE);
        log.note(s);
      }
      if (!recover()) break;
      continue;
    }
    if (next >= points.length) {
      if (!replan()) break;
      continue;
    }
    const run = runs[next];
    const after = runs[next + 1];
    let n = run.n + Math.round((random() * 2 - 1) * jitter);
    // A late press: the input before it lasts longer.
    const press =
      after && ((after.input.jump && !run.input.jump) || (after.input.fire && !run.input.fire));
    if (press) n += Math.round(random() * reaction);
    play(Math.max(1, n), run.input);
    // (`play` moved the hero on: a fresh read, not the narrowed one from the loop's top.)
    if (s.won || isDead(s)) continue;
    const w = points[next];
    next++;
    const off =
      Math.abs(w.x - s.hero.x) > 0.75 ||
      Math.abs(w.y - s.hero.y) > 0.75 ||
      w.state !== s.hero.state ||
      w.progress !== progress(s);
    if (off && !recover()) break;
  }
  if (!s.won)
    log.entries.push({
      type: 'stuck',
      t: s.time,
      room: roomOf(s.hero.x),
      x: s.hero.x,
      y: s.hero.y,
    });
  return { won: s.won, time: s.time, deaths: s.deaths, repairs, replans, log: log.entries };
}
