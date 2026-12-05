import { lethalEdges } from '../game/traps.js';
import { RUBALISE, edgeMarks } from '../gfx/things.js';
import { MeshBuilder } from '../gfx/geometry.js';
import { Mesh } from '../gfx/renderer.js';
import { translation } from '../gfx/mat4.js';
import { drawPrefs } from './draw-things.js';

/**
 * IN-38 « Rubalise du vide »: the cones and tape that tell, before the jump, which
 * rims give onto live cables or the void. Worked out once from the stage's layout;
 * the rubalises of a whole stage are one model (one draw). A loose slab carries no
 * painted mark (tour 15): its own shaking is the warning.
 *
 * @typedef {import('../game/sim.js').Sim} Sim
 * @typedef {import('../gfx/renderer.js').DrawItem} DrawItem
 * @typedef {{
 *   things: ReturnType<typeof import('../gfx/things.js').buildThings>,
 *   pool: import('../gfx/characters.js').DrawPool,
 *   cues?: boolean,
 * }} EdgeView What the marks need of the LevelView (scene.js).
 */

/**
 * JN-22: where the rubalise stands, so it never hides the hero's legs at the rim. The
 * cones and their tape go to the back of the floor, behind the hero's plane (z 0: he
 * is drawn over them), squatter, the tape at ankle height.
 */
export const LAYOUT = Object.freeze({
  /** Depth of the cones and tape, behind the hero's back. */
  back: -0.6,
  /** Their height, against RUBALISE (the tape's top at 0.29 tile, 0.25 without cues). */
  squat: 0.7,
});

/**
 * The stage's rubalises as drawn (JN-22): RUBALISE's model, behind the hero and
 * squatter, per {@link LAYOUT}.
 * @param {ReadonlyArray<{x: number, y: number, side: number}>} edges
 * @param {boolean} [strong] With the stronger cues option (« Repères renforcés »).
 */
export function rubaliseModel(edges, strong = false) {
  const R = RUBALISE;
  const L = LAYOUT;
  const out = new MeshBuilder();
  for (const e of edges) {
    const b = edgeMarks([e], strong);
    const P = b.pos,
      N = b.nrm;
    for (let k = 0; k < P.length; k += 3) {
      out.pos.push(P[k], e.y + (P[k + 1] - e.y) * L.squat, P[k + 2] + L.back - R.z);
      // A squashed surface leans its normal up (inverse transpose).
      const nx = N[k],
        ny = N[k + 1] / L.squat,
        nz = N[k + 2];
      const n = Math.hypot(nx, ny, nz) || 1;
      out.nrm.push(nx / n, ny / n, nz / n);
    }
    out.col.push(...b.col);
    out.mat.push(...b.mat);
  }
  return out;
}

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
  }

  /**
   * Appends this frame's rubalise to `items`.
   * @param {EdgeView} view @param {DrawItem[]} items @param {Sim} [_sim]
   * @param {number} [_t] Clock (s).
   */
  draw(view, items, _sim, _t) {
    const cues = drawPrefs.cues || Boolean(view.cues);
    const mesh = cues ? this.strong : this.mesh;
    if (mesh) {
      const it = pool(view, mesh);
      translation(0, 0, 0, it.model);
      items.push(it);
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
