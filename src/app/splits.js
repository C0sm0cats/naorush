import { load, store } from './storage.js';

/**
 * Chronotime splits: the time at which the hero first enters each room of a stage,
 * compared room by room with the best known run of the same stage, hero and mode.
 *
 * Derived on the application side from the hero's position (`ROOM_W` columns per
 * room): the simulation is left untouched. The run being played lives in
 * {@link current}, filled by the HUD every frame and read by the results card, so
 * neither needs anything new from `main.js`.
 *
 * Saved under {@link SPLITS_KEY} as `{ [recordKey]: (number | null)[] }`: the entry
 * time of each room (`null` for a room never entered), then the finishing time.
 * Saves from before the splits have no such key and simply start without a record;
 * an entry of the wrong shape (another room count after a map change, a damaged
 * value) is ignored, never fatal.
 */

/** Best splits per `stage:hero[:sansfilet]` (or `daily:<day>`). */
export const SPLITS_KEY = 'naorush.splits';
/** Best finishing times, same keys (results.js): older than the splits, so it may hold a faster run. */
export const BEST_KEY = 'naorush.best';

/**
 * Are saved splits the player's record? Not when the best time saved under
 * {@link BEST_KEY} is faster: an older save had no splits, and the first ones kept came
 * from a slower run. Without a valid best time, the splits are the record.
 * @param {ArrayLike<number>} rec A record from {@link readRecord}. @param {number} rooms
 * @param {unknown} best The saved best time, as read.
 */
export const isRecord = (rec, rooms, best) =>
  !(typeof best === 'number' && Number.isFinite(best) && best > 0) || rec[rooms] <= best + 0.001;

/** Signed gap in seconds, French style: « −1,2 s », « +3,4 s ». @param {number} gap */
export const gapText = (gap) =>
  `${gap < 0 ? '−' : '+'}${Math.abs(gap).toFixed(1).replace('.', ',')} s`;

/** A short clock, « 0:12,4 », for a time pointed without a record to compare. @param {number} s */
export const pointText = (s) =>
  `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')},${Math.floor((s % 1) * 10)}`;

/**
 * The record key of a run, as the results card saves its best time.
 * @param {string} stageId @param {string} hero @param {boolean} [hardcore] @param {string} [daily]
 */
export const splitKey = (stageId, hero, hardcore, daily) =>
  daily ? `daily:${daily}` : `${stageId}:${hero}${hardcore ? ':sansfilet' : ''}`;

/**
 * The room under a point, clamped to the stage.
 * @param {number} x @param {number} roomW @param {number} rooms
 */
export const roomAt = (x, roomW, rooms) => Math.max(0, Math.min(rooms - 1, Math.floor(x / roomW)));

/**
 * A saved record, if it has the right shape for a stage of `rooms` rooms: entry times
 * (or null), then a positive finishing time. Null otherwise.
 * @param {unknown} raw @param {number} rooms
 * @returns {Float64Array | null}
 */
export function readRecord(raw, rooms) {
  if (!Array.isArray(raw) || raw.length !== rooms + 1) return null;
  const out = new Float64Array(rooms + 1);
  for (let i = 0; i <= rooms; i++) {
    const v = raw[i];
    if (v === null && i < rooms) out[i] = NaN;
    else if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[i] = v;
    else return null;
  }
  return out[rooms] > 0 ? out : null;
}

/** The saved record of a key, read safely. @param {string} key @param {number} rooms */
export function loadRecord(key, rooms) {
  const all = /** @type {Record<string, unknown>} */ (load(SPLITS_KEY, {}));
  return readRecord(all[key], rooms);
}

/**
 * Time spent in each room: from its first entry to the first entry of the next room
 * entered (the finish for the last one); NaN for a room never entered. The times
 * telescope, so they add up to `finish - start`.
 * @param {ArrayLike<number>} entries @param {number} rooms @param {number} finish
 */
export function segments(entries, rooms, finish) {
  const out = new Array(rooms).fill(NaN);
  for (let r = 0; r < rooms; r++) {
    if (Number.isNaN(entries[r])) continue;
    let end = finish;
    for (let k = r + 1; k < rooms; k++)
      if (!Number.isNaN(entries[k])) {
        end = entries[k];
        break;
      }
    out[r] = end - entries[r];
  }
  return out;
}

/** One run's splits, tracked frame by frame without allocating. */
export class SplitRun {
  constructor() {
    /** The simulation being tracked: a new one means a (re)start. @type {object | null} */
    this.sim = null;
    this.key = '';
    this.rooms = 0;
    /** First entry time per room, NaN until entered. */
    this.entries = new Float64Array(0);
    /** The record to beat, or null. @type {Float64Array | null} */
    this.best = null;
    /** Room the hero is in. */
    this.room = -1;
    /** `best` is the player's record; false: a slower reference run (see {@link isRecord}). */
    this.record = true;
  }

