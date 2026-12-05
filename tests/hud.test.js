import { beforeEach, describe, expect, it } from 'vitest';

/**
 * A small stand-in for the DOM: just what the HUD and the results card touch.
 * @typedef {ReturnType<typeof fakeEl>} FakeEl
 */
function fakeEl(tag = 'div') {
  /** @type {Record<string, string>} */
  const attrs = {};
  const node = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    innerHTML: '',
    hidden: false,
    tabIndex: 0,
    /** @type {Record<string, string>} */
    dataset: {},
    /** @type {Record<string, Function[]>} */
    listeners: {},
    /** @param {string} type @param {Function} f */
    addEventListener(type, f) {
      (node.listeners[type] ??= []).push(f);
    },
    /** @param {string} type @param {any} e */
    dispatch(type, e) {
      for (const f of node.listeners[type] ?? []) f(e);
    },
    focused: false,
    focus() {
      node.focused = true;
    },
    /** @type {(() => void) | null} */
    onclick: null,
    click() {
      node.onclick?.();
    },
    offsetHeight: 40,
    offsetWidth: 200,
    /** @type {any[]} */
    children: [],
    /** @type {any} */
    parent: null,
    style: { transform: '', width: '', setProperty() {} },
    get classList() {
      const list = () => node.className.split(/\s+/).filter(Boolean);
      const add = (/** @type {string[]} */ ...c) => {
        node.className = [...new Set([...list(), ...c])].join(' ');
      };
      const remove = (/** @type {string[]} */ ...c) => {
        node.className = list()
          .filter((x) => !c.includes(x))
          .join(' ');
      };
      return {
        add,
        remove,
        contains: (/** @type {string} */ c) => list().includes(c),
        toggle(/** @type {string} */ c, /** @type {boolean} */ force) {
          const on = force ?? !list().includes(c);
          if (on) add(c);
          else remove(c);
          return on;
        },
      };
    },
    /** @param {string} k @param {unknown} v */
    setAttribute(k, v) {
      attrs[k] = String(v);
    },
    /** @param {string} k */
    getAttribute(k) {
      return attrs[k] ?? null;
    },
    /** @param {any[]} c */
    replaceChildren(...c) {
      node.children = c;
      for (const x of c) x.parent = node;
    },
    /** @param {any[]} c */
    append(...c) {
      node.children.push(...c);
      for (const x of c) x.parent = node;
    },
    /** @param {any[]} c */
    prepend(...c) {
      node.children.unshift(...c);
      for (const x of c) x.parent = node;
    },
    /** @param {any} n */
    before(n) {
      const sibs = node.parent.children;
      sibs.splice(sibs.indexOf(node), 0, n);
      n.parent = node.parent;
    },
    get previousElementSibling() {
      const sibs = node.parent?.children ?? [];
      return sibs[sibs.indexOf(node) - 1] ?? null;
    },
    /** Visible text, children included. @returns {string} */
    get text() {
      return node.children.length
        ? node.children.map((c) => c.text ?? c.textContent).join('')
        : node.textContent;
    },
  };
  return node;
}

/** @type {Record<string, FakeEl>} */
let els = {};
/** @type {Record<string, string>} */
let saved = {};
Object.assign(globalThis, {
  matchMedia: () => ({ matches: false }),
  innerHeight: 800,
  localStorage: {
    getItem: (/** @type {string} */ k) => saved[k] ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => (saved[k] = v),
  },
  document: {
    body: fakeEl('body'),
    getElementById: (/** @type {string} */ id) => (els[id] ??= fakeEl()),
    createElement: (/** @type {string} */ tag) => fakeEl(tag),
    createTextNode: (/** @type {string} */ text) => ({ textContent: text }),
  },
});

const { DEATH_CAUSES, Hud, agree, deathLine, keyLine } = await import('../src/app/hud.js');
const { LETHAL } = await import('../src/game/world.js');
const { Pauser, autoRoll, readingOrder, renderChapters, renderCredits, renderTrophies, trapTab } =
  await import('../src/app/menus.js');
const { buildResults, gapText, readMedal, renderResults, secretsFound } =
  await import('../src/app/results.js');
const { LEVELS } = await import('../src/data/levels/index.js');

beforeEach(() => {
  els = {};
  saved = {};
  Object.assign(globalThis, { innerHeight: 800 });
});

/** A sim with just what the HUD reads. @param {Record<string, unknown>} [o] */
const sim = (o = {}) =>
  /** @type {import('../src/game/sim.js').Sim} */ (
    /** @type {unknown} */ ({
      maxHearts: 3,
      hero: { hearts: 3, x: 10, y: 1 },
      tickets: 0,
      ammo: 3,
      hasKey: false,
      things: [],
      time: 0,
      boss: null,
      bossActive: false,
      bossDone: false,
      ...o,
    })
  );
const LEVEL = { rooms: ['Hall'], roomW: 20, keyLabel: 'Badge' };
/** Two rooms of 20 tiles: x 25 is in the second. */
const LEVEL2 = { rooms: ['Hall', 'Couloir'], roomW: 20, keyLabel: 'Badge' };
/** @param {string} type @param {number} [x] @param {number} [y] @param {string} [cause] */
const ev = (type, x = 10, y = 1, cause) => ({ type, x, y, cause });
/** @param {InstanceType<typeof Hud>} hud */
const showing = (hud) => hud.toastEl.classList.contains('show');
/** A boss fight in progress, the boss in a given state. @param {string} state */
const fightSim = (state) =>
  sim({
    boss: { id: 'techServicesDirector', hp: 6, arena: [80, 99] },
    bossActive: true,
    things: [{ kind: 'boss', alive: true, x: 90, y: 1, hp: 6, phase: 1, state, t: 0 }],
  });

describe('hud toasts', () => {
  it('count down with tick() on any screen, without update()', () => {
    const hud = new Hud();
    hud.trophy('Fouineur');
    expect(showing(hud)).toBe(true);
    expect(hud.toastEl.classList.contains('trophy')).toBe(true);
    for (let i = 0; i < 60; i++) hud.tick(0.05);
    expect(showing(hud)).toBe(false);
    expect(hud.toastEl.classList.contains('trophy')).toBe(false);
  });

  it('count once per frame when both tick() and update() run', () => {
    const hud = new Hud();
    hud.toast('Court');
    hud.tick(1.5);
    hud.update(1.5, sim(), LEVEL, {});
    expect(showing(hud)).toBe(true);
    hud.tick(1.5);
    expect(showing(hud)).toBe(false);
  });

  it('still count down in update() alone', () => {
    const hud = new Hud();
    hud.toast('Court');
    hud.update(3, sim(), LEVEL, {});
    expect(showing(hud)).toBe(false);
  });

  it('are one short line, gone within 2.5 s, on short screens', () => {
    Object.assign(globalThis, { innerHeight: 360 });
    const hud = new Hud();
    hud.event(ev('invite'));
    expect(hud.toastEl.textContent).toBe('Invitation visio : saute-la, ou un CR.');
    expect(hud.toastTime).toBeLessThanOrEqual(2.5);
    hud.event(ev('meeting'));
    expect(hud.toastEl.textContent.length).toBeLessThan(45);
  });
});

