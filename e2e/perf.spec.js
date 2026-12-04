import { expect as baseExpect, test } from '@playwright/test';

// Production build, SwiftShader WebGL: timings are generous, frames counted on the spot.
const expect = baseExpect.configure({ timeout: 30000 });
test.describe.configure({ timeout: 300000 });

/** Title → Jouer → through the intro dialogue to play. @param {import('@playwright/test').Page} page @param {string} url */
async function play(page, url) {
  await page.goto(url);
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'title', { timeout: 120000 });
  await page.locator('#play').click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'talk', { timeout: 120000 });
  await expect(async () => {
    await page.keyboard.press('Enter');
    expect(await page.locator('body').getAttribute('data-screen')).toBe('play');
  }).toPass({ timeout: 150000 });
}

test('goes from the interlude to play without a loading screen longer than 0.2 s', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'timing check, desktop only');
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await play(page, './');
  // Every screen change, timed; then the results card's « Étape suivante » (GP-7).
  await page.evaluate(() => {
    const log = /** @type {Array<[string, number]>} */ ([]);
    Object.assign(window, { screens: log });
    new MutationObserver(() =>
      log.push([document.body.dataset.screen ?? '', performance.now()]),
    ).observe(document.body, { attributes: true, attributeFilter: ['data-screen'] });
    /** @type {HTMLButtonElement} */ (document.getElementById('next')).click();
  });
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'interlude');
  await expect(page.locator('body')).toHaveAttribute('data-screen', /^(talk|play)$/, {
    timeout: 120000,
  });
  const log = /** @type {Array<[string, number]>} */ (await page.evaluate('window.screens'));
  let loading = 0;
  log.forEach(([s, t], i) => {
    if (s === 'loading') loading += (log[i + 1]?.[1] ?? t) - t;
  });
  console.info(`GP-7 screens ${log.map(([s]) => s).join(' → ')}, loading ${loading.toFixed(0)} ms`);
  expect(loading).toBeLessThan(200);
  expect(errors).toEqual([]);
});

test('keeps the interlude smooth while the next stage builds (RV-17)', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'timing check, desktop only');
  // A small window: SwiftShader draws it near a real frame rate, so a stall shows.
  await page.setViewportSize({ width: 480, height: 270 });
  await play(page, './');
  // Every frame's gap, from the results card's « Étape suivante » to the next screen.
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.rv = { gaps: [], last: 0, start: 0, end: 0 };
    new MutationObserver(() => {
      const s = document.body.dataset.screen;
      if (s === 'interlude' && !w.rv.start) w.rv.start = performance.now();
      else if (s !== 'interlude' && w.rv.start && !w.rv.end) w.rv.end = performance.now();
    }).observe(document.body, { attributes: true, attributeFilter: ['data-screen'] });
    const tick = (/** @type {number} */ t) => {
      if (w.rv.last) w.rv.gaps.push([w.rv.last, t - w.rv.last]);
      w.rv.last = t;
      if (!w.rv.end) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    /** @type {HTMLButtonElement} */ (document.getElementById('next')).click();
  });
  await expect(page.locator('body')).toHaveAttribute('data-screen', /^(talk|play)$/, {
    timeout: 120000,
  });
  const rv = /** @type {{gaps: Array<[number, number]>, start: number, end: number}} */ (
    await page.evaluate('window.rv')
  );
  const inside = rv.gaps.filter(([t]) => t >= rv.start && t <= rv.end);
  const gaps = inside.map(([, g]) => g).sort((a, b) => a - b);
  const median = gaps[gaps.length >> 1];
  // GP-7 builds the next stage in the first second: its longest frame there.
  const build = Math.max(...inside.filter(([t]) => t - rv.start < 1500).map(([, g]) => g));
  console.info(
    `RV-17 interlude ${(rv.end - rv.start).toFixed(0)} ms, ${gaps.length} frames, median ${median.toFixed(0)} ms, longest while building ${build.toFixed(0)} ms (${(build / median).toFixed(2)} frames)`,
  );
  // Tour 14, SwiftShader 480×270: 383–450 ms (3.4–4.8 frames) with the pictures all
  // drawn and uploaded at once, 167–283 ms (1.7–2.8 frames) one a frame.
  expect(build).toBeLessThan(3.3 * median);
});

test('draws a jump within 3 frames of the key', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'timing check, desktop only');
  // A small window: SwiftShader draws it near a real frame rate; the key → image path
  // (input, step, draw) does not depend on the size.
  await page.setViewportSize({ width: 480, height: 270 });
  await play(page, './?perf');
  const body = page.locator('body');
  await expect(body).toHaveAttribute('data-hero', 'ground');
  // Key down → the first image drawn with the hero in the air, shown at the next frame.
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.lags = [];
    w.key = 0;
    addEventListener(
      'keydown',
      (/** @type {KeyboardEvent} */ e) => e.code === 'Space' && !e.repeat && (w.key = e.timeStamp),
      true,
    );
    new MutationObserver(() => {
      if (document.body.dataset.hero !== 'air' || !w.key) return;
      const key = w.key;
      w.key = 0;
      requestAnimationFrame((shown) => w.lags.push(shown - key));
    }).observe(document.body, { attributes: true, attributeFilter: ['data-hero'] });
  });
  for (let n = 0; n < 20; n++) {
    await page.keyboard.down('Space');
    await expect(body).toHaveAttribute('data-hero', 'air');
    await page.keyboard.up('Space');
    await expect(body).toHaveAttribute('data-hero', 'ground', { timeout: 10000 });
    await page.waitForTimeout(150);
  }
  /** Median of a list. @param {number[]} a */
  const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  const lags = /** @type {number[]} */ (await page.evaluate('window.lags'));
  // How long a frame lasts here (SwiftShader runs well under 60 fps).
  const frame = median(
    await page.evaluate(
      () =>
        new Promise((done) => {
          /** @type {number[]} */
          const at = [];
          const tick = (/** @type {number} */ t) => {
            at.push(t);
            if (at.length < 31) requestAnimationFrame(tick);
            else done(at.slice(1).map((x, i) => x - at[i]));
          };
          requestAnimationFrame(tick);
        }),
    ),
  );
  const lag = median(lags);
  console.info(
    `GP-8 key → image: median ${lag.toFixed(1)} ms = ${(lag / frame).toFixed(2)} frames of ${frame.toFixed(1)} ms (n=${lags.length}, all ${lags.map((x) => x.toFixed(0)).join(' ')})`,
  );
  expect(lags.length).toBe(20);
  expect(lag).toBeLessThanOrEqual(3 * Math.max(frame, 1000 / 60) + 1);
});
