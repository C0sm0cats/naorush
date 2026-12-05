import { lookAt, multiply, perspective } from '../gfx/mat4.js';

const FOV = (30 * Math.PI) / 180;
const TAN = Math.tan(FOV / 2);

/** Narrowest view a phone held upright gets (tiles across), close-ups included. */
const PORTRAIT_MIN_W = 5.6;
/**
 * Tiles across for the follow camera on an upright phone: the hero stands as tall
 * on a Pixel 7 held upright as on a PC (about a sixth of the screen), the view still
 * reads three tiles and a half ahead.
 */
const PORTRAIT_W = 4.7;

/** The eye sits this high above the point it looks at (a slightly high camera)... */
const EYE_UP = 1.4;
/** ...and drops this far below it for a low angle (the directors' entrances). */
const EYE_LOW = 2.6;
/** Depth of the point the camera looks at, and of the front of the building (world-builder Z_FRONT). */
const TARGET_Z = -0.8;
const FRONT_Z = 1.4;
/**
 * How much of the ceiling slab's dark front face (one tile thick, row h - 1 to h)
 * the top of the screen may show: a sliver under the HUD, never the sky above it.
 */
const CEILING_SHOW = 0.45;
/**
 * Upright phones (GP-5): the lead grows with the hero's running speed, RUN_AHEAD
 * seconds of travel more, up to RUN_REACH of the view's width ahead of the hero (the
 * hero stays inside the screen); the camera's own lag behind a runner (speed /
 * FOLLOW_RATE) is made up on top, so the landing of a running jump is in view at
 * take-off. Back to the usual lead, smoothly, when the hero stops.
 */
const RUN_AHEAD = 0.12;
const RUN_REACH = 0.38;
/**
 * Wide screens (GP-5 5, GP-13): the lead grows too with the hero's running speed,
 * WIDE_AHEAD seconds of travel more, up to WIDE_REACH of the view's width, and the
 * camera's lag behind a runner is made up: a running jump's landing (the Parking's van and
 * vacuum chain, 11.6 tiles) is in view at take-off. Back to the usual lead at a stop.
 */
const WIDE_AHEAD = 0.25;
const WIDE_REACH = 0.3;
/**
 * Wide screens on an open-air stage (GP-5 5): the follow view sits this much lower (tiles),
 * so a step down off a rooftop block (three tiles and more) shows at take-off.
 */
const OUTDOOR_LOW = 0.35;
/**
 * Upright phones (AV-22): however fast the hero runs, their back stays at least
 * EDGE_KEEP of the width in from the edge of the screen (HERO_HALF: half the hero's
 * width, world.js HERO.w / 2).
 */
const EDGE_KEEP = 0.155;
const HERO_HALF = 0.31;
/** How fast the camera closes on its target (1/s). */
const FOLLOW_RATE = 6;
/** Falls faster than any jump's own landing (tiles/s) make the camera look down. */
const FALL_LOOK = 12;
/**
 * Before a jump, the bottom of a drop ahead (live cables, a long way down, the void;
 * see dropAhead in world.js) is brought DROP_SPARE tiles above the bottom edge of the
 * view (GP-6), the top edge staying DROP_HEAD tiles above the hero's feet; a drop too
 * deep for that pulls the view back, by DROP_ZOOM at most, at that rim only.
 */
const DROP_SPARE = 0.9;
const DROP_HEAD = 2.3;
const DROP_ZOOM = 1.25;
/**
 * A drop once in view is kept (QA-8) while the hero stays within DROP_KEEP tiles of
 * where it was last seen, at the same height (DROP_KEEP_Y): turning round at a rim
 * does not swing the view up and back down; walking away, jumping or falling lets go.
 */
const DROP_KEEP = 1.5;
const DROP_KEEP_Y = 0.5;
/**
 * GP-5, upright phones: a drop just left behind (jumped over, walked back from) stays in
 * view while the hero stands or comes back within REAR_KEEP tiles of the last spot it
 * showed from (and REAR_MIN past it): REAR_BACK tiles of it, REAR_SPARE in from the side
 * edge; a turn back at the far rim never walks the hero into cables the view had left
 * out. A runner moving on keeps the usual lead; the hero's back keeps its EDGE_KEEP (AV-22).
 */