  /**
   * Starts tracking a run: the start room is entered at the current time.
   * @param {object} sim @param {string} key @param {number} rooms
   * @param {number} startRoom @param {number} time @param {Float64Array | null} best
   * @param {boolean} [record] `best` is the record, not a slower reference run.
   */
  reset(sim, key, rooms, startRoom, time, best, record = true) {
    this.record = record;
    this.sim = sim;
    this.key = key;
    this.rooms = rooms;
    if (this.entries.length !== rooms) this.entries = new Float64Array(rooms);
    this.entries.fill(NaN);
    this.entries[startRoom] = time;
    this.room = startRoom;
    this.best = best;
  }

  /**
   * The hero is in `room` at `time`: true the first time a room is entered.
   * @param {number} room @param {number} time
   */
  enter(room, time) {
    if (room === this.room) return false;
    this.room = room;
    if (!Number.isNaN(this.entries[room])) return false;
    this.entries[room] = time;
    return true;
  }

  /** Gap to the record at the entry of a room; NaN without a comparable record. @param {number} room */
  gap(room) {
    const b = this.best ? this.best[room] : NaN;
    return this.entries[room] - b;
  }
}

/** The run being played, filled by the HUD and read by the results card. */
export const current = new SplitRun();

/**
 * Room by room against the record, for the results card. Pure.
 * @param {ArrayLike<number>} entries @param {number} finish
 * @param {ArrayLike<number> | null} best Saved record (entries then finish), if any.
 * @param {string[]} names Room names.
 */
export function compare(entries, finish, best, names) {
  const rooms = names.length;
  const mine = segments(entries, rooms, finish);
  if (!best) return { rows: [], ahead: 0, behind: 0, worst: -1, worstGap: 0, compared: 0 };
  const theirs = segments(best, rooms, best[rooms]);
  let ahead = 0;
  let behind = 0;
  let worst = -1;
  let worstGap = 0;
  /** @type {{room: string, time: number, gap: number}[]} */
  const rows = [];
  for (let r = 0; r < rooms; r++) {
    const gap = mine[r] - theirs[r];
    if (Number.isNaN(gap)) continue;
    rows.push({ room: names[r], time: mine[r], gap });
    // A twentieth of a second either way is a tie: the frame the HUD saw it.
    if (gap < -0.05) ahead++;
    else if (gap > 0.05) behind++;
    if (gap > worstGap) {
      worstGap = gap;
      worst = r;
    }
  }
  return { rows, ahead, behind, worst, worstGap, compared: rows.length };
}

/**
 * The one-line summary of the results card: how many rooms went faster, and where
 * the most time is still to win. Empty when there is nothing to compare.
 * @param {ReturnType<typeof compare>} c @param {string[]} names
 * @param {string} [than] What the run is compared with: « ton record », or a reference run.
 * @returns {[text: string, all: boolean] | null}
 */
export function summary(c, names, than = 'ton record') {
  if (!c.compared) return null;
  if (c.behind === 0 && c.ahead > 0)
    return [
      `${c.ahead} salle${c.ahead > 1 ? 's' : ''} sur ${c.compared} plus rapide${c.ahead > 1 ? 's' : ''}, sans exception !`,
      true,
    ];
  /** @type {string[]} */
  const parts = [];
  if (c.ahead > 0)
    parts.push(
      `${c.ahead} salle${c.ahead > 1 ? 's' : ''} sur ${c.compared} plus rapide${c.ahead > 1 ? 's' : ''}`,
    );
  if (c.worst >= 0 && c.worstGap > 0.05)
    parts.push(
      `${parts.length ? 'à' : 'À'} gagner : « ${names[c.worst]} » (${gapText(c.worstGap)})`,
    );
  return [parts.join(' · ') || `Au même rythme que ${than}`, false];
}

/** Saved times keep the millisecond. @param {number} s */
const ms = (s) => Math.round(s * 1000) / 1000;

/**
 * Keeps a finished run's splits when there is no record yet, or when it is faster.
 * @param {string} key @param {ArrayLike<number>} entries @param {number} finish
 * @returns {boolean} Saved.
 */
export function saveRecord(key, entries, finish) {
  const rooms = entries.length;
  if (!key || !rooms || !(finish > 0)) return false;
  const all = /** @type {Record<string, unknown>} */ (load(SPLITS_KEY, {}));
  const before = readRecord(all[key], rooms);
  // Compared as saved: the same time rounded up must not pass for a faster one.
  const time = ms(finish);
  if (before && !(time < before[rooms])) return false;
  /** @type {(number | null)[]} */
  const row = [];
  for (let r = 0; r < rooms; r++) row.push(Number.isNaN(entries[r]) ? null : ms(entries[r]));
  row.push(time);
  all[key] = row;
  store(SPLITS_KEY, all);
  return true;
}
