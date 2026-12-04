/**
 * Keyboard, touch and gamepad controls merged into one {@link import('../game/sim.js').Input}.
 * `pressed()` reports one-shot actions (pause, read, confirm) for the menus.
 * Players can add their own key for each action; it is saved locally.
 * Texts that name a control write it `{jump}`, `{fire}`…: {@link fillKeys} puts in the key
 * the player really uses (their own binding, the gamepad button or the touch button).
 */
import { load, store } from './storage.js';

const KEYMAP = /** @type {Record<string, string>} */ ({
  ArrowLeft: 'left',
  KeyA: 'left',
  KeyQ: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'up',
  KeyW: 'up',
  KeyZ: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  Space: 'jump',
  KeyK: 'jump',
  KeyX: 'fire',
  KeyJ: 'fire',
  Escape: 'pause',
  KeyP: 'pause',
  Enter: 'confirm',
});

/** Held through a screen change: running on is harmless, a jump or a CR fired by surprise is not. */
const KEEP_HELD = new Set(['left', 'right', 'down']);
/** Every action a gamepad gives (pollGamepad). */
const PAD_EVERY = ['left', 'right', 'up', 'down', 'jump', 'fire', 'back', 'pause', 'confirm'];

/** Actions a player can rebind, with the default key shown in the options. */
export const ACTIONS = /** @type {const} */ ({
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  jump: 'Space',
  fire: 'KeyX',
  pause: 'Escape',
});

const BIND_KEY = 'naorush.keys';
/** Gamepad settings (AY-1), apart from the keys: older games never wrote it. */
const PAD_KEY = 'naorush.pad';

/**
 * Stick dead zones offered in the options (AY-1), as a share of full tilt. A worn stick
 * that drifts wants « Forte », a light thumb « Faible ». `mid` is the default.
 */
export const DEAD_ZONES = /** @type {const} */ ({ low: 0.2, mid: 0.35, high: 0.5 });
/** @typedef {keyof typeof DEAD_ZONES} DeadZone */

/** Gamepad actions a player can move to another button, and their standard-mapping buttons. */
export const PAD_ACTIONS = /** @type {const} */ ({ jump: [0], fire: [2, 3] });
/** Buttons a rebind never takes: B (back), Back/Select, Start (pause), the d-pad. */
const PAD_FIXED = new Set([1, 8, 9, 12, 13, 14, 15]);
/** Highest standard-mapping button (the home button is 16). */
const PAD_LAST = 16;

/**
 * The saved gamepad settings over the defaults, well-formed values only: a missing,
 * old or damaged save gives the defaults (garde-fou 6).
 * @param {unknown} saved
 * @returns {{dead: DeadZone, jump: number, fire: number}} `jump`/`fire`: -1 = default buttons.
 */
export function readPadPrefs(saved) {
  const out = { dead: /** @type {DeadZone} */ ('mid'), jump: -1, fire: -1 };
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return out;
  const s = /** @type {Record<string, unknown>} */ (saved);
  if (typeof s.dead === 'string' && s.dead in DEAD_ZONES)
    out.dead = /** @type {DeadZone} */ (s.dead);
  for (const a of /** @type {const} */ (['jump', 'fire'])) {
    const b = s[a];
    if (
      Number.isInteger(b) &&
      /** @type {number} */ (b) >= 0 &&
      /** @type {number} */ (b) <= PAD_LAST &&
      !PAD_FIXED.has(/** @type {number} */ (b))
    )
      out[a] = /** @type {number} */ (b);
  }
  // Two actions on one button: the save is damaged, both go back to their defaults.
  if (out.jump >= 0 && out.jump === out.fire) out.jump = out.fire = -1;
  return out;
}

/** Whether button `i` of a pad is down (a missing button is up). @param {Gamepad} pad @param {number} i */
const padPressed = (pad, i) => Boolean(pad.buttons[i]?.pressed);

/** Bits of {@link stickDirections}. */
export const STICK = /** @type {const} */ ({ left: 1, right: 2, up: 4, down: 8 });

