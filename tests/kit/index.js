import {
  HERO_KEYS,
  placeAt,
  restore,
  roomOf,
  setBossPhase,
  snapshot,
} from '../../src/app/devlinks.js';
import { LEVELS, ROOM_W } from '../../src/data/levels/index.js';
import { createSim, step } from '../../src/game/sim.js';
import { IDLE, input } from '../mechanics-kit.js';

/**
 * Targeting kit on the real stages (IN-0): load a stage and a hero, drop the hero in a
 * room, snapshot and restore an instant, set a boss to a phase, and keep a journal of
 * deaths and events by room. The imperfect bot lives in `./bot.js`; the command line in
 * `scripts/kit.js`.
 *
 * @typedef {import('../../src/game/sim.js').Sim} Sim
 * @typedef {import('../../src/game/sim.js').Input} Input
 * @typedef {import('../../src/game/sim.js').SimEvent} SimEvent
 * @typedef {import('../../src/game/sim.js').HeroId} HeroId
 * @typedef {import('../../src/data/levels/index.js').Level} Level
 *
 * @typedef {Object} LogEntry
 * @property {string} type Event type (`death`, `hurt`, `room`, `checkpoint`…).
 * @property {number} t Simulation time (s).
 * @property {number} room Room index of the hero.
 * @property {number} x Hero position.
 * @property {number} y
 * @property {string} [cause] For deaths and hits: the event's own cause, else a guess
 *   (`cables`, `void`, `fall`, or the nearest harmful thing).
 */

export { HERO_KEYS, IDLE, input, placeAt, restore, roomOf, setBossPhase, snapshot };

/**
 * A stage by index or id.
 * @param {number | string} ref
 * @returns {{index: number, level: Level}}
 */
export function stageOf(ref) {
  const index =
    typeof ref === 'number' || /^\d+$/.test(ref)
      ? Number(ref)
      : LEVELS.findIndex((l) => l.id === ref);
  const level = LEVELS[index];
  if (!level) throw new RangeError(`no stage ${ref} (0..${LEVELS.length - 1} or an id)`);
  return { index, level };
}

/**
 * A fresh simulation of a real stage.
 * @param {number | string} ref Stage index or id.
 * @param {HeroId | 'k' | 'c'} [hero]
 * @returns {Sim}
 */
export function loadStage(ref, hero = 'kevin') {
  const id = HERO_KEYS[hero];
  if (!id) throw new RangeError(`no hero ${hero} (kevin, charline, k, c)`);
  return createSim(stageOf(ref).level, id);
}

/** Things that hurt on touch, for guessing a cause. */
const HARMFUL = new Set([
  'panel',
  'bottle',
  'colleague',
  'intern',
  'chair',
  'drawer',
  'sprinkler',
  'printer',
  'paper',
  'kpi',
  'wave',
  'invite',
  'rack',
  'zone',
  'boss',
  'visio',
  'beamer',
  'loose',
]);

/**
 * The cause of a hit or death from what the frame shows: the event's `cause` when the
 * simulation gives one, cables or void for a zap, a fall for a hard landing, else the
 * nearest harmful thing.
 * @param {Sim} s @param {SimEvent[]} events This frame's events.
 */
export function causeOf(s, events) {
  const told = events.find((e) => e.cause && (e.type === 'death' || e.type === 'hurt'));
  if (told?.cause) return told.cause;
  const h = s.hero;
  if (events.some((e) => e.type === 'zap')) return h.y < -1 ? 'void' : 'cables';
  if (events.some((e) => e.type === 'hardland')) return 'fall';
  let best = 'hit';
  let near = 3;
  for (const t of s.things) {
    if (!t.alive || !HARMFUL.has(t.kind)) continue;
    const d = Math.hypot(t.x - (h.x + 0.31), t.y - h.y);
    if (d < near) [near, best] = [d, t.kind];
  }
  return best;
}

/** Events worth a line in the journal (the rest is noise: steps, jumps…). */
export const JOURNALED = new Set([
  'death',
  'hurt',
  'zap',
  'hardland',
  'respawn',
  'checkpoint',
  'door',
  'key',
  'win',
  'bossStart',
  'bossHit',
  'bossPhase',
  'bossDone',
  'secret',
  'ticket',
  'heart',
]);

/**
 * A journal kept frame by frame: room entries plus the journaled events.
 * `all: true` keeps every event.
 * @param {{all?: boolean}} [o]
 */