const REAR_KEEP = 2.5;
const REAR_MIN = 0.3;
const REAR_BACK = 1.5;
const REAR_SPARE = 0.1;
/** ...unless the hero moves on, away from it, faster than this (tiles/s)... */
const REAR_AWAY = 1;
/** ...or now stands on its bottom, or less than this above it (tiles). */
const REAR_ABOVE = 0.5;
/**
 * A ceiling panel about to fall near the hero (see world.js ceilingThreat) is framed
 * (JN-8): its middle is brought CEILING_SPARE tiles under the top edge of the view, the
 * hero's feet kept at most FEET_THREAT down the lower half (a little lower than
 * FEET_LOW, so a slab seven tiles up fits); no zoom (RA-8). It wins over a drop ahead
 * (GP-6): the slab is the danger of the moment.
 */
const CEILING_SPARE = 0.4;
const FEET_THREAT = 0.93;
/** ...and kept this far (tiles) in from the side edges of the view. */
const CEILING_SIDE = 0.7;
/**
 * IN-39, upright phones only: during a jump or fall whose landing (landing.js
 * landingProbe) is out of the frame, the view pulls back until it shows it LAND_IN of
 * the way to the edge, by LAND_ZOOM at most; never at rest (RA-8), back at the landing.
 */
const LAND_IN = 0.95;
const LAND_ZOOM = 1.15;
/**
 * Holding up or down, standing still: the camera pulls back by PEEK_ZOOM (so even
 * pinned under the ceiling or on the ground floor, more of the room shows) and looks
 * PEEK_UP tiles up or PEEK_DOWN tiles down (down to the bottom of a shaft).
 */
const PEEK_ZOOM = 1.25;
const PEEK_UP = 2.4;
const PEEK_DOWN = 4.5;
/**
 * Lowest a followed hero's feet may sit under the centre of the view, as a share of
 * its half-height (near the bottom of the screen, so little shows under the building).
 */
const FEET_LOW = 0.85;
/**
 * On a low landscape screen (a phone on its side) the HUD covers the top of the view
 * ({@link Camera#hud}): the follow camera pulls back so the view under the HUD shows
 * what the whole screen showed, plus HUD_SPARE tiles, so a hazard on a ledge high
 * above the hero (the roof's wheeled chair, 1.15 tiles tall, on the bridge at y 8)
 * stays in view below the pills (AV-6).
 */
const HUD_SPARE = 0.6;
/** Most of the screen height the HUD band may take (a guard against bad measures). */
const HUD_MAX = 0.25;
/**
 * JN-18: the top TOP_BAND of the screen belongs to the HUD and what shows under it (the
 * toast, a speech bubble held on screen): the followed hero's head (HERO_H tall, world.js
 * HERO.h) never goes into it, even right under a low ceiling with a drop ahead (Parking,
 * Passerelle); the look down at a drop ahead (GP-6) gives way. A PC's toast holds on one
 * line (112 px of 720); an upright phone's takes up to three (156 px of 915), but there
 * the view never pulls back (RA-8): TOP_BAND_UPRIGHT keeps the head under the HUD and a
 * two-line toast; at the rim of a deep pit, the top of its cables stays over the touch
 * pads first (AV-21), the head still under the HUD's pills (TOP_HUD).
 */
const TOP_BAND = 0.18;
const TOP_BAND_UPRIGHT = 0.145;
const TOP_HUD = 0.07;
const HERO_H = 1.62;
/**
 * ...for which the top edge may rise this much over its usual ceiling cap (CEILING_SHOW),
 * still short of the top of the ceiling slab (GP-3: 0.3 tile of it stays above).
 */
const HEAD_ROOF = 0.14;

/**
 * Visible height (tiles) for the follow camera. A phone held upright gets its own
 * framing: PORTRAIT_W tiles across, so the hero is as big as on a wide screen,
 * never closer than the landscape framing, never taller than the level.
 * @param {number} aspect Screen width / height.
 * @param {number} levelH Level height in tiles (open sky included).
 */
export function followHeight(aspect, levelH) {
  if (aspect >= 1) return 8.2;
  return Math.max(7.4, Math.min(levelH, PORTRAIT_W / aspect));
}

