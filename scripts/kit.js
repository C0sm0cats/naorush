// Targeting kit on the command line (IN-0): every proof as a command that replays in seconds.
//   node scripts/kit.js rooms  --stage=4
//   node scripts/kit.js deaths --stage=4 --hero=charline --runs=20 [--room=3] [--seed=1]
//                              [--reaction=0.12] [--jitter=2] [--nodes=200000] [--json]
//                              [--max-time=600] [--budget=150000] [--retries=8] [--max-wall=1200]
//   node scripts/kit.js solve  --stage=0 --hero=kevin [--room=3] [--nodes=200000]
//   node scripts/kit.js boss   --stage=2 --phase=2 [--hero=k]
//   node scripts/kit.js link   --stage=4 --room=3 --hero=c [--boss=2] [--freeze] [--base=URL]
// Stages by index or id, heroes by name or letter (k, c), rooms counted from 0.
// `deaths` plays an imperfect bot (tests/kit/bot.js) and prints its deaths by room. Every run
// is bounded: `--max-time` seconds of game time, `--budget` search nodes, `--retries` failures
// at one spot (then it ends as a `loop`); `--max-wall` real seconds bound the whole command
// (runs not started by then are left out, and a run caught by it ends as `time`).
import { devLink } from '../src/app/devlinks.js';
import { solve } from '../src/game/solver.js';
import { bot } from '../tests/kit/bot.js';
import {
  HERO_KEYS,
  deathsByRoom,
  loadStage,
  placeAt,
  roomsOf,
  setBossPhase,
  stageOf,
} from '../tests/kit/index.js';

const [command] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
/** @param {string} name */
const opt = (name) => {
  const a = process.argv.find((x) => x === `--${name}` || x.startsWith(`--${name}=`));
  return a === undefined ? undefined : a.includes('=') ? a.slice(name.length + 3) : 'true';
};
/** @param {string} name @param {number} fallback */
const num = (name, fallback) => {
  const v = opt(name);
  if (v === undefined) return fallback;
  if (!Number.isFinite(Number(v))) throw new Error(`--${name} needs a number`);
  return Number(v);
};
/** @param {string} text */
const out = (text) => process.stdout.write(`${text}\n`);

/** @param {string | undefined} v @returns {Array<'kevin'|'charline'>} */
const heroes = (v) =>
  v === undefined || v === 'both' || v === 'true'
    ? ['kevin', 'charline']
    : [
        HERO_KEYS[v] ??
          (() => {
            throw new Error(`no hero ${v}`);
          })(),
      ];

/** A stage and hero, placed at `--room` when given. @param {'kevin'|'charline'} hero */
const start = (hero) => {
  const s = loadStage(opt('stage') ?? '0', hero);
  const room = opt('room');
  if (room !== undefined) placeAt(s, Number(room));
  return s;
};
const pad = (/** @type {unknown} */ v, /** @type {number} */ n) => String(v).padEnd(n);