describe('death toasts', () => {
  it('words the death toast after its cause', () => {
    // JN-5: a fall into the void said « Court-circuit ! » under a post-it « Le vide ».
    const said = (/** @type {string} */ cause, short = false) => {
      Object.assign(globalThis, { innerHeight: short ? 360 : 900 });
      const hud = new Hud();
      // The DOM stand-in is shared between HUDs: start from a blank toast.
      hud.clearToast();
      hud.event(ev('zap', 10, 1));
      hud.event(ev('death', 10, 1, cause));
      return showing(hud) ? hud.toastEl.textContent : '';
    };
    expect(said('cables')).toMatch(/^Court-circuit !/);
    expect(said('void')).not.toMatch(/circuit/i);
    expect(said('void')).toMatch(/vide/);
    for (const cause of ['cables', 'void']) {
      expect(said(cause)).toMatch(/Retour au dernier badge Chronotime\.$/);
      expect(said(cause, true)).toMatch(/Retour au badge\.$/);
      expect(said(cause, true).length).toBeLessThan(45);
    }
    expect(said('void', true)).not.toMatch(/circuit/i);
    // A cause with no words of its own: the neutral line, never a short circuit.
    expect(deathLine('mystery')).toBe('Retour au dernier badge Chronotime.');
    expect(deathLine('mystery', true)).toBe('Retour au badge.');
    expect(deathLine('trapdoor')).toMatch(/trappe/);
    expect(deathLine('trapdoor', true).length).toBeLessThan(45);
    expect(deathLine(undefined)).toBe('Retour au dernier badge Chronotime.');
    expect(deathLine('fall')).not.toMatch(/circuit/i);
    // A knock that empties the hearts is a game over, not a trip back to the badge.
    expect(said('chair')).toBe('');
    // A boss fight keeps it: the player must know where they come back.
    const hud = new Hud();
    hud.fight = true;
    hud.event(ev('death', 10, 1, 'void'));
    expect(hud.toastEl.textContent).toMatch(/vide/);
  });
});

describe('death texts', () => {
  it('every death text is reachable', () => {
    // RV-9: only a cause that sends back to the badge shows a death toast.
    expect(DEATH_CAUSES.length).toBeGreaterThan(0);
    for (const cause of DEATH_CAUSES) expect(LETHAL.has(cause), cause).toBe(true);
    for (const cause of LETHAL) expect(deathLine(cause)).not.toBe(deathLine(undefined));
  });
});

describe('hearts', () => {
  it('stays quiet on a new stage after losing hearts', () => {
    // RV-2: a stage ended at 2/4; the next one starts at 4/4, nothing was lost.
    const hud = new Hud();
    hud.setStage({ id: 'parking', keyLabel: 'Badge', bottle: false });
    hud.update(0, sim({ maxHearts: 4, hero: { hearts: 4, x: 10, y: 1 } }), LEVEL, {});
    hud.update(0, sim({ maxHearts: 4, hero: { hearts: 2, x: 10, y: 1 } }), LEVEL, {});
    expect(hud.heartsLive.textContent).toBe('2 cœurs sur 4');
    hud.setStage({ id: 'ts', keyLabel: 'Badge', bottle: false });
    hud.update(0, sim({ maxHearts: 4, hero: { hearts: 4, x: 10, y: 1 } }), LEVEL, {});
    expect(hud.heartsLive.textContent).toBe('');
    expect(hud.hearts.getAttribute('aria-label')).toBe('4 cœurs sur 4');
  });

  it('a lost heart is said aloud, not the full stock at the start', () => {
    const hud = new Hud();
    hud.update(0, sim({ maxHearts: 4, hero: { hearts: 4, x: 10, y: 1 } }), LEVEL, {});
    expect(hud.heartsLive.textContent).toBe('');
    expect(hud.heartsLive.getAttribute('aria-live')).toBe('polite');
    hud.update(0, sim({ maxHearts: 4, hero: { hearts: 3, x: 10, y: 1 } }), LEVEL, {});
    expect(hud.heartsLive.textContent).toBe('3 cœurs sur 4');
    hud.update(0, sim({ maxHearts: 4, hero: { hearts: 1, x: 10, y: 1 } }), LEVEL, {});
    expect(hud.heartsLive.textContent).toBe('1 cœur sur 4');
    // Outside the HUD (hidden off play): on the page itself.
    expect(/** @type {any} */ (hud.heartsLive).parent).toBe(document.body);
  });
});

describe('trophy toast', () => {
  it('asks the screen for room under it, and gives it back when it goes', () => {
    const hud = new Hud();
    hud.trophy('Fouineur');
    expect(document.body.classList.contains('toast-trophy')).toBe(true);
    hud.toast('Autre chose');
    expect(document.body.classList.contains('toast-trophy')).toBe(false);
    hud.trophy('Fouineur');
    for (let i = 0; i < 60; i++) hud.tick(0.05);
    expect(document.body.classList.contains('toast-trophy')).toBe(false);
  });
});