/**
 * Visible height actually used. On an upright phone, framings chosen elsewhere (boss
 * shots, close-ups) are widened to at least PORTRAIT_MIN_W tiles across, up to the
 * level's height plus a little room, so nobody is framed on a 3-tile sliver.
 * @param {number} aspect @param {number} levelH
 * @param {{facing: number, visH?: number}} focus
 */
export function viewHeight(aspect, levelH, focus) {
  if (focus.visH === undefined) return focus.facing === 0 ? 3.2 : followHeight(aspect, levelH);
  if (aspect >= 1) return focus.visH;
  return Math.max(focus.visH, Math.min(levelH + 2, PORTRAIT_MIN_W / aspect));
}

/**
 * How far above the camera target the top edge of the screen meets the front of
 * the building, for a camera `dist` tiles away (the eye is above the target and
 * looks slightly down, or below it for a low angle).
 * @param {number} dist @param {number} [low] Low-angle amount (0–1).
 * @param {number} [z] Depth of the plane met (the front of the building by default; 0
 *   for the characters).
 */
export function topReach(dist, low = 0, z = FRONT_Z) {
  const e = EYE_UP - low * EYE_LOW;
  const pitch = Math.atan2(e, dist - TARGET_Z);
  return e + (dist - z) * Math.tan(FOV / 2 - pitch);
}

/**
 * JN-18: lowest camera target (centre of the view) that keeps a head at world height
 * `head` (on the characters' plane, z 0) under the top `band` share of a screen whose
 * camera is `dist` tiles away.
 * @param {number} head @param {number} dist @param {number} low @param {number} band
 */
export function headFloor(head, dist, low, band) {
  return head + band * 2 * dist * TAN - topReach(dist, low, 0);
}

/**
 * How far below the camera target the bottom edge of the screen meets the characters'
 * plane (z 0), for a camera `dist` tiles away.
 * @param {number} dist @param {number} low
 */
function bottomReach(dist, low) {
  const e = EYE_UP - low * EYE_LOW;
  const pitch = Math.atan2(e, dist - TARGET_Z);
  return dist * Math.tan(FOV / 2 + pitch) - e;
}

/**
 * Highest camera target that keeps the sky above the ceiling out of the shot, or
 * Infinity on an open-air stage (no ceiling: the camera may rise into the sky).
 * @param {number} dist @param {number} low @param {{h: number, sky?: number}} bounds
 */
function ceilingCap(dist, low, bounds) {
  return bounds.sky ? Infinity : bounds.h - CEILING_SHOW - topReach(dist, low);
}

/**
 * Lead (tiles, signed) of an upright phone's follow camera over the hero (GP-5): the
 * usual min(1.5, 30 % of the width) in the facing direction, plus RUN_AHEAD seconds of
 * the running speed `run`, at most RUN_REACH of the width (the standing part never so
 * far that the hero's back nears the edge, AV-22); plus the camera's lag behind
 * that speed, so the view settles that far ahead of a runner.
 * @param {number} visW @param {number} facing @param {number} run
 */
export function portraitLead(visW, facing, run) {
  // The hero's back stays EDGE_KEEP of the width in from the edge (AV-22): the standing
  // lead stops short of it; a runner's is held there by Camera#update.
  const keep = visW * (0.5 - EDGE_KEEP) - HERO_HALF;
  const reach = visW * RUN_REACH;
  const lead = Math.max(
    -reach,
    Math.min(reach, facing * Math.min(1.5, visW * 0.3, keep) + run * RUN_AHEAD),
  );
  return lead + run / FOLLOW_RATE;
}

/**
 * Lead (tiles, signed) of a wide screen's follow camera over the hero: the usual
 * min(2.5, 12 % of the width) in the facing direction, plus WIDE_AHEAD seconds of the
 * running speed `run`, at most WIDE_REACH of the width; plus the camera's lag behind that
 * speed (GP-5 5).
 * @param {number} visW @param {number} facing @param {number} run
 */
export function landscapeLead(visW, facing, run) {
  const reach = visW * WIDE_REACH;
  const lead = Math.max(
    -reach,
    Math.min(reach, facing * Math.min(2.5, visW * 0.12) + run * WIDE_AHEAD),
  );
  return lead + run / FOLLOW_RATE;
}