const commands = {
  rooms() {
    const { index, level } = stageOf(opt('stage') ?? '0');
    out(`${index} ${level.id} · ${level.name} · ${level.rooms.length} rooms`);
    for (const r of roomsOf(index))
      out(`${pad(r.room, 3)} x ${pad(`${r.x0}..${r.x1}`, 9)} ${r.name}`);
  },

  solve() {
    for (const hero of heroes(opt('hero'))) {
      const t0 = performance.now();
      const r = solve(start(hero), { maxNodes: num('nodes', 200000) });
      out(
        `${hero}: ${r.won ? 'won' : 'NOT SOLVED'} · ${r.inputs.length} frames ` +
          `(${(r.inputs.length / 60).toFixed(1)} s) · ${r.explored} nodes · ` +
          `${Math.round(performance.now() - t0)} ms`,
      );
    }
  },

  deaths() {
    const { index, level } = stageOf(opt('stage') ?? '0');
    const runs = num('runs', 10);
    const seed = num('seed', 1);
    const deadline = performance.now() + num('max-wall', 1200) * 1000;
    const nodes = num('nodes', level.boss ? 500000 : 200000);
    /** @type {Record<string, unknown>} */
    const report = { stage: index, id: level.id, runs, seed, heroes: {} };
    for (const hero of heroes(opt('hero'))) {
      const t0 = performance.now();
      const plan = solve(start(hero), { maxNodes: nodes });
      if (!plan.won) {
        out(`${hero}: the solver finds no way through (raise --nodes)`);
        continue;
      }
      /** @type {import('../tests/kit/index.js').LogEntry[]} */
      const all = [];
      /** @type {Record<string, number>} */
      const outcomes = {};
      let played = 0;
      let won = 0;
      let time = 0;
      for (let k = 0; k < runs && performance.now() < deadline; k++) {
        const r = bot(start(hero), {
          seed: seed + k,
          reaction: num('reaction', 0.12),
          jitter: num('jitter', 2),
          maxNodes: nodes,
          maxTime: num('max-time', 600),
          searchBudget: num('budget', 150000),
          maxRetries: num('retries', 8),
          deadline,
          plan: plan.inputs,
        });
        played++;
        all.push(...r.log);
        outcomes[r.status] = (outcomes[r.status] ?? 0) + 1;
        if (r.won) {
          won++;
          time += r.time;
        }
      }
      const byRoom = deathsByRoom(all);
      const total = [...byRoom.values()].reduce((n, r) => n + r.deaths, 0);
      const mean = total / level.rooms.length;
      const per = Math.max(1, played);
      /** @type {Array<Record<string, unknown>>} */
      const rows = level.rooms.map((name, room) => {
        const r = byRoom.get(room) ?? { deaths: 0, causes: {} };
        return {
          room,
          name,
          deaths: r.deaths,
          perRun: Math.round((r.deaths / per) * 100) / 100,
          vsMean: mean ? Math.round((r.deaths / mean) * 10) / 10 : 0,
          causes: r.causes,
        };
      });
      // Where the runs that did not finish ended, by how they ended.
      const ended = all
        .filter((e) => e.type === 'loop' || e.type === 'stuck' || e.type === 'time')
        .map((e) => `${e.type} ${e.room}`);
      /** @type {Record<string, unknown>} */ (report.heroes)[hero] = {
        played,
        won,
        outcomes,
        meanTime: won ? Math.round((time / won) * 10) / 10 : null,
        deaths: total,
        deathsPerRun: Math.round((total / per) * 100) / 100,
        ended,
        rooms: rows,
      };
      if (opt('json')) continue;
      out(
        `\n${level.id} · ${hero} · ${played} runs (seeds ${seed}..${seed + played - 1}) · ` +
          `${won}/${played} finished${won ? `, ${(time / won).toFixed(1)} s on average` : ''} · ` +
          `${total} deaths (${(total / per).toFixed(2)}/run) · ${Math.round(performance.now() - t0)} ms`,
      );
      if (played < runs) out(`--max-wall reached: ${runs - played} runs left out`);
      out(
        `outcomes: ${Object.entries(outcomes)
          .map(([k, n]) => `${k} ${n}`)
          .join(', ')}`,
      );
      if (ended.length) out(`ended in rooms: ${ended.join(', ')}`);
      out(`${pad('room', 5)}${pad('deaths', 8)}${pad('/run', 6)}${pad('×mean', 7)}causes · name`);
      for (const r of rows)
        out(
          `${pad(r.room, 5)}${pad(r.deaths, 8)}${pad(r.perRun, 6)}${pad(r.vsMean, 7)}` +
            `${Object.entries(/** @type {Record<string, number>} */ (r.causes))
              .map(([c, n]) => `${c} ${n}`)
              .join(', ')} · ${r.name}`,
        );
    }
    if (opt('json')) out(JSON.stringify(report, null, 1));
  },

  boss() {
    const hero = heroes(opt('hero') ?? 'kevin')[0];
    const s = loadStage(opt('stage') ?? '0', hero);
    const events = setBossPhase(s, num('phase', 1));
    const b = s.things.find((t) => t.kind === 'boss');
    out(
      `${hero}: boss ${s.boss?.id} phase ${b?.phase} hp ${b?.hp} state ${b?.state} · ` +
        `hero x ${s.hero.x.toFixed(2)} y ${s.hero.y.toFixed(2)} · events ` +
        events.map((e) => e.type).join(', '),
    );
  },

  link() {
    const base = opt('base') ?? 'http://localhost:5220/';
    const room = opt('room');
    const boss = opt('boss');
    out(
      base +
        devLink({
          stage: stageOf(opt('stage') ?? '0').index,
          room: room === undefined ? undefined : Number(room),
          hero: opt('hero') === undefined ? undefined : heroes(opt('hero'))[0],
          boss: boss === undefined ? undefined : Number(boss),
          freeze: Boolean(opt('freeze')),
          assist: Boolean(opt('assist')),
        }),
    );
  },
};

const run = commands[/** @type {keyof typeof commands} */ (command)];
if (!run) {
  console.error(`usage: node scripts/kit.js <${Object.keys(commands).join('|')}> [--options]`);
  process.exit(2);
}
try {
  run();
} catch (e) {
  console.error(/** @type {Error} */ (e).message);
  process.exit(1);
}