describe('badge messages', () => {
  /** A hud that already explained Chronotime. */
  const badged = () => {
    const hud = new Hud();
    hud.setStage({ id: 'parking', keyLabel: 'Badge', bottle: false });
    hud.seen.add('checkpoint');
    return hud;
  };

  it('the first badge explains Chronotime, the next ones get a short line', () => {
    const hud = new Hud();
    hud.setStage({ id: 'parking', keyLabel: 'Badge', bottle: false });
    hud.event(ev('checkpoint', 10));
    expect(hud.toastEl.textContent).toContain('Chronotime');
    hud.clearToast();
    hud.tick(20);
    hud.event(ev('checkpoint', 15));
    expect(showing(hud)).toBe(true);
    expect(hud.toastTime).toBeLessThanOrEqual(2);
  });

  it('never repeat for a badge already announced, even after a restart', () => {
    const hud = badged();
    hud.event(ev('checkpoint', 10));
    expect(showing(hud)).toBe(true);
    hud.clearToast();
    hud.setStage({ id: 'parking', keyLabel: 'Badge', bottle: false });
    hud.tick(30);
    hud.event(ev('checkpoint', 10));
    expect(showing(hud)).toBe(false);
    // Another stage starts afresh.
    hud.setStage({ id: 'lcp7', keyLabel: 'Bon de commande', bottle: false });
    hud.event(ev('checkpoint', 10));
    expect(showing(hud)).toBe(true);
  });

  it('stay quiet when badges come in quick succession', () => {
    const hud = badged();
    hud.event(ev('checkpoint', 10));
    hud.clearToast();
    hud.tick(4);
    hud.event(ev('checkpoint', 14));
    expect(showing(hud)).toBe(false);
    hud.tick(12);
    hud.event(ev('checkpoint', 30));
    expect(showing(hud)).toBe(true);
  });

  it('never cover a more useful message', () => {
    const hud = badged();
    hud.event(ev('meeting'));
    const text = hud.toastEl.textContent;
    hud.event(ev('checkpoint', 10));
    expect(hud.toastEl.textContent).toBe(text);
  });
});

describe('key item messages', () => {
  it('agree with the item', () => {
    expect(agree('Enveloppe signée', 'récupéré', 'récupérée')).toBe('récupérée');
    expect(agree('Enveloppe', 'récupéré', 'récupérée')).toBe('récupérée');
    expect(agree('Badge cafét’', 'récupéré', 'récupérée')).toBe('récupéré');
    expect(keyLine('Enveloppe signée')).toBe('Enveloppe signée récupérée ! Direction la sortie.');
    expect(keyLine('Bon de commande')).toBe('Bon de commande récupéré ! Direction la sortie.');
    expect(keyLine('CR validé', { bottle: true, short: true })).toBe(
      'CR validé récupéré ! Gare à la bonbonne…',
    );
  });

  it('use the stage’s item when picked up', () => {
    const hud = new Hud();
    hud.setStage({ id: 'ts', keyLabel: 'Enveloppe', bottle: false });
    hud.event(ev('key'));
    expect(hud.toastEl.textContent).toBe('Enveloppe récupérée ! Direction la sortie.');
  });
});

describe('blocked CRs', () => {
  it('say once why archive boxes stop the CR, and stay quiet otherwise', () => {
    const hud = new Hud();
    hud.event(ev('block'));
    expect(showing(hud)).toBe(false);
    hud.event(ev('block', 10, 1, 'crate'));
    expect(hud.toastEl.textContent).toContain('Kévin');
    hud.clearToast();
    hud.event(ev('block', 10, 1, 'crate'));
    expect(showing(hud)).toBe(false);
    hud.event(ev('block', 10, 1, 'vacuum'));
    expect(hud.toastEl.textContent).toContain('tremplin');
  });

  it('name the player’s own fire key, not a hard-coded X', () => {
    const hud = new Hud();
    hud.event(ev('bump'));
    expect(hud.toastEl.textContent).toMatch(/un CR \(\S+\)/);
    expect(hud.toastEl.textContent).not.toContain('{fire}');
  });
});

describe('menus', () => {
  /** @param {number} top @param {number} left @param {string} id */
  const box = (top, left, id, height = 40) => ({
    id,
    getBoundingClientRect: () => ({ top, left, height }),
  });

  it('move through elements in reading order, whatever the markup order', () => {
    const items = [
      box(300, 20, 'play'),
      box(100, 220, 'charline', 120),
      box(110, 20, 'kevin', 100),
      box(400, 220, 'options'),
      box(402, 20, 'chapters'),
    ];
    expect(readingOrder(items).map((b) => b.id)).toEqual([
      'kevin',
      'charline',
      'play',
      'chapters',
      'options',
    ]);
    // Every element exactly once.
    expect(new Set(readingOrder(items)).size).toBe(items.length);
  });

  it('keep a pinned « Fermer » at its place in the document, visited once', () => {
    // Scrolled list: the sticky button sits on screen in the middle of the rows.
    const items = [
      box(100, 20, 'row1'),
      box(200, 20, 'row2'),
      box(300, 20, 'row3'),
      box(150, 20, 'close'), // last in the markup, mid-screen once scrolled
    ];
    const order = readingOrder(items, (b) => b.id === 'close').map((b) => b.id);
    expect(order).toEqual(['row1', 'row2', 'row3', 'close']);
    // Pinned in the middle of the document: stays after what precedes it there.
    const mid = [box(100, 20, 'a'), box(900, 20, 'pin'), box(200, 20, 'b')];
    expect(readingOrder(mid, (b) => b.id === 'pin').map((b) => b.id)).toEqual(['a', 'pin', 'b']);
  });

  it('keep Tab inside an open modal screen', () => {
    const a = /** @type {any} */ ({ offsetParent: {}, tabIndex: 0, disabled: false, focus() {} });
    const b = /** @type {any} */ ({ offsetParent: {}, tabIndex: 0, disabled: false, focus() {} });
    const doc0 = /** @type {any} */ (document);
    for (const el of [a, b]) el.focus = () => (doc0.activeElement = el);
    const screen = /** @type {any} */ ({
      getAttribute: (/** @type {string} */ k) => (k === 'aria-modal' ? 'true' : null),
      querySelectorAll: () => [a, b],
      contains: (/** @type {any} */ el) => el === a || el === b,
    });
    const press = (/** @type {boolean} */ shiftKey) => {
      let prevented = false;
      const moved = trapTab(
        /** @type {any} */ ({ key: 'Tab', shiftKey, preventDefault: () => (prevented = true) }),
        screen,
      );
      return moved && prevented;
    };
    const doc = /** @type {any} */ (document);
    doc.activeElement = b;
    expect(press(false)).toBe(true);
    expect(doc.activeElement).toBe(a);
    expect(press(true)).toBe(true);
    expect(doc.activeElement).toBe(b);
    // In the middle, Tab goes its usual way.
    doc.activeElement = a;
    expect(press(false)).toBe(false);
    // Focus lost on the body comes back in.
    doc.activeElement = doc.body;
    expect(press(false)).toBe(true);
    expect(doc.activeElement).toBe(a);
    // Not a modal: left alone.
    expect(
      trapTab(
        /** @type {any} */ ({ key: 'Tab' }),
        /** @type {any} */ ({ getAttribute: () => null }),
      ),
    ).toBe(false);
    doc.activeElement = undefined;
  });

  it('let the arrows and the gamepad stop on trophy rows', () => {
    const list = /** @type {any} */ (document.createElement('ol'));
    renderTrophies(list, [{ name: 'Fouineur', text: 'Un secret', got: true }]);
    expect(list.children[0].dataset.nav).toBe('');
    expect(list.children[0].tabIndex).toBe(-1);
  });

  it('switch the chapter mode once per arrow press, not on auto-repeat', () => {
    const host = {
      modes: /** @type {any} */ (document.createElement('div')),
      list: /** @type {any} */ (document.createElement('ol')),
    };
    /** @type {string[]} */
    const heard = [];
    renderChapters(host, () => [], {
      sansFilet: true,
      play: () => {},
      onMode: (m) => heard.push(m),
    });
    const group = host.modes.children[0];
    const [normal, hard] = group.children;
    expect([normal.tabIndex, hard.tabIndex]).toEqual([0, -1]);
    const key = (/** @type {boolean} */ repeat) =>
      group.dispatch('keydown', { key: 'ArrowRight', repeat, preventDefault() {} });
    key(false);
    key(true);
    key(true);
    expect(heard).toEqual(['sansFilet']);
    expect(hard.focused).toBe(true);
    expect([normal.tabIndex, hard.tabIndex]).toEqual([-1, 0]);
  });

  it('render the credits and roll them up by themselves, then stop at the end', () => {
    const roll = /** @type {any} */ (document.createElement('div'));
    renderCredits(roll, [['NAO Rush', 't'], ['Avec', 'h'], ['Kévin'], ['Merci', 's']]);
    expect(roll.children.map((/** @type {any} */ c) => c.tagName)).toEqual(['H2', 'H3', 'P', 'P']);
    expect(roll.children[3].className).toBe('creditLine');
    Object.assign(roll, {
      scrollTop: 0,
      scrollHeight: 400,
      clientHeight: 300,
      isConnected: true,
      closest: () => null,
      removeEventListener() {},
    });
    /** @type {Array<(now: number) => void>} */
    let queue = [];
    const raf = (/** @type {(now: number) => void} */ f) => queue.push(f);
    autoRoll(roll, { raf, delay: 1, speed: 50 });
    let now = 0;
    for (let i = 0; i < 200 && queue.length; i++) {
      const next = queue;
      queue = [];
      for (const f of next) f((now += 50));
    }
    expect(roll.scrollTop).toBe(100);
    expect(queue.length).toBe(0);
  });

  it('hand the credits over to the player as soon as they scroll', () => {
    const roll = /** @type {any} */ (document.createElement('div'));
    Object.assign(roll, {
      scrollTop: 0,
      scrollHeight: 2000,
      clientHeight: 300,
      isConnected: true,
      closest: () => null,
      removeEventListener() {},
    });
    /** @type {Array<(now: number) => void>} */
    let queue = [];
    const raf = (/** @type {(now: number) => void} */ f) => queue.push(f);
    autoRoll(roll, { raf, delay: 0, speed: 50 });
    const run = (/** @type {number} */ n) => {
      for (let i = 0; i < n && queue.length; i++) {
        const next = queue;
        queue = [];
        for (const f of next) f(i * 50);
      }
    };
    run(5);
    roll.dispatch('wheel', {});
    const at = roll.scrollTop;
    run(5);
    expect(roll.scrollTop).toBe(at);
    // Reduced motion: nothing rolls at all.
    roll.scrollTop = 0;
    queue = [];
    autoRoll(roll, { raf, reduced: true });
    expect(queue.length).toBe(0);
  });
});