/**
 * Camera target (centre of the view) for a framing, kept inside the building: the
 * top of the screen never rises above the ceiling (indoors), and a view taller than
 * the room is pinned under the ceiling (the extra goes below the floor, under the
 * touch pads); outdoors such a view is centred on the level. Upright phones lead
 * further ahead, more for a runner ({@link portraitLead}), wide screens too ({@link
 * landscapeLead}); outdoors a wide screen sits OUTDOOR_LOW lower.
 * @param {number} aspect @param {number} visH
 * @param {{x: number, y: number, facing: number, visH?: number, low?: number, drop?: number | null, pads?: number}} focus
 * @param {{w: number, h: number, sky?: number}} bounds
 * @param {number} [look] Extra vertical offset (tiles): negative looks down (falls).
 * @param {number} [hud] Tiles at the top of the view hidden under the HUD: the top of
 *   the screen may rise that much higher (under the HUD), up to the ceiling slab's top.
 * @param {number} [run] Hero's horizontal speed (tiles/s, smoothed): the view leads further
 *   ahead of a runner (GP-5).
 * @param {number | null} [drop] The drop kept in view ({@link Camera#keepDrop}), when it is
 *   not `focus.drop` (RV-11: turned round at a rim, the pads' allowance stays).
 * @returns {[number, number]}
 */
export function cameraTarget(
  aspect,
  visH,
  focus,
  bounds,
  look = 0,
  hud = 0,
  run = 0,
  drop = focus.drop,
) {
  const visW = visH * aspect;
  const lead =
    aspect < 1 ? portraitLead(visW, focus.facing, run) : landscapeLead(visW, focus.facing, run);
  // Outdoors, a wide screen's follow view sits a little lower (GP-5 5).
  const low = aspect >= 1 && bounds.sky && focus.visH === undefined ? OUTDOOR_LOW : 0;
  const x0 = visW / 2 - 0.5,
    x1 = bounds.w - visW / 2 + 0.5;
  const tx = x0 > x1 ? bounds.w / 2 : Math.max(x0, Math.min(x1, focus.x + lead));
  const cap = ceilingCap(visH / 2 / TAN, focus.low ?? 0, bounds) + Math.min(hud, CEILING_SHOW);
  // At the rim of a drop on a touch screen, the bottom of the view may go as far below
  // the floor as the pads are tall: cables on the bottom row show above them (AV-21).
  const pads = drop === null || drop === undefined ? 0 : (focus.pads ?? 0);
  const y0 = visH / 2 + 0.6 - pads,
    y1 = Math.min(cap, bounds.h - visH / 2 + 0.3 + (bounds.sky ?? 0) + hud);
  const ty =
    y0 > y1
      ? cap < Infinity
        ? y1
        : (y0 + y1) / 2
      : Math.max(y0, Math.min(y1, focus.y + 2.2 - low + look));
  return [tx, ty];
}

/**
 * How far down the camera looks for a hero falling at `vy` tiles/s (smoothed):
 * nothing for jumps, up to 2.2 tiles on a long drop, so the landing is in view.
 * @param {number} vy
 */
export function fallLook(vy) {
  return vy < -FALL_LOOK ? Math.max(-2.2, (vy + FALL_LOOK) * 0.25) : 0;
}

/**
 * Visible height for a hero `y` (feet) at the rim of a drop whose bottom is at `drop`
 * (GP-6): the usual `baseH`, or taller (up to DROP_ZOOM times, never past the level)
 * when the hero's head and the bottom do not both fit; on a wide screen (`band`), the
 * head under the HUD band (JN-18).
 * @param {number | null | undefined} drop @param {number} y @param {number} baseH @param {number} levelH
 * @param {boolean} [band]
 */
export function dropHeight(drop, y, baseH, levelH, band = false) {
  if (drop === null || drop === undefined) return baseH;
  const need = Math.max(
    y + DROP_HEAD - drop + DROP_SPARE,
    band ? (y + HERO_H - drop + DROP_SPARE) / (1 - TOP_BAND) : 0,
  );
  return Math.max(baseH, Math.min(baseH * DROP_ZOOM, levelH + 1, need));
}

