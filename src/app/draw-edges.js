import { HERO } from '../game/sim.js';
import { lethalEdges, slabCover } from '../game/traps.js';
import { RUBALISE, edgeMarks } from '../gfx/things.js';
import { MeshBuilder } from '../gfx/geometry.js';
import { Mesh } from '../gfx/renderer.js';
import { multiply, rotationZ, translation } from '../gfx/mat4.js';
import { WARN_RED, drawPrefs } from './draw-things.js';

/**
 * IN-38 « Rubalise du vide » and IN-47 « une dalle qui laisse voir ce qu'elle couvre »:
 * the marks that tell, before the jump, which rims and which loose slabs give onto
 * live cables or the void. Worked out once from the stage's layout; the rubalises of
 * a whole stage are one model (one draw), the slabs' glow follows each slab, four
 * slabs to an item where they lie still in a row.
 *
 * @typedef {import('../game/sim.js').Sim} Sim
 * @typedef {import('../game/world.js').Thing} Thing
 * @typedef {import('../gfx/renderer.js').DrawItem} DrawItem
 * @typedef {import('../game/traps.js').Edge} Edge
 * @typedef {{
 *   things: ReturnType<typeof import('../gfx/things.js').buildThings>,
 *   pool: import('../gfx/characters.js').DrawPool,
 *   glow: (x: number, y: number, z: number, size: number, color: number[]) => DrawItem,
 *   cues?: boolean,
 * }} EdgeView What the marks need of the LevelView (scene.js).
 */

/** What a slab gives onto, in {@link EdgeMarks}' table. */
const OVER = Object.freeze({ floor: 0, cables: 1, void: 2 });

/** Slabs further than this (tiles) from the hero are off screen. */
const SLAB_NEAR = 12;
/** The rim ahead whose chevron glows (tiles across, and up or down). */
const PULSE_REACH = 4;
const PULSE_RISE = 1.5;
/** Seconds per beat of that glow (slow: it calls, it does not alarm). */
const PULSE_BEAT = 1.1;

/**
 * JN-22: where the rubalise stands, so it never hides the hero's legs at the rim. The
 * cones and their tape go to the back of the floor, behind the hero's plane (z 0: he
 * is drawn over them), squatter, the tape at ankle height; the chevron goes down onto
 * the floor's front face (z 1.4), under the rim, pointing into the drop: below the
 * feet of anyone standing there, and seen even from under a high floor.
 */
export const LAYOUT = Object.freeze({
  /** Depth of the cones and tape, behind the hero's back. */
  back: -0.6,
  /** Their height, against RUBALISE (the tape's top at 0.29 tile, 0.25 without cues). */
  squat: 0.7,
  /** Depth of the chevron, just off the floor's front face. */
  front: 1.42,
  /** How far the chevron comes down: its top 0.07 tile under the floor's top. */
  drop: 0.9,
  /** How far back from the rim it moves (clear of the hands of a hero hanging there). */
  aside: 0.16,
});

const E1 = new Float32Array(16);
const T = new Float32Array(16);

/**
 * The rim the hero walks towards (IN-38): within PULSE_REACH across, on the hero's
 * floor give or take PULSE_RISE, the drop on the side they face. Null when none.
 * @param {ReadonlyArray<Edge>} edges @param {Sim} sim
 * @returns {Edge | null}
 */
export function edgeAhead(edges, sim) {
  const h = sim.hero;
  if (h.state === 'dead') return null;
  const mid = h.x + HERO.w / 2;
  /** @type {Edge | null} */
  let best = null;
  let bestD = Infinity;
  for (const e of edges) {
    if (e.side !== h.facing || Math.abs(e.y - h.y) > PULSE_RISE) continue;
    const d = (e.x - mid) * e.side;
    if (d < -0.3 || d > PULSE_REACH || d >= bestD) continue;
    best = e;
    bestD = d;
  }
  return best;
}

