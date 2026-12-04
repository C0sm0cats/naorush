import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  Input,
  controlName,
  fillControls,
  fillKeys,
  keyLabel,
  keyName,
  layout,
  learnKey,
  padKind,
  setLayoutMap,
  tipText,
} from '../src/app/input.js';
import { LEVELS } from '../src/data/levels/index.js';

const PLACEHOLDER = /\{(\w+)\}/g;

describe('control names (AM-2)', () => {
  it('names each action on the keyboard, the gamepad and the touch pad', () => {
    expect(controlName('jump', 'keys')).toBe('Espace');
    expect(controlName('fire', 'keys')).toBe('X');
    expect(controlName('jump', 'keys', 'KeyL')).toBe('L');
    expect(controlName('jump', 'pad')).toBe('A');
    expect(controlName('jump', 'pad', 'Space', 'ps')).toBe('✕');
    expect(controlName('fire', 'touch')).toBe('CR');
    expect(controlName('jump', 'touch')).toBe('SAUT');
    for (const a of /** @type {(keyof typeof ACTIONS)[]} */ (Object.keys(ACTIONS)))
      for (const d of /** @type {const} */ (['keys', 'pad', 'touch']))
        expect(controlName(a, d)).toMatch(/\S/);
  });

  it('prints the key a French keyboard shows, not the QWERTY position', () => {
    expect(keyName('KeyQ')).toBe('Q');
    layout.set('KeyQ', 'a');
    expect(keyName('KeyQ')).toBe('A');
    layout.delete('KeyQ');
    expect(keyName('Numpad5')).toBe('Pavé 5');
    expect(keyName('ShiftLeft')).toBe('Maj');
  });

  it('learns a key from a plain press only, and never over the browser’s map', () => {
    const press = (/** @type {Partial<KeyboardEvent>} */ e) =>
      learnKey({
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        ...e,
        code: e.code ?? '',
        key: e.key ?? '',
      });
    press({ code: 'Digit1', key: '1', shiftKey: true });
    press({ code: 'KeyE', key: '€', altKey: true, ctrlKey: true });
    expect(layout.has('Digit1')).toBe(false);
    expect(layout.has('KeyE')).toBe(false);
    press({ code: 'Digit1', key: '&' });
    expect(keyName('Digit1')).toBe('&');
    // Maj held: ignored. A plain press later is the truth (RV-8: the player switched layouts).
    press({ code: 'Digit1', key: '1', shiftKey: true });
    expect(keyName('Digit1')).toBe('&');
    press({ code: 'Digit1', key: '1' });
    expect(keyName('Digit1')).toBe('1');
    // The browser's own map always wins over presses.
    setLayoutMap([['Digit2', 'é']]);
    press({ code: 'Digit2', key: '2' });
    expect(keyName('Digit2')).toBe('É');
    layout.delete('Digit1');
    layout.delete('Digit2');
  });

  it('caps lock does not teach an uppercase key', () => {
    // RV-8: Verr. Maj on a French keyboard prints « 1 » on the « & » key (Linux, macOS).
    /** @param {string} code @param {string} key @param {boolean} caps */
    const press = (code, key, caps) =>
      learnKey({
        code,
        key,
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        getModifierState: (/** @type {string} */ m) => m === 'CapsLock' && caps,
      });
    press('Digit3', '3', true);
    expect(layout.has('Digit3')).toBe(false);
    press('Digit3', '"', false);
    expect(keyName('Digit3')).toBe('"');
    press('Digit3', '3', true);
    expect(keyName('Digit3')).toBe('"');
    layout.delete('Digit3');
  });

  it('tells a PlayStation pad from the others', () => {
    expect(padKind('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)')).toBe('ps');
    expect(padKind('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe('xbox');
  });

  it('fills placeholders and leaves other text alone', () => {
    const name = (/** @type {string} */ a) => `<${a}>`;
    expect(fillControls('{jump} puis {fire}, {nope}', name)).toBe('<jump> puis <fire>, {nope}');
    expect(fillKeys('Sans touche.')).toBe('Sans touche.');
    expect(keyLabel('jump')).toBe('Espace');
  });

  it('words tips for the keyboard before any Input exists', () => {
    expect(tipText({ keys: '{fire} : un CR.', touch: 'CR : un CR.' })).toBe('X : un CR.');
  });

  it('only uses placeholders that name a real action in the stage tips', () => {
    for (const level of LEVELS)
      for (const tip of level.tips ?? [])
        for (const text of [tip.keys, tip.touch])
          for (const [, a] of text.matchAll(PLACEHOLDER)) expect(Object.keys(ACTIONS)).toContain(a);
  });

  it('never writes a fixed key in the keyboard tips: a rebound key or a gamepad would lie', () => {
    for (const level of LEVELS)
      for (const tip of level.tips ?? []) expect(tip.keys).not.toMatch(/Espace|\bX\b|[←→↑↓]/);
  });
});

describe('sound captions (IN6)', async () => {
  // options.js reads the system preferences when it loads.
  if (typeof globalThis.matchMedia !== 'function')
    Object.assign(globalThis, { matchMedia: () => ({ matches: false }) });
  const { captionFor, prefs } = await import('../src/app/options.js');
  it('is off by default and names a warning after the thing that makes it, with a direction', () => {
    expect(prefs.captions).toBe(false);
    const things = [
      { kind: 'printer', x: 20, y: 3 },
      { kind: 'ticket', x: 20.5, y: 3 },
    ];
    expect(captionFor({ type: 'telegraph', x: 20.2, y: 4 }, things, 10)).toBe(
      '[Imprimante qui chauffe →]',
    );
    expect(captionFor({ type: 'telegraph', x: 20.2, y: 4 }, things, 30)).toBe(
      '[← Imprimante qui chauffe]',
    );
    expect(captionFor({ type: 'crack', x: 10.5, y: 3 }, [], 10)).toBe('[Dalle qui craque]');
  });
  it('stays quiet for everyday sounds and says « Alerte » for an unknown source', () => {
    expect(captionFor({ type: 'jump', x: 1, y: 1 }, [], 1)).toBe('');
    expect(captionFor({ type: 'ticket', x: 1, y: 1 }, [], 1)).toBe('');
    expect(
      captionFor({ type: 'telegraph', x: 50, y: 3 }, [{ kind: 'printer', x: 20, y: 3 }], 10),
    ).toBe('[Alerte →]');
  });
  it('names the directors’ new attacks after their cause, and the off-screen warning', () => {
    const boss = [{ kind: 'boss', x: 20, y: 3 }];
    expect(captionFor({ type: 'telegraph', x: 20, y: 4, cause: 'tracking' }, boss, 10)).toBe(
      '[La supervision te suit →]',
    );
    expect(captionFor({ type: 'telegraph', x: 20, y: 4, cause: 'encore' }, boss, 30)).toBe(
      '[← Le public en redemande]',
    );
    expect(captionFor({ type: 'telegraph', x: 20, y: 4 }, boss, 20)).toBe(
      '[Le directeur prépare son argument]',
    );
    expect(captionFor({ type: 'cableWarn', x: 5, y: 1, cause: 'maintenance' }, [], 5)).toBe(
      '[Maintenance : sol sous tension]',
    );
    for (const type of ['fan', 'slam', 'teleport', 'consult', 'incoming'])
      expect(captionFor({ type, x: 1, y: 1 }, [], 1), type).not.toBe('');
  });
});

describe('the device in use (AM-2)', () => {
  it('rewords tips when the player picks up a gamepad or the touch pad', () => {
    /** @type {Record<string, string>} */
    const dataset = {};
    Object.assign(globalThis, {
      addEventListener: () => {},
      matchMedia: () => ({ matches: false }),
      document: {
        body: { dataset, classList: { remove() {}, add() {} } },
        querySelectorAll: () => [],
      },
    });
    const input = new Input();
    input.custom = { jump: 'KeyL' };
    const tip = { keys: '{jump} : saute.', touch: 'SAUT : saute.' };
    expect(tipText(tip)).toBe('L : saute.');
    let told = 0;
    input.deviceListeners.push(() => told++);
    input.setDevice('pad');
    expect(dataset.device).toBe('pad');
    expect(tipText(tip)).toBe('A : saute.');
    input.pad = 'ps';
    expect(tipText(tip)).toBe('✕ : saute.');
    input.setDevice('touch');
    expect(tipText(tip)).toBe('SAUT : saute.');
    expect(told).toBe(2);
  });
});

describe('screen changes (UI-2)', () => {
  /** Listeners the Input adds to the window. @type {Record<string, Function>} */
  const on = {};
  /** @param {string} code @param {boolean} [repeat] */
  const key = (code, repeat = false) => ({
    code,
    key: code,
    repeat,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    target: null,
    preventDefault() {},
  });
  const make = () => {
    Object.assign(globalThis, {
      addEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => (on[t] = f),
      matchMedia: () => ({ matches: false }),
      document: {
        body: { dataset: { screen: 'talk' }, classList: { remove() {}, add() {} } },
        querySelectorAll: () => [],
      },
    });
    return new Input();
  };

  it('keeps a held direction through a screen change, not a held jump', () => {
    const input = make();
    // → and Space held on the last dialogue line; Space closes it, the game starts.
    on.keydown(key('ArrowRight'));
    on.keydown(key('Space'));
    input.clear();
    document.body.dataset.screen = 'play';
    expect(input.state().right).toBe(true);
    expect(input.state().jump).toBe(false);
    // The keyboard's auto-repeat goes on: the run goes on, the jump stays off.
    on.keydown(key('ArrowRight', true));
    on.keydown(key('Space', true));
    expect(input.state().right).toBe(true);
    expect(input.state().jump).toBe(false);
    expect(input.pressed('jump')).toBe(false);
    // Released, it stops; pressed again, Space jumps.
    on.keyup(key('ArrowRight'));
    expect(input.state().right).toBe(false);
    on.keyup(key('Space'));
    on.keydown(key('Space'));
    expect(input.state().jump).toBe(true);
  });

  it('does the same with a gamepad', () => {
    const input = make();
    /** @type {{pressed: boolean}[]} */
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
    const pad = { id: 'Xbox', axes: [1, 0], buttons };
    buttons[0].pressed = true;
    const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [pad] },
      configurable: true,
    });
    try {
      input.pollGamepad();
      input.clear();
      input.pollGamepad();
      expect(input.state().right).toBe(true);
      expect(input.state().jump).toBe(false);
      buttons[0].pressed = false;
      input.pollGamepad();
      buttons[0].pressed = true;
      input.pollGamepad();
      expect(input.state().jump).toBe(true);
    } finally {
      if (nav) Object.defineProperty(globalThis, 'navigator', nav);
    }
  });
});