/**
 * How far down the camera looks (tiles, ≤ 0) so the bottom of a drop ahead, at world
 * height `drop`, shows above the bottom edge of a view `visH` tiles tall centred on the
 * usual follow target (`y` + 2.2), the hero's head kept in (GP-6). On a touch screen the
 * bottom `pads` tiles are under the touch pads: the drop shows above them (AV-21), with
 * no zoom (RA-8). No drop: 0.
 * @param {number | null | undefined} drop @param {number} y Followed height. @param {number} visH
 * @param {number} [pads] Tiles at the bottom of the view under the touch pads.
 */
export function dropLook(drop, y, visH, pads = 0) {
  if (drop === null || drop === undefined) return 0;
  // `y` is lowered by the pads' height (main.js touchLift): the head is that much higher.
  const most = visH / 2 + 2.2 - DROP_HEAD - pads;
  return Math.max(-most, Math.min(0, drop + visH / 2 - DROP_SPARE - pads - (y + 2.2)));
}

/**
 * How far up the camera looks (tiles, ≥ 0) so a ceiling panel whose middle is at world
 * height `top` shows under the top edge of a view `visH` tiles tall centred on the
 * usual follow target (`y` + 2.2), the feet kept in (JN-8). No panel: 0.
 * @param {number | null | undefined} top @param {number} y Followed height. @param {number} visH
 */
export function ceilingLook(top, y, visH) {
  if (top === null || top === undefined) return 0;
  const most = (FEET_THREAT * visH) / 2 - 2.2;
  return Math.max(0, Math.min(most, top + CEILING_SPARE - visH / 2 - (y + 2.2)));
}

/**
 * GP-11: a panel overhead and a drop under the feet at once (a loose slab over cables,
 * sim.js slabDrop): both are framed, the panel CEILING_SPARE under the top edge, the
 * drop DROP_SPARE over the bottom one. Visible height for that: `fitH`, or taller up to
 * DROP_ZOOM times `baseH` (never past the level) on a wide screen; an upright phone,
 * already tall, keeps its size (RA-8). `pads`: tiles at the bottom under the touch pads.
 * @param {number} top @param {number} drop @param {number} fitH @param {number} baseH
 * @param {number} levelH @param {number} aspect @param {number} [pads]
 */
export function threatHeight(top, drop, fitH, baseH, levelH, aspect, pads = 0) {
  if (aspect < 1) return fitH;
  const need = top + CEILING_SPARE - (drop - DROP_SPARE - pads);
  return Math.max(fitH, Math.min(baseH * DROP_ZOOM, levelH + 1, need));
}

/**
 * How far up or down the camera looks (tiles) to frame both a ceiling panel's middle
 * `top` and the bottom of a drop `drop` (GP-11) in a view `visH` tall, centred as near
 * the usual follow target (`y` + 2.2) as both allow; when both do not fit (an upright
 * phone), each keeps the same share of its spare (CEILING_SPARE, DROP_SPARE).
 * @param {number} top @param {number} drop @param {number} y @param {number} visH
 * @param {number} [pads]
 */
export function threatLook(top, drop, y, visH, pads = 0) {
  const low = top + CEILING_SPARE - visH / 2;
  const high = drop - DROP_SPARE - pads + visH / 2;
  const c =
    low <= high
      ? Math.max(low, Math.min(high, y + 2.2))
      : high + ((low - high) * DROP_SPARE) / (CEILING_SPARE + DROP_SPARE);
  return c - (y + 2.2);
}

/**
 * IN-39: how much an upright phone's view pulls back (1 to LAND_ZOOM) so that a landing
 * at (`lx`, `ly`) shows LAND_IN of the way to the edge of a view centred on (`cx`, `cy`),
 * `visH` tall.
 * @param {number} lx @param {number} ly @param {number} cx @param {number} cy
 * @param {number} visH @param {number} aspect
 */
export function landingZoom(lx, ly, cx, cy, visH, aspect) {
  const k = Math.max(Math.abs(lx - cx) / ((visH * aspect) / 2), Math.abs(ly - cy) / (visH / 2));
  return Math.max(1, Math.min(LAND_ZOOM, k / LAND_IN));
}

/**
 * Follow camera: keeps the hero large (about a sixth of the screen height), leads
 * in the direction of travel, looks down on long falls and never shows outside
 * the building.
 */