/**
 * The model of the glow over `n` slabs (IN-47), or null over a floor.
 * @param {ReturnType<typeof import('../gfx/things.js').buildThings>} M
 * @param {number} over @param {number} n 1, 2 or 4.
 */
function glowMesh(M, over, n) {
  if (over === OVER.cables) return n === 4 ? M.slabCables4 : n === 2 ? M.slabCables2 : M.slabCables;
  if (over === OVER.void) return n === 4 ? M.slabVoid4 : n === 2 ? M.slabVoid2 : M.slabVoid;
  return null;
}

/**
 * The stage's rubalises as drawn (JN-22): RUBALISE's model, its chevrons moved onto
 * the floor's front face and the rest behind the hero, per {@link LAYOUT}. A triangle
 * all above the cones' tip is the chevron's.
 * @param {ReadonlyArray<{x: number, y: number, side: number}>} edges
 * @param {boolean} [strong] With the stronger cues option (« Repères renforcés »).
 */
export function rubaliseModel(edges, strong = false) {
  const R = RUBALISE;
  const L = LAYOUT;
  const cut = R.cone + 0.01;
  const out = new MeshBuilder();
  for (const e of edges) {
    const b = edgeMarks([e], strong);
    const P = b.pos,
      N = b.nrm;
    for (let v = 0; v < P.length; v += 9) {
      const chevron = P[v + 1] - e.y > cut && P[v + 4] - e.y > cut && P[v + 7] - e.y > cut;
      for (let k = v; k < v + 9; k += 3) {
        if (chevron) {
          out.pos.push(P[k] - e.side * L.aside, P[k + 1] - L.drop, P[k + 2] + L.front - R.z);
          out.nrm.push(N[k], N[k + 1], N[k + 2]);
        } else {
          out.pos.push(P[k], e.y + (P[k + 1] - e.y) * L.squat, P[k + 2] + L.back - R.z);
          // A squashed surface leans its normal up (inverse transpose).
          const nx = N[k],
            ny = N[k + 1] / L.squat,
            nz = N[k + 2];
          const n = Math.hypot(nx, ny, nz) || 1;
          out.nrm.push(nx / n, ny / n, nz / n);
        }
      }
    }
    out.col.push(...b.col);
    out.mat.push(...b.mat);
  }
  return out;
}

const AT = [0, 0, 0];

/**
 * Where the chevron of the rim `e` glows (its middle), as drawn.
 * @param {{x: number, y: number, side: number}} e @param {number[]} [out] Reused.
 */
export function chevronAt(e, out = AT) {
  out[0] = e.x - e.side * (RUBALISE.near + LAYOUT.aside);
  out[1] = e.y + (RUBALISE.tip + RUBALISE.top) / 2 - LAYOUT.drop;
  out[2] = LAYOUT.front + 0.04;
  return out;
}

/** Is a slab still lying in place, unshaken (drawn with its neighbours)? @param {Thing} th */
const still = (th) => th.state === 'idle';

export class EdgeMarks {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {Sim} sim A fresh simulation of the stage (for its layout).
   */
  constructor(gl, sim) {
    this.gl = gl;
    /** Every lethal rim of the stage (IN-38). */
    this.edges = lethalEdges(sim);
    /** The rubalises, plain and with « Repères renforcés ». @type {Mesh | null} */
    this.mesh = this.edges.length ? new Mesh(gl, rubaliseModel(this.edges).build()) : null;
    /** @type {Mesh | null} */
    this.strong = this.edges.length ? new Mesh(gl, rubaliseModel(this.edges, true).build()) : null;
    this.w = sim.w;
    /** What each slab gives onto, by column + row × width of its place (IN-47). */
    this.over = new Uint8Array(sim.w * sim.h);
    for (const th of sim.things) {
      if (th.kind !== 'loose') continue;
      const cause = slabCover(sim, th);
      this.over[th.x + Math.round(th.y0 ?? th.y) * sim.w] = cause ? OVER[cause] : OVER.floor;
    }
  }