describe('PRIMO message', () => {
  it('goes when the boss is hit, convinced, or a dialogue starts', () => {
    const hud = new Hud();
    hud.event(ev('consult'));
    expect(hud.toastEl.textContent).toContain('PRIMO');
    hud.event(ev('bossDone'));
    expect(showing(hud)).toBe(false);

    hud.event(ev('block', 90, 1, 'boss'));
    expect(showing(hud)).toBe(true);
    hud.dialogue();
    expect(showing(hud)).toBe(false);

    hud.event(ev('consult'));
    hud.event(ev('bossHit'));
    expect(hud.toastEl.textContent).not.toContain('PRIMO');
  });

  it('goes when his consult window closes or the fight is over', () => {
    const hud = new Hud();
    hud.update(0, fightSim('consult'), LEVEL, {});
    hud.event(ev('consult'));
    hud.update(0.1, fightSim('consult'), LEVEL, {});
    expect(showing(hud)).toBe(true);
    hud.update(0.1, fightSim('volley'), LEVEL, {});
    expect(showing(hud)).toBe(false);

    hud.event(ev('consult'));
    hud.update(0.1, sim({ ...fightSim('consult'), bossDone: true }), LEVEL, {});
    expect(showing(hud)).toBe(false);
  });

  it('a dialogue leaves a trophy toast alone', () => {
    const hud = new Hud();
    hud.trophy('Fouineur');
    hud.dialogue();
    expect(showing(hud)).toBe(true);
  });
});

describe('first-time tips', () => {
  it('wait during a boss fight unless they explain the boss', () => {
    const hud = new Hud();
    hud.event(ev('bossStart'));
    hud.event(ev('drawerOut'));
    expect(showing(hud)).toBe(false);
    expect(hud.seen.has('drawerOut')).toBe(false);
    hud.event(ev('collapse'));
    expect(showing(hud)).toBe(false);
    hud.event(ev('rackDrop'));
    expect(hud.toastEl.textContent).toContain('baie serveur');
    hud.event(ev('bossDone'));
    hud.event(ev('drawerOut'));
    expect(hud.toastEl.textContent).toContain('tiroir');
  });

  it('only explain what is within 10 tiles', () => {
    const hud = new Hud();
    hud.update(0, sim(), LEVEL, {});
    hud.event(ev('sprayOn', 30, 1));
    expect(showing(hud)).toBe(false);
    expect(hud.seen.has('sprayOn')).toBe(false);
    hud.event(ev('sprayOn', 16, 3));
    expect(hud.toastEl.textContent).toContain('sprinkler');
    expect(hud.seen.has('sprayOn')).toBe(true);
  });

  it('only explain what is on screen', () => {
    const hud = new Hud();
    hud.update(0, sim(), LEVEL, {});
    // A camera showing x 6..14 and y -3..5 around the hero.
    const view = new Float32Array(16);
    view[0] = 0.25;
    view[5] = 0.25;
    view[12] = -2.5;
    view[13] = -0.25;
    view[15] = 1;
    hud.tick(0, view);
    hud.event(ev('chairRoll', 17, 1));
    expect(showing(hud)).toBe(false);
    hud.event(ev('chairRoll', 13, 1));
    expect(showing(hud)).toBe(true);
  });
});