export class Camera {
  constructor() {
    this.x = 10;
    this.y = 6;
    this.dist = 20;
    this.shake = 0;
    /** Low-angle amount, eased (0 = usual slightly high eye, 1 = looking up from the floor). */
    this.low = 0;
    /** Smoothed vertical speed of the followed hero (tiles/s), for the look-down on falls. */
    this.vy = 0;
    /** Last followed height (NaN: none yet). */
    this.fy = NaN;
    /** Smoothed horizontal speed of the followed hero (tiles/s), for the lead (GP-5). */
    this.vx = 0;
    /** Last followed x (NaN: none yet). */
    this.fx = NaN;
    // Per-frame storage: update() hands out these same objects every frame.
    this.proj = new Float32Array(16);
    this.view = new Float32Array(16);
    this.target = [0, 0, 0];
    this.out = { viewProj: new Float32Array(16), eye: [0, 0, 0], focus: [0, 0] };
    /**
     * Share of the screen height covered by the HUD at the top (0–1), set by the game
     * on a low landscape screen (0 elsewhere): the follow camera frames under it (AV-6).
     */
    this.hud = 0;
    /** The drop kept in view (QA-8): its height and where the hero last saw it (x NaN: none). */
    this.held = { drop: NaN, x: NaN, y: NaN };
    /** IN-39: the pull-back held for the flight under way (1: none). */
    this.pull = 1;
    /** GP-5: the last spot a drop showed from, on an upright phone (NaN: none), and its bottom. */
    this.rear = NaN;
    this.rearDrop = NaN;
  }

  /** @param {number} x @param {number} y */
  snap(x, y) {
    this.x = x;
    this.y = y;
    this.dist = 4.1 / TAN;
    this.vy = 0;
    this.fy = NaN;
    this.vx = 0;
    this.fx = NaN;
    this.held.x = NaN;
    this.pull = 1;
    this.rear = NaN;
  }

  /**
   * The drop to show (QA-8): the one ahead, or else (or if deeper) the last one seen
   * while the hero has not left its rim ({@link DROP_KEEP}); none outside the follow
   * camera.
   * @param {boolean} follow @param {boolean} peek
   * @param {{x: number, y: number, drop?: number | null}} focus
   * @returns {number | null}
   */
  keepDrop(follow, peek, focus) {
    const held = this.held;
    if (!follow) held.x = NaN;
    if (!follow || peek) return null;
    const drop = focus.drop ?? null;
    const near = Math.abs(focus.x - held.x) < DROP_KEEP && Math.abs(focus.y - held.y) < DROP_KEEP_Y;
    // Near the rim, the deeper drop wins: on a ledge with a drop on each side, turning
    // round keeps the deeper one in view.
    if (near && (drop === null || held.drop < drop)) return held.drop;
    if (drop === null) {
      held.x = NaN;
      return null;
    }
    held.drop = drop;
    held.x = focus.x;
    held.y = focus.y;
    return drop;
  }