/**
 * The directions a stick points to (AY-1): a round dead zone of `dead` (share of full
 * tilt), then eight sectors, the vertical ones narrower (within 60° of straight up or
 * down) so a run pushed a little low does not read as « down ».
 * @param {number} ax @param {number} ay @param {number} dead
 * @returns {number} {@link STICK} bits.
 */
export function stickDirections(ax, ay, dead) {
  const m = Math.hypot(ax, ay);
  if (!(m > dead)) return 0;
  let bits = 0;
  if (Math.abs(ax) > m * 0.38) bits |= ax < 0 ? STICK.left : STICK.right;
  if (Math.abs(ay) > m * 0.5) bits |= ay < 0 ? STICK.up : STICK.down;
  return bits;
}

/**
 * What each physical key prints on this keyboard: `KeyQ` is « A » on a French AZERTY.
 * Filled from the browser's layout map when it has one, and from every key pressed.
 * @type {Map<string, string>}
 */
export const layout = new Map();
/** Codes the browser's layout map named: key presses never overwrite them. @type {Set<string>} */
const mapped = new Set();
/** Takes the browser's layout map. @param {Iterable<[string, string]>} map */
export function setLayoutMap(map) {
  for (const [code, key] of map) {
    layout.set(code, key);
    mapped.add(code);
  }
}
if (typeof navigator !== 'undefined')
  /** @type {any} */ (navigator).keyboard
    ?.getLayoutMap?.()
    // The browser's map is the reference: it wins over keys learned from presses.
    .then(setLayoutMap)
    .catch(() => {});

/**
 * Learns what a key prints from a key press, when the layout map did not say. A press with
 * Maj, Verr. Maj, AltGr, Ctrl or Meta prints something else (« 1 » for « & », « € » for « E »):
 * ignored. A later plain press corrects a learned key (the player switched layouts).
 * @param {Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'> &
 *   {getModifierState?: (key: string) => boolean}} e
 */
export function learnKey(e) {
  if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || mapped.has(e.code)) return;
  if (e.getModifierState?.('CapsLock')) return;
  if (e.key && [...e.key].length === 1 && e.key !== ' ') layout.set(e.code, e.key);
}

/** Human-readable key name, as printed on the player's keyboard. @param {string} code */
export const keyName = (code) =>
  ({
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
    Space: 'Espace',
    Escape: 'Échap',
    Enter: 'Entrée',
    NumpadEnter: 'Entrée',
    Tab: 'Tab',
    Backspace: 'Retour arrière',
    ShiftLeft: 'Maj',
    ShiftRight: 'Maj droite',
    ControlLeft: 'Ctrl',
    ControlRight: 'Ctrl droite',
    AltLeft: 'Alt',
    AltRight: 'Alt Gr',
  })[code] ??
  layout.get(code)?.toUpperCase() ??
  code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Pavé ');

/** What the player last played with: tips and menus name its buttons. @typedef {'keys' | 'pad' | 'touch'} Device */
/** Gamepad face buttons differ by brand: Xbox-style letters or PlayStation symbols. @typedef {'xbox' | 'ps'} PadKind */

/** Standard-mapping gamepad buttons, Xbox-style letters (A bottom, X left). */
const PAD_NAMES = /** @type {Record<keyof typeof ACTIONS, string>} */ ({
  left: '◀',
  right: '▶',
  up: '▲',
  down: '▼',
  jump: 'A',
  fire: 'X',
  pause: 'Start',
});
/** The same buttons on a PlayStation pad. */
const PS_NAMES = /** @type {Record<keyof typeof ACTIONS, string>} */ ({
  ...PAD_NAMES,
  jump: '✕',
  fire: '□',
  pause: 'Options',
});
/** Every standard-mapping button by index, for a rebound action (AY-1). */
const PAD_BUTTONS = {
  xbox: [
    'A',
    'B',
    'X',
    'Y',
    'LB',
    'RB',
    'LT',
    'RT',
    'Back',
    'Start',
    'L3',
    'R3',
    '▲',
    '▼',
    '◀',
    '▶',
    'Home',
  ],
  ps: [
    '✕',
    '○',
    '□',
    '△',
    'L1',
    'R1',
    'L2',
    'R2',
    'Share',
    'Options',
    'L3',
    'R3',
    '▲',
    '▼',
    '◀',
    '▶',
    'PS',
  ],
};
/** The name of a gamepad button. @param {number} button @param {PadKind} [pad] */
export const padButtonName = (button, pad = 'xbox') =>
  PAD_BUTTONS[pad][button] ?? `Bouton ${button + 1}`;