describe('gamepad dead zone and buttons (AY-1)', () => {
  /** @type {Record<string, string>} */
  let saved = {};
  /** @type {{pressed: boolean}[]} */
  let buttons = [];
  const pad = { id: 'Xbox', axes: [0, 0], buttons: /** @type {{pressed: boolean}[]} */ ([]) };
  /** @param {Record<string, unknown>} [save] Saved entries, as JSON. */
  const make = (save = {}) => {
    saved = Object.fromEntries(Object.entries(save).map(([k, v]) => [k, JSON.stringify(v)]));
    buttons = Array.from({ length: 17 }, () => ({ pressed: false }));
    pad.buttons = buttons;
    pad.axes = [0, 0];
    Object.assign(globalThis, {
      addEventListener: () => {},
      matchMedia: () => ({ matches: false }),
      localStorage: {
        getItem: (/** @type {string} */ k) => saved[k] ?? null,
        setItem: (/** @type {string} */ k, /** @type {string} */ v) => (saved[k] = v),
      },
      document: {
        body: { dataset: { screen: 'play' }, classList: { remove() {}, add() {} } },
        querySelectorAll: () => [],
      },
    });
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [pad] },
      configurable: true,
    });
    return new Input();
  };
  /** @param {Input} input @param {number} ax @param {number} ay */
  const stick = (input, ax, ay) => {
    pad.axes = [ax, ay];
    input.pollGamepad();
    const s = input.state();
    return ['left', 'right', 'up', 'down'].filter((k) => s[/** @type {'left'} */ (k)]).join(' ');
  };

  it('reads a rebound pad button and a wider dead zone, and old saves still load', () => {
    // A save from before AY-1: key bindings only. Everything works as it did.
    const old = make({ 'naorush.keys': { jump: 'KeyL' } });
    expect(old.binding('jump')).toBe('KeyL');
    expect(old.padPrefs).toEqual({ dead: 'mid', jump: -1, fire: -1 });
    expect(stick(old, 0.9, 0)).toBe('right');
    buttons[0].pressed = true;
    old.pollGamepad();
    expect(old.state().jump).toBe(true);
    // A drifting stick (0.45 at rest) wants a strong dead zone; a light thumb a weak one.
    const strong = make({ 'naorush.pad': { dead: 'high' } });
    expect(stick(strong, 0.45, 0)).toBe('');
    const weak = make({ 'naorush.pad': { dead: 'low' } });
    expect(stick(weak, 0.3, 0)).toBe('right');
    // Jump moved to RB, fire to A.
    const moved = make({ 'naorush.pad': { jump: 5, fire: 0 } });
    buttons[5].pressed = true;
    moved.pollGamepad();
    expect(moved.state().jump).toBe(true);
    expect(moved.state().fire).toBe(false);
    buttons[5].pressed = false;
    buttons[0].pressed = true;
    moved.pollGamepad();
    expect(moved.state()).toMatchObject({ jump: false, fire: true });
    moved.setDevice('pad');
    expect(moved.label('jump')).toBe('RB');
    moved.pad = 'ps';
    expect(moved.label('fire')).toBe('✕');
    // A damaged save never breaks the pad: back to the defaults.
    for (const bad of [
      { dead: 'énorme', jump: 9, fire: 'X' },
      { jump: 4, fire: 4 },
      [1, 2],
      'high',
      { jump: 1.5, fire: -3 },
    ])
      expect(make({ 'naorush.pad': bad }).padPrefs).toEqual({ dead: 'mid', jump: -1, fire: -1 });
  });

  it('reads the stick in eight sectors: a run pushed a little low stays a run', () => {
    const input = make();
    expect(stick(input, 0.9, 0.4)).toBe('right');
    expect(stick(input, -0.9, -0.4)).toBe('left');
    expect(stick(input, 0.7, 0.7)).toBe('right down');
    expect(stick(input, 0.1, -0.9)).toBe('up');
    // Inside the dead zone, even on a diagonal: nothing.
    expect(stick(input, 0.2, 0.2)).toBe('');
  });

  it('binds the next button pressed, swaps a taken one, and keeps B and Start', () => {
    const input = make();
    buttons[0].pressed = true;
    input.pollGamepad();
    /** @type {number[]} */
    const got = [];
    input.padCapture = (b) => got.push(b);
    // A, still held from opening the row, does not answer; RB does.
    input.pollGamepad();
    expect(got).toEqual([]);
    buttons[5].pressed = true;
    input.pollGamepad();
    expect(got).toEqual([5]);
    expect(input.padCapture).toBe(null);
    // B cancels.
    input.padCapture = (b) => got.push(b);
    buttons[1].pressed = true;
    input.pollGamepad();
    expect(got).toEqual([5, -1]);
    expect(input.bindPad('jump', 9)).toBe(false);
    expect(input.bindPad('jump', 1)).toBe(false);
    // Jump on X: fire (X or Y) gives it up and takes A.
    expect(input.bindPad('jump', 2)).toBe(true);
    expect(input.padPrefs).toMatchObject({ jump: 2, fire: 0 });
    expect(JSON.parse(saved['naorush.pad'])).toMatchObject({ jump: 2, fire: 0 });
    input.setDeadZone('high');
    expect(JSON.parse(saved['naorush.pad']).dead).toBe('high');
    input.resetPad();
    expect(input.padPrefs).toEqual({ dead: 'mid', jump: -1, fire: -1 });
  });

  it('Start or the d-pad answering « press a button » never pauses nor moves (QA-13)', () => {
    const input = make();
    for (const [button, action] of /** @type {const} */ ([
      [9, 'pause'],
      [13, 'down'],
      [0, 'confirm'],
    ])) {
      /** @type {number[]} */
      const got = [];
      input.padCapture = (b) => got.push(b);
      buttons[button].pressed = true;
      input.pollGamepad();
      expect(got).toEqual([button]);
      input.endFrame();
      // Still held on the next frames: the options must not close, nor the focus move.
      for (let i = 0; i < 3; i++) {
        input.pollGamepad();
        expect(input.pressed(action), `${action} ${i}`).toBe(false);
        input.endFrame();
      }
      // Released then pressed again: it works as usual.
      buttons[button].pressed = false;
      input.pollGamepad();
      buttons[button].pressed = true;
      input.pollGamepad();
      expect(input.pressed(action)).toBe(true);
      buttons[button].pressed = false;
      input.pollGamepad();
      input.endFrame();
    }
  });

  it('polls the pad every frame without allocating (no Set, no array copy)', () => {
    const input = make();
    buttons[0].pressed = true;
    pad.axes = [1, 0];
    // Every Set built and every copy of the pad list while polling is counted.
    const RealSet = globalThis.Set;
    let sets = 0,
      copies = 0;
    const list = [null, pad];
    Object.defineProperty(list, Symbol.iterator, {
      value() {
        copies++;
        return Array.prototype[Symbol.iterator].call(this);
      },
    });
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => list },
      configurable: true,
    });
    globalThis.Set = class extends RealSet {
      /** @param {any[]} a */
      constructor(...a) {
        super(...a);
        sets++;
      }
    };
    try {
      for (let i = 0; i < 60; i++) {
        buttons[0].pressed = i % 2 === 0;
        input.pollGamepad();
        input.endFrame();
      }
    } finally {
      globalThis.Set = RealSet;
    }
    expect({ sets, copies }).toEqual({ sets: 0, copies: 0 });
    // Still read right: the stick runs, A pressed again jumps.
    expect(input.state().right).toBe(true);
    buttons[0].pressed = true;
    input.pollGamepad();
    expect(input.state().jump).toBe(true);
  });
});