describe('results card', () => {
  it('shows the gap to the record either way', () => {
    const base = { deaths: 0, tickets: 3, secrets: 1, secretTotal: 2 };
    const slower = buildResults({ ...base, time: 33.4, best: 30 });
    expect(slower.record).toBe(false);
    expect(slower.rows.find((r) => r[0] === 'Record')?.[1]).toBe('0 min 30 s (+3,4 s)');
    const faster = buildResults({ ...base, time: 28.8, best: 30 });
    expect(faster.record).toBe(true);
    expect(faster.rows.find((r) => r[0] === 'Record')?.[1]).toBe('Nouveau record ! (−1,2 s)');
    expect(buildResults({ ...base, time: 28 }).rows[3][1]).toBe('Nouveau record !');
    expect(gapText(-0.04)).toBe('−0,0 s');
  });

  it('lists the secrets of each hero', () => {
    const r = buildResults({
      time: 20,
      deaths: 1,
      tickets: 0,
      secrets: 2,
      secretTotal: 2,
      perHero: { kevin: 2, charline: 1 },
    });
    expect(r.rows.at(-1)).toEqual(['Secrets par héros', 'Kévin 2/2 · Charline 1/2', false]);
    expect(r.allSecrets).toBe(true);
    expect(r.flawless).toBe(false);
  });

  it('reads the medal API in its likely shapes', () => {
    expect(readMedal('gold')).toEqual({ tier: 'gold', star: false });
    expect(readMedal({ medal: 'silver', star: true })).toEqual({ tier: 'silver', star: true });
    expect(readMedal({ tier: null, star: true })).toEqual({ tier: null, star: true });
    expect(readMedal(null)).toBeNull();
    expect(readMedal({ tier: 'none' })).toBeNull();
  });

  it('saves the record and the secrets, and shows the medal above the stats', () => {
    const card = fakeEl('div');
    const stats = fakeEl('dl');
    card.append(stats);
    const run = {
      time: 41,
      deaths: 0,
      tickets: 5,
      secrets: 1,
      secretTotal: 2,
      things: [
        { kind: 'secret', alive: false, x: 12.5 },
        { kind: 'secret', alive: true, x: 70.5 },
      ],
    };
    const r = renderResults(/** @type {any} */ (stats), {
      sim: run,
      levelId: 'copil',
      hero: 'charline',
      medal: { medal: 'silver', star: true },
      targets: { gold: 32, silver: 50 },
    });
    expect(r.record).toBe(true);
    expect(JSON.parse(saved['naorush.best'])).toEqual({ 'copil:charline': 41 });
    expect(secretsFound('copil', 'charline')).toBe(1);
    expect(secretsFound('copil', 'kevin')).toBe(0);
    expect(stats.children).toHaveLength(12);
    const medal = card.children[0];
    expect(medal.className).toBe('medal silver star');
    // The gap to the next medal may follow (results.js, Difficulté).
    expect(medal.text).toMatch(/^Médaille : Argent★ Sans retour au badgeOr sous 0 min 32 s/);

    // Same secret again: no double count; no medal (daily): the line hides.
    renderResults(/** @type {any} */ (stats), { sim: run, levelId: 'copil', hero: 'charline' });
    expect(secretsFound('copil', 'charline')).toBe(1);
    expect(card.children[0]).toBe(medal);
    expect(medal.hidden).toBe(true);
  });
});

