// Release-build check (run after build.sh): the store page boots with zero console output, ignores the debug URL
// params and exposes no test hooks; the WindowInsets CSS variables MainActivity pushes move the HUD and menus;
// and the large-screen play column holds at phone, landscape-tablet and portrait-tablet sizes.
// Screenshots go to out/screens-release/ for a human look.
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright'); // preinstalled globally (NODE_PATH)

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const page0 = pathToFileURL(resolve(root, 'build/release/assets/index.html')).href;
const shots = resolve(root, 'out/screens-release');
rmSync(shots, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });

// --autoplay-policy mirrors MainActivity's setMediaPlaybackRequiresUserGesture(false).
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const noise = [];

async function open(width, height, query = '') {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  page.on('console', (m) => {
    // Chromium's own SwiftShader driver notes (screenshot readbacks), not output of the game's code.
    if (!/^\[\.WebGL-[0-9a-fx]+\]GL Driver Message/.test(m.text())) noise.push(`${width}x${height} console.${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => noise.push(`${width}x${height} pageerror: ${e}`));
  await page.goto(page0 + query);
  await page.waitForSelector('#boot.gone', { state: 'attached', timeout: 60_000 });
  await page.waitForTimeout(800);
  return page;
}
// The exact snippet MainActivity.pushInsets() evaluates (a phone with a 40dp cutout/status bar, 24dp gesture bar).
const pushInsets = (page, t, r, b, l) =>
  page.evaluate(([t, r, b, l]) => {
    (function (s) {
      s.setProperty('--sat', `${t}px`);
      s.setProperty('--sar', `${r}px`);
      s.setProperty('--sab', `${b}px`);
      s.setProperty('--sal', `${l}px`);
    })(document.documentElement.style);
  }, [t, r, b, l]);
const startRun = async (page) => {
  await page.locator('#btn-play').first().tap({ force: true });
  await page.waitForTimeout(350);
  await page.locator('[data-act="go"]').first().tap({ force: true });
  await page.waitForSelector('#hud:not([hidden])', { timeout: 20_000 });
  await page.waitForTimeout(3500); // past the 3-2-1-GO countdown
};

// 1. Debug URL params and hooks are gone in the release build.
{
  const page = await open(390, 844, '?debug=1&god=1&seed=3&stage=5&piece=laser');
  const hooks = await page.evaluate(() => ({
    state: typeof window.__voltState, debug: typeof window.__voltDebug, save: typeof window.__voltSave, portrait: typeof window.__voltPortrait,
    back: typeof window.__onBack, pause: typeof window.__pause, resume: typeof window.__resume,
  }));
  assert.deepEqual(hooks, { state: 'undefined', debug: 'undefined', save: 'undefined', portrait: 'undefined', back: 'function', pause: 'function', resume: 'function' });
  assert.equal(await page.evaluate(() => window.__onBack()), 'exit', 'Back on the home tab exits');
  await page.screenshot({ path: `${shots}/01-home-390x844.png` });

  // 2. Safe-area variables from MainActivity reach the layout.
  const padTop = () => page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('menu')).paddingTop));
  assert.equal(await padTop(), 10, 'no insets: 10px floor');
  await pushInsets(page, 40, 0, 24, 0);
  assert.equal(await padTop(), 40, 'menu top padding follows --sat');
  await page.screenshot({ path: `${shots}/02-home-insets-40-24.png` });
  await startRun(page);
  const hudTop = await page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('hud')).paddingTop));
  assert.equal(hudTop, 40, 'HUD top padding follows --sat');
  await page.screenshot({ path: `${shots}/03-run-insets-40-24.png` });
  await page.context().close();
}

// 3. Phone, landscape tablet, portrait tablet: home + a run.
for (const [w, h] of [[390, 844], [1280, 800], [800, 1280]]) {
  const page = await open(w, h);
  const col = await page.evaluate(() => {
    const b = document.body.getBoundingClientRect();
    const c = document.querySelector('#game canvas').getBoundingClientRect();
    const nav = document.querySelector('.bottom-nav').getBoundingClientRect();
    return { bx: b.left, bw: b.width, bh: b.height, cx: c.left, cw: c.width, ch: c.height, navL: nav.left, navR: nav.right };
  });
  const want = Math.min(w, (h * 3) / 4);
  assert.ok(Math.abs(col.bw - want) < 1, `${w}x${h}: column ${col.bw}px wide, want ${want}`);
  assert.ok(Math.abs(col.bx - (w - want) / 2) < 1, `${w}x${h}: column centred`);
  assert.ok(Math.abs(col.cw - col.bw) < 1 && Math.abs(col.ch - h) < 1, `${w}x${h}: canvas fills the column`);
  assert.ok(col.navL >= col.bx - 0.5 && col.navR <= col.bx + col.bw + 0.5, `${w}x${h}: bottom nav inside the column`);
  await page.screenshot({ path: `${shots}/10-home-${w}x${h}.png` });
  await startRun(page);
  await page.screenshot({ path: `${shots}/11-run-${w}x${h}.png` });
  await page.context().close();
}

await browser.close();
assert.deepEqual(noise, [], `release console output:\n${noise.join('\n')}`);
console.log(`release check OK: 0 console messages from the page, no test hooks, insets applied, column layout at 3 sizes -> ${shots}`);