  /**
   * What a slab gives onto (IN-47), from where it lay when the stage was built.
   * @param {Thing} th
   */
  overOf(th) {
    return this.over[th.x + Math.round(th.y0 ?? th.y) * this.w] ?? OVER.floor;
  }

  /**
   * Appends this frame's marks to `items`.
   * @param {EdgeView} view @param {DrawItem[]} items @param {Sim} sim
   * @param {number} t Clock (s).
   */
  draw(view, items, sim, t) {
    const cues = drawPrefs.cues || Boolean(view.cues);
    const mesh = cues ? this.strong : this.mesh;
    if (mesh) {
      const it = pool(view, mesh);
      translation(0, 0, 0, it.model);
      items.push(it);
      // The chevron of the rim ahead glows, beating slowly (steady without flashes).
      const e = edgeAhead(this.edges, sim);
      if (e) {
        const beat = drawPrefs.flash ? 0.5 + 0.5 * Math.sin((t * Math.PI * 2) / PULSE_BEAT) : 1;
        const [x, y, z] = chevronAt(e);
        items.push(view.glow(x, y, z, 0.05 + 0.04 * beat, WARN_RED));
      }
    }
    this.drawSlabs(view, items, sim, t);
  }

  /**
   * IN-47: the glow through the cracks of each slab over cables or the void. A hidden
   * trapdoor keeps its secret until it shakes; then it shows what it was hiding.
   * @param {EdgeView} view @param {DrawItem[]} items @param {Sim} sim
   * @param {number} t
   */
  drawSlabs(view, items, sim, t) {
    const M = view.things;
    const things = sim.things;
    const hx = sim.hero.x;
    for (let i = 0; i < things.length; i++) {
      const th = things[i];
      if (th.kind !== 'loose' || th.state === 'gone' || Math.abs(th.x - hx) > SLAB_NEAR) continue;
      const over = this.overOf(th);
      if (over === OVER.floor || (th.hidden && still(th))) continue;
      if (!still(th)) {
        // Shaking or falling: it rides with the slab (same sway as draw-things.js).
        const shake = th.state === 'shaking';
        const mesh = glowMesh(M, over, 1);
        if (!mesh) continue;
        const it = pool(view, mesh);
        multiply(
          translation(
            th.x + 0.5 + (shake ? Math.sin(t * 90) * 0.04 : 0),
            th.y + 1 + (shake ? -0.03 : 0),
            -0.53,
            T,
          ),
          rotationZ(shake ? Math.sin(t * 45) * 0.035 : 0, E1),
          it.model,
        );
        items.push(it);
        continue;
      }
      // A row of still slabs over the same thing: four, two or one to an item.
      let n = 1;
      while (n < 4 && i + n < things.length) {
        const k = things[i + n];
        if (
          k.kind !== 'loose' ||
          k.x !== th.x + n ||
          k.y !== th.y ||
          !still(k) ||
          k.hidden ||
          this.overOf(k) !== over
        )
          break;
        n++;
      }
      if (n === 3) n = 2;
      const mesh = glowMesh(M, over, n);
      if (!mesh) continue;
      const it = pool(view, mesh);
      translation(th.x + n / 2, th.y + 1, -0.53, it.model);
      items.push(it);
      i += n - 1;
    }
  }

  /** Frees the stage's rubalise models. */
  dispose() {
    this.mesh?.dispose(this.gl);
    this.strong?.dispose(this.gl);
    this.mesh = this.strong = null;
  }
}

/**
 * A pooled item of `mesh`, unlit by the sun's shadow pass.
 * @param {EdgeView} view @param {import('../gfx/renderer.js').Mesh} mesh
 */
const pool = (view, mesh) => view.pool.take(mesh, undefined, undefined, true);