export function journal(o = {}) {
  /** @type {LogEntry[]} */
  const entries = [];
  let room = -1;
  return {
    entries,
    /** Records what the last step did. @param {Sim} s */
    note(s) {
      const h = s.hero;
      const r = roomOf(h.x);
      const at = { t: Math.round(s.time * 1000) / 1000, room: r, x: h.x, y: h.y };
      if (r !== room && h.state !== 'dead') {
        room = r;
        entries.push({ type: 'room', ...at });
      }
      for (const e of s.events) {
        if (!o.all && !JOURNALED.has(e.type)) continue;
        const hit = e.type === 'death' || e.type === 'hurt' || e.type === 'zap';
        entries.push(
          hit ? { type: e.type, ...at, cause: causeOf(s, s.events) } : { type: e.type, ...at },
        );
      }
    },
  };
}

/**
 * Steps a simulation, journaling as it goes.
 * @param {Sim} s @param {Input[] | ((s: Sim, i: number) => Input)} inputs
 * @param {{frames?: number, log?: ReturnType<typeof journal>}} [o] `frames` for a function.
 */
export function play(s, inputs, o = {}) {
  const log = o.log ?? journal();
  const n = Array.isArray(inputs) ? inputs.length : (o.frames ?? 0);
  for (let i = 0; i < n; i++) {
    step(s, Array.isArray(inputs) ? inputs[i] : inputs(s, i));
    log.note(s);
    if (s.won) break;
  }
  return log;
}

/**
 * Deaths counted by room.
 * @param {LogEntry[]} entries
 * @returns {Map<number, {deaths: number, causes: Record<string, number>}>}
 */
export function deathsByRoom(entries) {
  /** @type {Map<number, {deaths: number, causes: Record<string, number>}>} */
  const out = new Map();
  for (const e of entries) {
    if (e.type !== 'death') continue;
    const row = out.get(e.room) ?? { deaths: 0, causes: {} };
    row.deaths++;
    const c = e.cause ?? '?';
    row.causes[c] = (row.causes[c] ?? 0) + 1;
    out.set(e.room, row);
  }
  return out;
}

/** Room names of a stage with their columns. @param {number | string} ref */
export function roomsOf(ref) {
  const { level } = stageOf(ref);
  return level.rooms.map((name, r) => ({
    room: r,
    name,
    x0: r * ROOM_W,
    x1: r * ROOM_W + ROOM_W - 1,
  }));
}

/**
 * DF-13: the rooms that are a peak of a death map: above twice the stage's mean and at
 * one death per run or more, over three runs at least (below that, it is noise). The one
 * rule of `node scripts/kit.js deaths` (◆) and of its test (RV-15).
 * @param {number[]} deaths Deaths in each room, all runs together. @param {number} runs
 * @returns {number[]}
 */
export function peakRooms(deaths, runs) {
  if (runs < 3) return [];
  const mean = deaths.reduce((a, b) => a + b, 0) / deaths.length;
  return deaths.flatMap((d, room) => (d > 2 * mean && d / runs >= 1 ? [room] : []));
}

/**
 * DF-16: how far the story's curve is from progressive, as readable faults (none: it is).
 * `curve` holds the bot's deaths per run on each stage in order, with no floor (under a
 * death per run the old test counted every stage as one, and 1 · 1 · 1.3 · 1 · 6.2 passed
 * a curve that reads « flat, then a wall »). Each stage kills at least `drop` × the one
 * before (no easier stage on the way) and at most `cliff` × it (no wall: the roof was
 * × 4.7 the T&S at the 15th round).
 * @param {number[]} curve Deaths per run, stage by stage.
 * @param {string[]} [names] Stage names for the faults (default: indices).
 * @param {{drop?: number, cliff?: number}} [o] Defaults 0.9 and 2.5.
 * @returns {string[]}
 */
export function curveFaults(curve, names = curve.map((_, i) => String(i)), o = {}) {
  const drop = o.drop ?? 0.9;
  const cliff = o.cliff ?? 2.5;
  /** @param {number} v */
  const r2 = (v) => Math.round(v * 100) / 100;
  /** @type {string[]} */
  const faults = [];
  for (let i = 1; i < curve.length; i++) {
    const [a, b] = [curve[i - 1], curve[i]];
    const pair = `${names[i - 1]} ${r2(a)} → ${names[i]} ${r2(b)}`;
    if (b < drop * a) faults.push(`${pair}: easier (under ${drop} ×)`);
    if (b > cliff * a) faults.push(`${pair}: a wall (over ${cliff} ×)`);
  }
  return faults;
}

/**
 * DF-16's clumsy player for the curve: slower and sloppier than the bot's default (0.12 s,
 * 2 frames), which hardly dies off the roof any more and no longer tells the stages apart.
 * To be checked against a naive player's run.
 */
export const CLUMSY = Object.freeze({ reaction: 0.2, jitter: 4 });