/** The on-screen touch buttons (index.html, `.touch`). */
const TOUCH_NAMES = /** @type {Record<keyof typeof ACTIONS, string>} */ ({
  left: '◀',
  right: '▶',
  up: '▲',
  down: '▼',
  jump: 'SAUT',
  fire: 'CR',
  pause: '❚❚',
});

/**
 * The name of the control for an action on a device.
 * @param {keyof typeof ACTIONS} action
 * @param {Device} device
 * @param {string} [code] Keyboard: the key bound to the action (default key otherwise).
 * @param {PadKind} [pad]
 * @param {number} [button] Gamepad: the button the player moved the action to (AY-1).
 */
export function controlName(action, device, code, pad = 'xbox', button = -1) {
  if (device === 'touch') return TOUCH_NAMES[action];
  if (device === 'pad')
    return button >= 0 ? padButtonName(button, pad) : (pad === 'ps' ? PS_NAMES : PAD_NAMES)[action];
  return keyName(code || ACTIONS[action]);
}

const PLACEHOLDER = /\{(left|right|up|down|jump|fire|pause)\}/g;

/**
 * Replaces `{jump}`, `{fire}`, `{up}`… in a text with the controls' names.
 * @param {string} text
 * @param {(action: keyof typeof ACTIONS) => string} name
 */
export function fillControls(text, name) {
  return text.replace(PLACEHOLDER, (_, a) => name(/** @type {keyof typeof ACTIONS} */ (a)));
}

/** A PlayStation pad (Sony's USB vendor id, or its name). @param {string} id */
export const padKind = (id) =>
  /054c|playstation|dualshock|dualsense/i.test(id) ? /** @type {const} */ ('ps') : 'xbox';

/** The game's one Input, once built: {@link keyLabel} and {@link fillKeys} read it. @type {Input | null} */
let current = null;

/**
 * The name of the control the player uses for an action right now: their own key,
 * the gamepad button, or the touch button.
 * @param {keyof typeof ACTIONS} action
 */
export const keyLabel = (action) => current?.label(action) ?? keyName(ACTIONS[action]);

/**
 * A text with `{jump}`, `{fire}`, `{up}`… written with the player's own controls.
 * Texts without placeholders come back unchanged.
 * @param {string} text
 */
export const fillKeys = (text) => fillControls(text, keyLabel);

/**
 * A tutorial tip in the player's own controls: the touch wording on the touch pad,
 * the keyboard wording (placeholders filled) on a keyboard or a gamepad.
 * @param {{keys: string, touch: string}} tip
 */
export const tipText = (tip) =>
  fillKeys((current?.device ?? 'keys') === 'touch' ? tip.touch : tip.keys);