  /**
   * @param {number} dt
   * @param {number} aspect
   * @param {{x: number, y: number, facing: number, visH?: number, low?: number, peek?: number, drop?: number | null, ceiling?: {x: number, y: number} | null, pads?: number, land?: {cost: string, x: number, y: number} | null}} focus
   *   Hero centre and facing (visH: visible height override; low: 0–1, a low camera looking
   *   up, for a director's entrance; peek: 1 / -1 to look up / down, see sim.js lookAround;
   *   drop: height of the bottom of a drop ahead to show before the jump, see world.js
   *   dropAhead; ceiling: middle of a ceiling panel about to fall near the hero, see
   *   world.js ceilingThreat; pads: tiles at the bottom of the view under the touch pads,
   *   main.js touchLift, so the bottom of a drop shows above them; land: where the jump
   *   or fall under way ends, landing.js landingProbe, null on the floor or with reduced
   *   motion: an upright phone pulls back to show it, IN-39).
   * @param {{w: number, h: number, sky?: number}} bounds Level size in tiles; `sky`: tiles of
   *   open sky above the level the camera may rise into (open-air stages, no ceiling), so a
   *   hero standing on the highest ledge still jumps in full view below the HUD.
   */
  update(dt, aspect, focus, bounds) {
    // GP-5: how fast the followed hero moved since the last frame (tiles/s, NaN: unknown).
    const moved = dt > 0 ? (focus.x - this.fx) / dt : NaN;
    // Falls are measured on the followed hero only; a cut (respawn, a new framing) resets it.
    const follow = focus.visH === undefined && focus.facing !== 0;
    const peek = follow ? Math.sign(focus.peek ?? 0) : 0;
    const levelH = bounds.h + (bounds.sky ?? 0);
    const baseH = viewHeight(aspect, levelH, focus);
    // A drop ahead to show before the jump (GP-6), unless peeking; kept at its rim (QA-8).
    const drop = this.keepDrop(follow, peek !== 0, focus);
    // A panel about to fall (JN-8); with a drop under the feet too, both (GP-11).
    const panel = follow && !peek ? (focus.ceiling ?? null) : null;
    const pads = focus.pads ?? 0;
    const both = panel !== null && drop !== null;
    let fitH = peek
      ? Math.max(baseH, Math.min(baseH * PEEK_ZOOM, levelH + 1))
      : dropHeight(drop, focus.y, baseH, levelH, aspect >= 1);
    if (both) fitH = threatHeight(panel.y, drop, fitH, baseH, levelH, aspect, pads);
    // IN-39: an upright phone pulls back while a jump's landing is out of the frame; the
    // pull is held to the end of the flight, never more, and let go on the floor.
    const land = follow && aspect < 1 && !peek && !panel ? (focus.land ?? null) : null;
    if (land && land.cost !== 'none') {
      const z = landingZoom(land.x, land.y, this.x, this.y, baseH, aspect);
      if (z > this.pull) this.pull = z;
    } else this.pull = 1;
    // Never past LAND_ZOOM times the usual framing, a rim's pull-back included.
    fitH = Math.max(fitH, Math.min(baseH * this.pull, levelH + 1));
    // Landscape follow only: the view grows by the HUD band (and a little spare) on top,
    // the bottom edge staying where it was.
    const band = follow && aspect >= 1 ? Math.min(HUD_MAX, Math.max(0, this.hud || 0)) : 0;
    const visH = band > 0 ? (fitH + HUD_SPARE) / (1 - band) : fitH;
    const dist = visH / 2 / TAN;
    if (dt > 0) {
      const dy = focus.y - this.fy;
      if (!follow || !(Math.abs(dy) < 1.5)) this.vy = 0;
      else this.vy += (dy / dt - this.vy) * (1 - Math.exp(-dt / 0.3));
      this.fy = follow ? focus.y : NaN;
      const dx = focus.x - this.fx;
      if (!follow || !(Math.abs(dx) < 1)) this.vx = 0;
      else this.vx += (dx / dt - this.vx) * (1 - Math.exp(-dt / 0.1));
      this.fx = follow ? focus.x : NaN;
    }
    // Peeking wins; then a panel about to fall (JN-8), with the drop under the feet when
    // there is one (GP-11); otherwise the deeper of a fall's look and a drop ahead's (GP-6).
    const threat = panel !== null;
    const up = panel
      ? both
        ? threatLook(panel.y, drop, focus.y, fitH, pads)
        : ceilingLook(panel.y, focus.y, fitH)
      : 0;
    const ahead = dropLook(drop, focus.y, fitH, pads);
    const look =
      (threat ? up : Math.min(fallLook(this.vy), ahead)) +
      (peek > 0 ? PEEK_UP : peek < 0 ? -PEEK_DOWN : 0) +
      (visH - fitH) / 2;
    // The kept drop keeps the pads' allowance too, turned round at its rim (RV-11).
    const kept = drop ?? focus.drop;
    const aim = cameraTarget(aspect, visH, focus, bounds, look, visH * band, this.vx, kept);
    const ty = aim[1];
    let tx = aim[0];
    // The panel stays across the view too (an upright phone's lead could leave it out).
    if (panel) {
      const side = (visH * aspect) / 2 - CEILING_SIDE;
      tx = Math.max(panel.x - side, Math.min(panel.x + side, tx));
    }
    // GP-5: an upright phone keeps a drop just left behind in view.
    if (!follow || aspect >= 1 || peek) this.rear = NaN;
    else if (focus.drop !== null && focus.drop !== undefined) {
      this.rear = focus.x;
      this.rearDrop = focus.drop;
    } else if (!panel) {
      const off = this.rear - focus.x;
      // Only a hole behind: its bottom under the feet (not the floor now stood on).
      const above = focus.y + pads - this.rearDrop > REAR_ABOVE;
      if (!(Math.abs(off) <= REAR_KEEP) || !above) this.rear = NaN;
      // Not while the hero runs on, away from it: the view leads them (GP-5).
      else if (Math.abs(off) >= REAR_MIN && !(moved * Math.sign(off) < -REAR_AWAY)) {
        const half = (visH * aspect) / 2 - REAR_SPARE;
        const keep = this.rear + Math.sign(off) * REAR_BACK;
        tx = off < 0 ? Math.min(tx, keep + half) : Math.max(tx, keep - half);
      }
    }
    const k = 1 - Math.exp(-dt * FOLLOW_RATE);
    // On a long fall the camera also catches up faster, so the hero never sinks off the bottom.
    const ky =
      1 - Math.exp(-dt * (FOLLOW_RATE + Math.min(4, Math.max(0, -this.vy - FALL_LOOK) * 0.5)));
    this.x += (tx - this.x) * k;
    // An upright phone never leaves a runner at the edge of the screen (AV-22).
    if (follow && aspect < 1) {
      const keep = this.dist * TAN * aspect * (1 - 2 * EDGE_KEEP) - HERO_HALF;
      const half = visH * aspect * 0.5;
      // The building's ends still win (cameraTarget's bounds).
      this.x = Math.max(
        Math.min(focus.x - keep, bounds.w + 0.5 - half),
        Math.min(Math.max(focus.x + keep, half - 0.5), this.x),
      );
    }
    this.y += (ty - this.y) * ky;
    // The followed hero never sinks off the bottom: down a pit or into the void, the
    // camera goes down with them, below the floor if it must, until the very end (JN-4).
    // A panel about to fall overhead lets the feet go a little lower (JN-8).
    if (follow && peek <= 0)
      this.y = Math.min(this.y, focus.y + (threat ? FEET_THREAT : FEET_LOW) * this.dist * TAN);
    this.dist += (dist - this.dist) * k;
    this.low += ((focus.low ?? 0) - this.low) * k;
    // JN-18: nor rises into the HUD band at the top (a drop ahead, a jump under a low
    // ceiling); unless looking down on purpose.
    const top = focus.y + pads + HERO_H;
    let head = -Infinity;
    if (follow && peek >= 0 && aspect >= 1) head = headFloor(top, this.dist, this.low, TOP_BAND);
    else if (follow && peek >= 0) {
      head = headFloor(top, this.dist, this.low, TOP_BAND_UPRIGHT);
      // At a rim, the top of the cables (half a tile over `drop`) stays over the pads (AV-21).
      if (drop !== null)
        head = Math.max(
          headFloor(top, this.dist, this.low, TOP_HUD),
          Math.min(head, drop + 0.5 - pads + bottomReach(this.dist, this.low)),
        );
    }
    this.y = Math.max(this.y, head);
    // While the framing eases (zooming out, rising from a low angle), keep the sky out;
    // a head under the ceiling may lift the top edge HEAD_ROOF higher, under the HUD.
    const roof = ceilingCap(this.dist, this.low, bounds);
    const under = Math.max(
      Math.min(2 * this.dist * TAN * band, CEILING_SHOW),
      Math.min(HEAD_ROOF, head - roof),
    );
    this.y = Math.min(this.y, roof + under);
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const sx = (Math.random() - 0.5) * this.shake * 0.4;
    const sy = (Math.random() - 0.5) * this.shake * 0.4;
    const out = this.out;
    const eye = out.eye;
    eye[0] = this.x + 0.6 + sx;
    eye[1] = this.y + EYE_UP - this.low * EYE_LOW + sy;
    eye[2] = this.dist;
    const target = this.target;
    target[0] = this.x + sx;
    target[1] = this.y + sy;
    target[2] = TARGET_Z;
    multiply(
      perspective(FOV, aspect, 0.5, 220, this.proj),
      lookAt(eye, target, undefined, this.view),
      out.viewProj,
    );
    out.focus[0] = this.x;
    out.focus[1] = this.y;
    // The same object every frame: read it before the next update().
    return out;
  }
}