describe('Chronotime splits', () => {
  const copil = /** @type {import('../src/data/levels/index.js').Level} */ (
    LEVELS.find((l) => l.id === 'copil')
  );
  const level = { rooms: copil.rooms, roomW: 20, keyLabel: 'Badge' };
  /** @param {number} x @param {Record<string, unknown>} [o] */
  const runner = (x, o = {}) =>
    sim({ heroId: 'kevin', hardcore: false, hero: { hearts: 3, x, y: 1 }, ...o });
  /** Moves the hero to the middle of a room at a time, and lets the HUD look. */
  const at = (
    /** @type {InstanceType<typeof Hud>} */ hud,
    /** @type {any} */ s,
    room = 0,
    time = 0,
  ) => {
    s.hero.x = room * 20 + 8;
    s.time = time;
    hud.update(0.016, s, level, {});
  };
  /** What the split pill reads. @param {InstanceType<typeof Hud>} hud */
  const pill = (hud) => /** @type {any} */ (hud.split).text;
  /** @param {number} n */
  const record = (n) => [0, ...Array.from({ length: n - 1 }, (_, i) => (i + 1) * 10), n * 10];

  it('shows the split of each room against the record', () => {
    saved['naorush.splits'] = JSON.stringify({ 'copil:kevin': record(copil.rooms.length) });
    const hud = new Hud();
    hud.setStage({ id: 'copil', keyLabel: 'Badge', bottle: false });
    const s = runner(8);
    at(hud, s);
    expect(hud.split.hidden).toBe(true);
    // Room 1 reached 0.8 s ahead of the record: mint, with the sign.
    at(hud, s, 1, 9.2);
    expect(hud.split.hidden).toBe(false);
    expect(pill(hud)).toBe('−0,8 s');
    expect(hud.splitValue.style.color).toBe('#5ef0a0');
    expect(hud.split.getAttribute('aria-label')).toBe('En avance sur ton record : −0,8 s');
    // It goes after a moment (real time), and the DOM is left alone in between.
    hud.tick(1);
    expect(hud.split.hidden).toBe(false);
    hud.tick(2);
    expect(hud.split.hidden).toBe(true);
    // Room 2, 1.5 s behind: sky blue, never the amber or red of the dangers.
    at(hud, s, 2, 21.5);
    expect(pill(hud)).toBe('+1,5 s');
    expect(hud.splitValue.style.color).toBe('#8ec5ff');
    // Back in a room already pointed: nothing new.
    hud.tick(3);
    at(hud, s, 1, 25);
    at(hud, s, 2, 27);
    expect(hud.split.hidden).toBe(true);
  });

  it('announces a split through a live region', () => {
    // RV-3: an aria-label on a plain div that appears is never read out.
    saved['naorush.splits'] = JSON.stringify({ 'copil:kevin': record(copil.rooms.length) });
    const hud = new Hud();
    hud.setStage({ id: 'copil', keyLabel: 'Badge', bottle: false });
    const s = runner(8);
    at(hud, s);
    expect(hud.splitLive.textContent).toBe('');
    at(hud, s, 1, 9.2);
    expect(hud.splitLive.getAttribute('aria-live')).toBe('polite');
    expect(/** @type {any} */ (hud.splitLive).parent).toBe(document.body);
    expect(hud.splitLive.textContent).toBe('En avance sur ton record : −0,8 s');
    // Without a record: the run time, said too.
    const fresh = new Hud();
    saved['naorush.splits'] = '{}';
    fresh.setStage({ id: 'copil', keyLabel: 'Badge', bottle: false });
    const t = runner(8);
    at(fresh, t);
    at(fresh, t, 1, 22.5);
    expect(fresh.splitLive.textContent).toBe('Temps de course à l’entrée de la salle : 0:22,5');
  });

  it('calls a tie a tie', () => {
    // RV-4: 0.04 s behind read « +0,0 s », mint, « En avance ».
    saved['naorush.splits'] = JSON.stringify({ 'copil:kevin': record(copil.rooms.length) });
    const hud = new Hud();
    hud.setStage({ id: 'copil', keyLabel: 'Badge', bottle: false });
    const s = runner(8);
    at(hud, s);
    for (const [room, time] of [
      [1, 10.04],
      [2, 19.96],
    ]) {
      at(hud, s, room, time);
      expect(pill(hud)).toBe('±0,0 s');
      expect(hud.splitValue.style.color).not.toBe('#5ef0a0');
      expect(hud.splitValue.style.color).not.toBe('#8ec5ff');
      expect(hud.split.getAttribute('aria-label')).toBe('À égalité avec ton record');
    }
    // Just past the tie: behind again, in sky blue.
    at(hud, s, 3, 30.1);
    expect(pill(hud)).toBe('+0,1 s');
    expect(hud.splitValue.style.color).toBe('#8ec5ff');
  });

  it('does not call a slower first split run the record', () => {
    // RV-5: an older save kept the best time only; the first splits saved came from a
    // slower run, and the pill called that run « ton record ».
    const n = copil.rooms.length;
    saved['naorush.best'] = JSON.stringify({ 'copil:kevin': n * 10 - 5 });
    saved['naorush.splits'] = JSON.stringify({ 'copil:kevin': record(n) });
    const hud = new Hud();
    hud.setStage({ id: 'copil', keyLabel: 'Badge', bottle: false });
    let s = runner(8);
    at(hud, s);
    at(hud, s, 1, 9.2);
    expect(pill(hud)).toBe('réf. −0,8 s');
    expect(hud.split.getAttribute('aria-label')).toBe(
      'En avance sur ta course de référence : −0,8 s',
    );
    expect(hud.split.getAttribute('aria-label')).not.toMatch(/record/);
    // The splits of the record itself: « ton record » again.
    saved['naorush.best'] = JSON.stringify({ 'copil:kevin': n * 10 });
    hud.setStage({ id: 'copil', keyLabel: 'Badge', bottle: false });
    s = runner(8);
    at(hud, s);
    at(hud, s, 1, 9.2);
    expect(pill(hud)).toBe('−0,8 s');
    // A damaged best time reads as none: the splits stay the record, nothing breaks.
    saved['naorush.best'] = JSON.stringify({ 'copil:kevin': 'vite' });
    s = runner(8);
    at(hud, s);
    at(hud, s, 1, 9.2);
    expect(hud.split.getAttribute('aria-label')).toBe('En avance sur ton record : −0,8 s');
  });

  it('points the time without a record, and stays quiet in a boss fight', () => {
    const hud = new Hud();
    hud.setStage({ id: 'copil', keyLabel: 'Badge', bottle: false });
    const s = runner(8);
    at(hud, s);
    at(hud, s, 1, 9.24);
    expect(pill(hud)).toBe('⏱ 0:09,2');
    expect(hud.splitValue.style.color).toBe('');
    hud.tick(3);
    Object.assign(s, {
      boss: { id: 'techServicesDirector', hp: 6, arena: [80, 99] },
      bossActive: true,
      things: [{ kind: 'boss', alive: true, x: 90, y: 1, hp: 6, phase: 1, state: 'walk', t: 0 }],
    });
    at(hud, s, 2, 20);
    expect(hud.split.hidden).toBe(true);
  });

  it('never calls a split « Pointé », the word of the badge', () => {
    // JN-2: « Pointé 0:22,5 » read as a badge passed; a death then went two pits back.
    const hud = new Hud();
    hud.setStage({ id: 'copil', keyLabel: 'Badge', bottle: false });
    const s = runner(8);
    at(hud, s);
    at(hud, s, 1, 22.5);
    expect(hud.split.hidden).toBe(false);
    for (const text of [pill(hud), hud.split.getAttribute('aria-label'), hud.split.title])
      expect(text).not.toMatch(/point/i);
    expect(pill(hud)).toBe('⏱ 0:22,5');
    expect(hud.split.getAttribute('aria-label')).toBe(
      'Temps de course à l’entrée de la salle : 0:22,5',
    );
    // The word stays the badge's own.
    hud.event(ev('checkpoint', 28, 1));
    expect(hud.toastEl.textContent).toMatch(/^Badgé/);
  });

  it('compares the daily challenge with that day only', () => {
    saved['naorush.splits'] = JSON.stringify({
      'copil:kevin': record(copil.rooms.length),
      'daily:2026-12-01': copil.rooms
        .map(() => 5)
        .concat(99)
        .map((v, i) => (i ? v * i : 0)),
    });
    const daily = { ...level, timer: true };
    const hud = new Hud();
    hud.setStage({ id: 'copil', keyLabel: 'Badge', bottle: false });
    let s = runner(8);
    hud.update(0.016, s, daily, {});
    s.hero.x = 28;
    s.time = 9;
    hud.update(0.016, s, daily, {});
    // No day key from the game: the stage's own record would be the wrong yardstick.
    expect(pill(hud)).toBe('⏱ 0:09,0');
    hud.setStage({ id: 'copil', keyLabel: 'Badge', bottle: false, daily: '2026-12-01' });
    s = runner(8);
    hud.update(0.016, s, daily, {});
    s.hero.x = 28;
    s.time = 6;
    hud.update(0.016, s, daily, {});
    expect(pill(hud)).toBe('+1,0 s');
  });

  it('puts the room by room line on the results card and keeps the best splits', () => {
    const n = copil.rooms.length;
    const hud = new Hud();
    hud.setStage({ id: 'copil', keyLabel: 'Badge', bottle: false });
    /** Plays the stage, room after room, a given time in each. @param {number[]} times */
    const play = (times) => {
      const s = runner(8, { deaths: 0, secrets: 0, secretTotal: 0 });
      at(hud, s);
      let t = 0;
      for (let r = 1; r < n; r++) at(hud, s, r, (t += times[r - 1]));
      s.time = t + times[n - 1];
      const stats = fakeEl('dl');
      fakeEl('div').append(stats);
      return renderResults(/** @type {any} */ (stats), { sim: s, levelId: 'copil', hero: 'kevin' });
    };
    // Before any split was saved (an older save): the first ones are kept.
    saved['naorush.best'] = JSON.stringify({ 'copil:kevin': 200 });
    const first = play(Array(n).fill(10));
    expect(first.rows[4]).toEqual(['Salle par salle', 'Premier pointage enregistré']);
    expect(JSON.parse(saved['naorush.splits'])['copil:kevin']).toEqual(record(n));
    // Slower in room 2: where to win time back. The record stays.
    const slow = play(Array.from({ length: n }, (_, i) => (i === 2 ? 13 : 10)));
    expect(slow.rows[4]).toEqual([
      'Salle par salle',
      `À gagner : « ${copil.rooms[2]} » (+3,0 s)`,
      false,
    ]);
    expect(JSON.parse(saved['naorush.splits'])['copil:kevin']).toEqual(record(n));
    // Faster everywhere: a gold line, and the new splits are the record.
    const fast = play(Array(n).fill(9));
    expect(fast.rows[4]).toEqual([
      'Salle par salle',
      `${n} salles sur ${n} plus rapides, sans exception !`,
      true,
    ]);
    expect(JSON.parse(saved['naorush.splits'])['copil:kevin'][n]).toBe(9 * n);
  });

  it('compares with a reference run, not « ton record », on the results card', () => {
    // RV-5: an older save's best time beats the only splits saved.
    const n = copil.rooms.length;
    saved['naorush.best'] = JSON.stringify({ 'copil:kevin': 5 * n });
    saved['naorush.splits'] = JSON.stringify({ 'copil:kevin': record(n) });
    const hud = new Hud();
    hud.setStage({ id: 'copil', keyLabel: 'Badge', bottle: false });
    const s = runner(8, { deaths: 0, secrets: 0, secretTotal: 0 });
    at(hud, s);
    for (let r = 1; r < n; r++) at(hud, s, r, r * 10);
    s.time = n * 10;
    const stats = fakeEl('dl');
    fakeEl('div').append(stats);
    const r = renderResults(/** @type {any} */ (stats), {
      sim: s,
      levelId: 'copil',
      hero: 'kevin',
    });
    expect(r.rows[4]).toEqual([
      'Salle par salle',
      'Au même rythme que ta course de référence',
      false,
    ]);
    expect(JSON.parse(saved['naorush.best'])['copil:kevin']).toBe(5 * n);
  });
});