export class Input {
  constructor() {
    /** @type {Set<string>} */
    this.held = new Set();
    /** @type {Set<string>} */
    this.taps = new Set();
    /** Presses per action this frame: on a slow frame, two quick presses still count twice. @type {Map<string, number>} */
    this.counts = new Map();
    /** Keyboard keys held down since the last clear(). @type {Set<string>} */
    this.keys = new Set();
    /** Custom bindings: action → key code. @type {Record<string, string>} */
    this.custom = {};
    // Only bindings of known actions to key codes: a damaged save keeps the defaults.
    for (const [a, c] of Object.entries(load(BIND_KEY, {})))
      if (a in ACTIONS && typeof c === 'string' && c) this.custom[a] = c;
    /** Waiting for a key to bind. @type {((code: string) => void) | null} */
    this.capture = null;
    /** Gamepad dead zone and rebound buttons (AY-1). */
    this.padPrefs = readPadPrefs(load(PAD_KEY, {}));
    /** Waiting for a gamepad button to bind (-1: cancelled with B). @type {((button: number) => void) | null} */
    this.padCapture = null;
    /** Gamepad buttons down last frame, by index, for the capture. @type {boolean[]} */
    this.padDown = [];
    /** Gamepad buttons held last frame. @type {Set<string>} */
    this.padHeld = new Set();
    /** pollGamepad's scratch set, swapped with padHeld each frame. @type {Set<string>} */
    this.padNow = new Set();
    /** Gamepad buttons to ignore until released. @type {Set<string>} */
    this.padBlocked = new Set();
    /** What the player last used. @type {Device} */
    this.device =
      typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
        ? 'touch'
        : 'keys';
    /** @type {PadKind} */
    this.pad = 'xbox';
    /** Called when the player switches device (keyboard, gamepad, touch). @type {Array<() => void>} */
    this.deviceListeners = [];
    current = this;
    if (typeof document !== 'undefined') document.body.dataset.device = this.device;

    addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
      learnKey(e);
      if (this.capture) {
        e.preventDefault();
        const done = this.capture;
        this.capture = null;
        // Escape cancels the rebinding instead of taking Escape's place.
        done(e.code === 'Escape' ? '' : e.code);
        return;
      }
      document.body.classList.remove('padnav');
      const k = this.actionFor(e.code);
      if (k) this.setDevice('keys');
      if (!k) return;
      // On a focused menu button, Enter and Space press the button as usual
      // (in play they stay game keys, even if the mute button kept focus).
      const target = /** @type {HTMLElement | null} */ (e.target);
      if (
        (k === 'confirm' || k === 'jump') &&
        document.body.dataset.screen !== 'play' &&
        target?.closest?.('button, input, select, summary')
      ) {
        // A held key presses a button once, not on every auto-repeat.
        if (e.repeat) e.preventDefault();
        return;
      }
      // Sliders and lists keep their left/right arrows; up/down always move focus.
      if ((k === 'left' || k === 'right') && target?.closest?.('input, select')) return;
      e.preventDefault();
      // A key still held from before clear() (say, Space on the last dialogue
      // line) stays ignored until it is pressed again.
      if (e.repeat && !this.keys.has(e.code)) return;
      this.keys.add(e.code);
      if (!e.repeat) this.tap(k);
      this.held.add(k);
    });
    addEventListener('keyup', (/** @type {KeyboardEvent} */ e) => {
      this.keys.delete(e.code);
      const k = this.actionFor(e.code);
      // Two keys on one action (← and Q): releasing one keeps the other going.
      if (k && ![...this.keys].some((c) => this.actionFor(c) === k)) this.held.delete(k);
    });
    addEventListener('blur', () => {
      this.held.clear();
      this.keys.clear();
    });
    // The gamepad focus ring only shows until the mouse or a finger takes over.
    addEventListener('pointerdown', () => document.body.classList.remove('padnav'));
    this.bindTouch();
  }

  /** @param {string} code */
  actionFor(code) {
    for (const [action, c] of Object.entries(this.custom)) if (c === code) return action;
    return KEYMAP[code];
  }

  /** The key shown for an action. @param {keyof typeof ACTIONS} action */
  binding(action) {
    return this.custom[action] ?? ACTIONS[action];
  }

  /** The name of the control for an action on the device in use. @param {keyof typeof ACTIONS} action */
  label(action) {
    return controlName(action, this.device, this.binding(action), this.pad, this.padButton(action));
  }

  /** The button a player moved a gamepad action to, or -1. @param {string} action */
  padButton(action) {
    return action === 'jump' || action === 'fire' ? this.padPrefs[action] : -1;
  }

  /** The stick's dead zone: « Faible », « Moyenne » or « Forte ». @param {DeadZone} dead */
  setDeadZone(dead) {
    if (!(dead in DEAD_ZONES)) return;
    this.padPrefs.dead = dead;
    store(PAD_KEY, this.padPrefs);
  }

  /**
   * Moves a gamepad action to a button; the other action gives it up. B, Start, Back and
   * the d-pad stay where they are. Returns false when the button cannot be taken.
   * @param {keyof typeof PAD_ACTIONS} action @param {number} button
   */
  bindPad(action, button) {
    if (!(action in PAD_ACTIONS) || PAD_FIXED.has(button) || !(button >= 0 && button <= PAD_LAST))
      return false;
    const other = action === 'jump' ? 'fire' : 'jump';
    const otherButtons = this.padPrefs[other] >= 0 ? [this.padPrefs[other]] : PAD_ACTIONS[other];
    if (otherButtons.includes(/** @type {never} */ (button)))
      this.padPrefs[other] =
        this.padPrefs[action] >= 0 ? this.padPrefs[action] : PAD_ACTIONS[action][0];
    this.padPrefs[action] = button;
    store(PAD_KEY, this.padPrefs);
    return true;
  }

  resetPad() {
    this.padPrefs = readPadPrefs({});
    store(PAD_KEY, this.padPrefs);
  }

  /** @param {Device} device */
  setDevice(device) {
    if (device === this.device) return;
    this.device = device;
    document.body.dataset.device = device;
    for (const f of this.deviceListeners) f();
  }

  /** @param {keyof typeof ACTIONS} action @param {string} code */
  bind(action, code) {
    for (const [a, c] of Object.entries(this.custom)) if (c === code) delete this.custom[a];
    this.custom[action] = code;
    store(BIND_KEY, this.custom);
  }

  resetBindings() {
    this.custom = {};
    store(BIND_KEY, {});
  }

  /**
   * Touch pads: a finger can slide from one button to the next (run → jump)
   * without lifting, like on a real pad.
   */
  bindTouch() {
    /** Button under each finger. @type {Map<number, HTMLElement>} */
    const fingers = new Map();
    const refresh = () => {
      const down = new Set([...fingers.values()]);
      for (const b of document.querySelectorAll('[data-key]')) {
        const el = /** @type {HTMLElement} */ (b);
        const k = el.dataset.key ?? '';
        const on = down.has(el);
        if (on && !el.classList.contains('down')) this.tap(k);
        el.classList.toggle('down', on);
        if (on) this.held.add(k);
      }
      for (const b of document.querySelectorAll('[data-key]:not(.down)')) {
        const k = /** @type {HTMLElement} */ (b).dataset.key ?? '';
        if (![...down].some((d) => d.dataset.key === k)) this.held.delete(k);
      }
    };
    /** @param {PointerEvent} e */
    const at = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-key]');
      return /** @type {HTMLElement | null} */ (el);
    };
    for (const pad of document.querySelectorAll('.touch .pad')) {
      pad.addEventListener('pointerdown', (ev) => {
        const e = /** @type {PointerEvent} */ (ev);
        const el = at(e);
        if (!el) return;
        e.preventDefault();
        this.setDevice('touch');
        /** @type {HTMLElement} */ (pad).setPointerCapture(e.pointerId);
        fingers.set(e.pointerId, el);
        refresh();
      });
      pad.addEventListener('pointermove', (ev) => {
        const e = /** @type {PointerEvent} */ (ev);
        if (!fingers.has(e.pointerId)) return;
        const el = at(e);
        if (el && el !== fingers.get(e.pointerId)) {
          fingers.set(e.pointerId, el);
          refresh();
        }
      });
      for (const type of ['pointerup', 'pointercancel'])
        pad.addEventListener(type, (ev) => {
          fingers.delete(/** @type {PointerEvent} */ (ev).pointerId);
          refresh();
        });
    }
  }

  /**
   * Standard-mapping gamepads: stick (dead zone from the options) or d-pad, A jump, X or Y
   * fire (both movable, AY-1), B back, Start pause. Called every frame: allocates
   * nothing (the first connected pad by index, two sets swapped in turn).
   */
  pollGamepad() {
    const pads = navigator.getGamepads?.();
    let pad = /** @type {Gamepad | null} */ (null);
    if (pads) for (let i = 0; i < pads.length && !pad; i++) pad = pads[i];
    if (!pad) return;
    // Options: the next button pressed takes the action (B cancels).
    if (this.padCapture) {
      let hit = -1;
      for (let i = 0; i < pad.buttons.length; i++) {
        const down = padPressed(pad, i);
        if (down && !this.padDown[i] && hit < 0) hit = i;
        this.padDown[i] = down;
      }
      if (hit >= 0) {
        const done = this.padCapture;
        this.padCapture = null;
        done(hit === 1 ? -1 : hit);
        // The button that answered, even one the binding refused (Start, the d-pad), and
        // any other held then, press nothing until released (QA-13: Start closed the options).
        this.padBlocked = new Set(PAD_EVERY);
      }
      return;
    }
    for (let i = 0; i < pad.buttons.length; i++) this.padDown[i] = padPressed(pad, i);
    const stick = stickDirections(
      pad.axes[0] ?? 0,
      pad.axes[1] ?? 0,
      DEAD_ZONES[this.padPrefs.dead],
    );
    const { jump, fire } = this.padPrefs;
    const now = this.padNow;
    now.clear();
    if (stick & STICK.left || padPressed(pad, 14)) now.add('left');
    if (stick & STICK.right || padPressed(pad, 15)) now.add('right');
    if (stick & STICK.up || padPressed(pad, 12)) now.add('up');
    if (stick & STICK.down || padPressed(pad, 13)) now.add('down');
    if (jump >= 0 ? padPressed(pad, jump) : padPressed(pad, 0)) now.add('jump');
    if (fire >= 0 ? padPressed(pad, fire) : padPressed(pad, 2) || padPressed(pad, 3))
      now.add('fire');
    if (padPressed(pad, 1)) now.add('back');
    if (padPressed(pad, 9)) now.add('pause');
    if (padPressed(pad, 0)) now.add('confirm');
    // Buttons still held across a screen change are ignored until released.
    for (const k of this.padBlocked) if (!now.has(k)) this.padBlocked.delete(k);
    for (const k of this.padBlocked) now.delete(k);
    for (const k of now)
      if (!this.padHeld.has(k)) {
        this.tap(k);
        document.body.classList.add('padnav');
        this.pad = padKind(pad.id);
        this.setDevice('pad');
      }
    for (const k of this.padHeld) if (!now.has(k)) this.held.delete(k);
    for (const k of now) this.held.add(k);
    this.padNow = this.padHeld;
    this.padHeld = now;
  }

  /** @returns {import('../game/sim.js').Input} */
  state() {
    const h = this.held;
    return {
      left: h.has('left'),
      right: h.has('right'),
      up: h.has('up'),
      down: h.has('down'),
      jump: h.has('jump'),
      fire: h.has('fire'),
    };
  }

  /** @param {string} action */
  pressed(action) {
    return this.taps.has(action);
  }

  /** How many times an action was pressed this frame. @param {string} action */
  presses(action) {
    return this.counts.get(action) ?? 0;
  }

  /** @param {string} action */
  tap(action) {
    this.taps.add(action);
    this.counts.set(action, this.presses(action) + 1);
  }

  /** Call once per rendered frame, after reading taps. */
  endFrame() {
    this.taps.clear();
    this.counts.clear();
  }

  /**
   * A screen change: one-shot presses are dropped, and a key or button still held
   * (Space on the last dialogue line) is ignored until pressed again, except the
   * directions: a run held through the last line goes on in play.
   */
  clear() {
    for (const k of this.held) if (!KEEP_HELD.has(k)) this.held.delete(k);
    this.taps.clear();
    this.counts.clear();
    for (const c of this.keys) if (!KEEP_HELD.has(this.actionFor(c) ?? '')) this.keys.delete(c);
    this.padBlocked = new Set([...this.padHeld].filter((k) => !KEEP_HELD.has(k)));
  }
}