describe('help banner and dangers (JN-12)', () => {
  /** A camera showing x 6..14 and y -1..7, the floor (y 0..1) in the bottom third. */
  const camera = () => {
    const view = new Float32Array(16);
    view[0] = 0.25;
    view[5] = 0.25;
    view[12] = -2.5;
    view[13] = -0.75;
    view[15] = 1;
    return view;
  };
  /** A 30 × 8 map, live cables in columns `pit` of row 0. @param {number[]} pit */
  const map = (pit) => {
    const tiles = new Array(30 * 8).fill(0);
    for (const c of pit) tiles[c] = 3;
    return { w: 30, h: 8, tiles };
  };
  const TIP = { tip: 'Au-dessus des câbles : monte à bord quand la nacelle arrive.' };
  /** @param {InstanceType<typeof Hud>} hud @param {string} c */
  const has = (hud, c) => hud.hintEl.classList.contains(c);

  it('rises off a cable pit and its ⚡ sign in the bottom third (PC)', () => {
    const hud = new Hud();
    hud.tick(0, camera());
    hud.update(1 / 60, sim({ ...map([]) }), LEVEL, TIP);
    expect(has(hud, 'show')).toBe(true);
    expect(has(hud, 'up')).toBe(false);
    hud.update(1 / 60, sim({ ...map([11, 12, 13]) }), LEVEL, TIP);
    expect(has(hud, 'up')).toBe(true);
    expect(has(hud, 'veil')).toBe(false);
  });

  it('never moves onto a danger at the top: it fades instead', () => {
    const hud = new Hud();
    hud.tick(0, camera());
    const panel = { kind: 'panel', alive: true, x: 10, y: 6, state: 'idle', t: 0 };
    hud.update(1 / 60, sim({ ...map([11, 12]), things: [panel] }), LEVEL, TIP);
    expect(has(hud, 'up')).toBe(false);
    expect(has(hud, 'veil')).toBe(true);
  });

  it('comes back down once the pit has been out of the bottom third a moment', () => {
    const hud = new Hud();
    hud.tick(0, camera());
    hud.update(1 / 60, sim({ ...map([12]) }), LEVEL, TIP);
    expect(has(hud, 'up')).toBe(true);
    hud.update(0.3, sim({ ...map([]) }), LEVEL, TIP);
    expect(has(hud, 'up')).toBe(true);
    hud.update(0.6, sim({ ...map([]) }), LEVEL, TIP);
    expect(has(hud, 'up')).toBe(false);
  });

  it('ignores a pit off screen or a banner with nothing to say', () => {
    const hud = new Hud();
    hud.tick(0, camera());
    hud.update(1 / 60, sim({ ...map([20, 21]) }), LEVEL, TIP);
    expect(has(hud, 'up')).toBe(false);
    hud.update(1 / 60, sim({ ...map([12]) }), LEVEL, {});
    expect(has(hud, 'up')).toBe(false);
  });

  it('keeps the banner where it went while it fades out (RV-12)', () => {
    const hud = new Hud();
    hud.tick(0, camera());
    hud.update(1 / 60, sim({ ...map([12]) }), LEVEL, TIP);
    expect(has(hud, 'up')).toBe(true);
    // The tip ends: `show` goes (a 0.25 s fade) and the banner must not drop onto the pit.
    hud.update(1 / 60, sim({ ...map([12]) }), LEVEL, {});
    expect(has(hud, 'show')).toBe(false);
    expect(has(hud, 'up')).toBe(true);
    for (let i = 0; i < 60; i++) hud.update(1 / 60, sim({ ...map([12]) }), LEVEL, {});
    expect(has(hud, 'up')).toBe(true);
    // The next banner, far from any danger, appears at the bottom at once.
    hud.update(1 / 60, sim({ ...map([]) }), LEVEL, TIP);
    expect(has(hud, 'show')).toBe(true);
    expect(has(hud, 'up')).toBe(false);
  });

  it('reads the banner width once per hint, not per frame (RV-13, PF-3)', () => {
    let widthReads = 0;
    let mediaCalls = 0;
    const was = globalThis.matchMedia;
    const hint = fakeEl();
    Object.defineProperty(hint, 'offsetWidth', {
      get: () => {
        widthReads++;
        return 200;
      },
    });
    els.hint = hint;
    Object.assign(globalThis, {
      innerWidth: 1280,
      matchMedia: () => {
        mediaCalls++;
        return { matches: false };
      },
    });
    try {
      const hud = new Hud();
      hud.tick(0, camera());
      const looks = { n: 0 };
      const look = hud.dangerThirds.bind(hud);
      hud.dangerThirds = (s) => {
        looks.n++;
        return look(s);
      };
      mediaCalls = 0;
      // Column 10 is under the 200 px banner (in a 1280 px window).
      const s = sim({ ...map([10]) });
      for (let i = 0; i < 12; i++) hud.update(1 / 60, s, LEVEL, TIP);
      expect(has(hud, 'up')).toBe(true);
      expect(widthReads).toBeLessThanOrEqual(2);
      expect(mediaCalls).toBe(0);
      // A look when the banner appears, then one every 6 frames.
      expect(looks.n).toBeLessThanOrEqual(3);
      // Another room: the banner looks again at once.
      const before = looks.n;
      hud.update(1 / 60, sim({ ...s, hero: { hearts: 3, x: 25, y: 1 } }), LEVEL2, TIP);
      expect(looks.n).toBe(before + 1);
    } finally {
      Object.assign(globalThis, { matchMedia: was });
      delete (/** @type {any} */ (globalThis).innerWidth);
    }
  });

  it('measures the banner again after a resize or a rotation (RV-23)', () => {
    let width = 358;
    let height = 60;
    let reads = 0;
    const hint = fakeEl();
    Object.defineProperty(hint, 'offsetWidth', {
      get: () => {
        reads++;
        return width;
      },
    });
    Object.defineProperty(hint, 'offsetHeight', { get: () => height });
    els.hint = hint;
    Object.assign(globalThis, { innerWidth: 390, innerHeight: 844 });
    try {
      const hud = new Hud();
      // Nothing shown yet: a resize reads nothing.
      hud.remeasure();
      expect(reads).toBe(0);
      const s = sim({ ...map([]) });
      hud.update(1 / 60, s, LEVEL, TIP);
      expect(hud.hintWidth).toBe(358);
      expect(hud.hintHigh).toBeCloseTo(86 / 844);
      // The phone turns sideways: the banner reaches its 620 px cap and grows shorter.
      Object.assign(globalThis, { innerWidth: 844, innerHeight: 390 });
      width = 620;
      height = 40;
      hud.update(1 / 60, s, LEVEL, TIP);
      // Same text: the update alone keeps the old size…
      expect(hud.hintWidth).toBe(358);
      hud.remeasure();
      // …the resize reads it again, once.
      expect(hud.hintWidth).toBe(620);
      expect(hud.hintHigh).toBeCloseTo(66 / 390);
      const after = reads;
      for (let i = 0; i < 10; i++) hud.update(1 / 60, s, LEVEL, TIP);
      expect(reads).toBe(after);
      // The banner gone, a resize leaves its size at zero.
      hud.update(1 / 60, s, LEVEL, {});
      expect(hud.hintWidth).toBe(0);
      hud.remeasure();
      expect(hud.hintWidth).toBe(0);
    } finally {
      delete (/** @type {any} */ (globalThis).innerWidth);
      Object.assign(globalThis, { innerHeight: 800 });
    }
  });

  it('looks for dangers without allocating a point per danger (RV-13, PF-3)', () => {
    const hud = new Hud();
    hud.tick(0, camera());
    const s = sim({ ...map([11, 12, 13]) });
    const first = hud.dangerThirds(s);
    expect(first.low).toBe(true);
    // The same answer object every call: nothing new per frame.
    expect(hud.dangerThirds(s)).toBe(first);
  });

  it('on touch screens (banner at the top) fades under a danger up there', () => {
    const was = globalThis.matchMedia;
    Object.assign(globalThis, { matchMedia: () => ({ matches: true }) });
    try {
      const hud = new Hud();
      hud.tick(0, camera());
      hud.update(1 / 60, sim({ ...map([12]) }), LEVEL, TIP);
      expect(has(hud, 'up')).toBe(false);
      expect(has(hud, 'veil')).toBe(false);
      const slab = { kind: 'loose', alive: true, x: 10, y: 6, state: 'idle', t: 0 };
      hud.update(1 / 60, sim({ ...map([]), things: [slab] }), LEVEL, TIP);
      expect(has(hud, 'veil')).toBe(true);
    } finally {
      Object.assign(globalThis, { matchMedia: was });
    }
  });
});

describe('pause at any time (UI-1)', () => {
  it('pause opens during a dialogue and resumes it', () => {
    const pauser = new Pauser();
    // A dialogue: Échap, Start or ❚❚ pause it, « Reprendre » goes back to it.
    expect(pauser.open('talk')).toBe(true);
    expect(pauser.resume()).toBe('talk');
    // Options opened from the pause and closed again: still back to the dialogue.
    pauser.open('talk');
    expect(pauser.from).toBe('talk');
    expect(pauser.resume()).toBe('talk');
    // In play, as before.
    expect(pauser.open('play')).toBe(true);
    expect(pauser.resume()).toBe('play');
    // Menus, results, the title: nothing to pause, the last answer stays.
    for (const s of ['title', 'won', 'gameover', 'options', 'pause', 'interlude', 'credits'])
      expect(pauser.open(s), s).toBe(false);
    expect(pauser.resume()).toBe('play');
  });

  it('holds the intro glide while its dialogue is paused (RV-22)', () => {
    const pauser = new Pauser();
    const dt = 1 / 60;
    // The dialogue runs: the glide moves on.
    expect(pauser.glide('talk', dt)).toBe(dt);
    // Paused from it, or its options opened from the pause: the glide holds, no drift
    // to the hero behind the card.
    pauser.open('talk');
    expect(pauser.glide('pause', dt)).toBe(0);
    expect(pauser.glide('options', dt, 'pause')).toBe(0);
    // « Reprendre »: back to the dialogue, the glide goes on from where it was.
    expect(pauser.glide(pauser.resume(), dt)).toBe(dt);
    // Paused in play, or a menu from the title: the hero frames the camera.
    pauser.open('play');
    expect(pauser.glide('pause', dt)).toBe(-1);
    pauser.resume();
    pauser.open('talk');
    expect(pauser.glide('options', dt, 'title')).toBe(-1);
    expect(pauser.glide('play', dt)).toBe(-1);
  });
});
