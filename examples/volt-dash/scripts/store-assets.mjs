// Google Play listing art, rendered from our own game (run build.sh first; uses the test build's ?debug=1
// staging hooks, which draw nothing on screen). Writes store/:
//   icon-512.png             512x512 32-bit PNG (Rio's portrait on the dusk highway, as the launcher icon)
//   feature-graphic.jpg      1024x500, no alpha: wordmark + courier + Clank on the dusk highway
//   phone-01..07-*.jpg       1080x1920 (360x640 CSS px at 3x): home, Clank attack, ability, delivery, set piece, shop, crew
//   tablet-01..02-*.jpg      2560x1440 (1280x720 at 2x): the large-screen play column, landscape
// Needs Playwright (global) and ImageMagick `convert` (PNG32 for the icon).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright'); // preinstalled globally (NODE_PATH)

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const store = resolve(root, 'store');
mkdirSync(store, { recursive: true });
const base = pathToFileURL(resolve(root, 'android/assets/index.html')).href;
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
const want = (k) => !ONLY || ONLY.has(k);
const d = new Date();
const TODAY = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---------- icon ----------
if (want('icon')) {
  execFileSync('node', [resolve(root, 'scripts/make-icon.mjs'), '--store'], { stdio: 'inherit' });
  const icon = resolve(store, 'icon-512.png');
  execFileSync('convert', [icon, '-define', 'png:color-type=6', `PNG32:${icon}`]); // Play wants 32-bit PNG
  assert.match(execFileSync('file', [icon], { encoding: 'utf8' }), /512 x 512, 8-bit\/color RGBA/);
  assert.ok(statSync(icon).size < 1024 * 1024, 'icon under 1 MB');
}

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const errors = [];

async function newPage(viewport, scale) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  return {
    page,
    context,
    state: () => page.evaluate(() => window.__voltState()),
    dbg: (fn, arg) => page.evaluate(([f, a]) => window.__voltDebug[f](a), [fn, arg]),
    wait: (ms) => page.waitForTimeout(ms),
    until: (fn, arg, timeout = 90_000) => page.waitForFunction(fn, arg, { timeout, polling: 16 }),
    tap: (sel) => page.locator(sel).first().tap({ force: true }),
    shot: (name) => page.screenshot({ path: `${store}/${name}.jpg`, type: 'jpeg', quality: 92 }),
  };
}

/** A mid-game save: the full crew, a stocked wallet, pass progress; every first-time tip already seen. */
const seeded = {
  v: 6, settings: { sound: true, music: true, vibe: true, quality: 'high' }, best: 18250, cells: 24000, gems: 80, level: 12, xp: 420, tutorialDone: true, runs: 40,
  items: { headstart: 2, revive: 1, booster: 1, mystery: 1, scooter: 2 },
  upgrades: { magnet: 3, spring: 3, shield: 2, x2: 2, hyper: 2 },
  chars: { rio: 2, mina: 1, tomas: 1, esme: 1, noor: 1, oskar: 1, juno: 1 },
  abil: { rio: { dur: 2, rate: 3 }, mina: { dur: 1, rate: 1 } },
  selected: 'rio',
  missions: { tier: 5, progress: [999999, 40, 2], claimed: [false, false, false] },
  daily: { last: TODAY, streak: 4 },
  word: { day: TODAY, got: [true, true, false, true, false], claimed: false },
  stats: { runs: 40, meters: 26400, bestMeters: 3320, sparks: 12310, gems: 29, jumps: 960, rolls: 540, bestCombo: 21, escapes: 14, caught: 3, scooters: 6, words: 3, stage: 4, near: 81, shook: 15, pieces: 9, rivals: 2 },
  ach: ['first', 'onfire', 'swept'],
  pass: { xp: 4300, paid: 7 },
  skins: { own: [0, 1], sel: 1 },
  tips: { ability: true },
};
const quiet = { headstart: false, revive: false, booster: false, scooter: false };

async function seed(h, data, query) {
  await h.page.goto(base + query);
  await h.page.evaluate(([k, v]) => {
    localStorage.clear();
    localStorage.setItem(k, v);
  }, ['voltdash.save.v6', JSON.stringify(data)]);
  await h.page.goto(base + query);
  await h.until(() => document.getElementById('boot')?.classList.contains('gone'));
  await h.wait(1500);
}
async function startRun(h) {
  await h.tap('#btn-play');
  await h.wait(350);
  await h.tap('[data-act="go"]');
  await h.until(() => window.__voltState().mode === 'playing');
}
const awayRunning = () => window.__voltState().run > 4 && window.__voltState().chase === 'away';

const PHONE = [{ width: 360, height: 640 }, 3];

// ---------- phone screenshots (1080x1920) ----------
if (want('home')) {
  const h = await newPage(...PHONE);
  await seed(h, seeded, '?debug=1');
  await h.shot('phone-01-home');
  await h.context.close();
}
if (want('attack')) {
  const h = await newPage(...PHONE);
  await seed(h, { ...seeded, loadout: { ...quiet } }, '?seed=21&debug=1&god=1');
  await startRun(h);
  await h.until(awayRunning);
  assert.ok(await h.dbg('attack', 'sweep'));
  await h.until(() => window.__voltState().attack === 'warn');
  await h.wait(700);
  await h.shot('phone-02-clank-attack');
  await h.context.close();
}
if (want('ability')) {
  const h = await newPage(...PHONE);
  await seed(h, { ...seeded, selected: 'esme', loadout: { ...quiet } }, '?seed=53&debug=1&god=1&stage=2');
  await startRun(h);
  await h.until(awayRunning);
  assert.ok(await h.dbg('charge'));
  await h.until(() => window.__voltState().ahead.filter((o) => o.a > 12 && o.a < 70).length >= 3);
  await h.tap('#btn-ability');
  await h.wait(380);
  await h.shot('phone-03-ability');
  await h.context.close();
}
if (want('delivery')) {
  const h = await newPage(...PHONE);
  await seed(h, { ...seeded, loadout: { ...quiet } }, '?seed=71&debug=1&god=1');
  await startRun(h);
  await h.until(awayRunning);
  await h.dbg('parcel', 55);
  await h.until(() => window.__voltState().deliv === 'carry');
  await h.dbg('door', 60);
  await h.until(() => window.__voltState().deliveries > 0);
  await h.wait(250);
  await h.shot('phone-04-delivery');
  await h.context.close();
}
if (want('piece')) {
  const h = await newPage(...PHONE);
  await seed(h, { ...seeded, loadout: { ...quiet } }, '?seed=31&debug=1&god=1&stage=4&piece=laser');
  await startRun(h);
  await h.until(() => window.__voltState().piece === 'laser');
  await h.wait(2600);
  await h.until(() => window.__voltState().ahead.some((o) => o.k === 'laser' && o.a > 6 && o.a < 16));
  await h.shot('phone-05-set-piece');
  await h.context.close();
}
if (want('menus')) {
  const h = await newPage(...PHONE);
  await seed(h, seeded, '?debug=1');
  await h.tap('.nav-btn[data-tab="shop"]');
  await h.wait(500);
  await h.tap('[data-shop-tab="upgrades"]');
  await h.wait(600);
  await h.shot('phone-06-shop');
  await h.tap('.nav-btn[data-tab="chars"]');
  await h.wait(900);
  await h.shot('phone-07-crew');
  await h.context.close();
}

// ---------- tablet screenshots (2560x1440, landscape: the large-screen play column) ----------
if (want('tablet')) {
  const h = await newPage({ width: 1280, height: 720 }, 2);
  await seed(h, seeded, '?debug=1');
  await h.shot('tablet-01-home');
  await seed(h, { ...seeded, loadout: { ...quiet } }, '?seed=21&debug=1&god=1');
  await startRun(h);
  await h.until(awayRunning);
  assert.ok(await h.dbg('attack', 'smash'));
  await h.until(() => window.__voltState().attack === 'warn');
  await h.wait(450);
  await h.shot('tablet-02-run');
  await h.context.close();
}

// ---------- feature graphic (1024x500): rendered at 2x, then downsampled ----------
if (want('feature')) {
  const h = await newPage({ width: 1024, height: 500 }, 2);
  await seed(h, { ...seeded, loadout: { ...quiet } }, '?seed=21&debug=1&god=1');
  // full-width scene for this one shot (the play column is for real large screens)
  await h.page.addStyleTag({ content: 'body{max-width:none!important}' });
  await h.page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await h.tap('#btn-play');
  await h.wait(350);
  await h.tap('[data-act="go"]');
  await h.until(() => window.__voltState().mode === 'countdown');
  await h.wait(Number(process.env.FG_MS || 1300)); // countdown intro: the camera frames the courier with Clank right behind
  await h.page.evaluate(() => window.__pause());
  await h.page.addStyleTag({ content: '#hud,#menu,#toasts,#layer-slot,.overlay,.layer,.vignette,.surge-glow{visibility:hidden!important}' });
  // logo overlay inside the game page, so the wordmark keeps the bundled display face
  await h.page.evaluate(() => {
    const o = document.createElement('div');
    o.style.cssText = 'position:fixed;inset:0;z-index:50;background:linear-gradient(90deg,rgba(20,10,34,.82),rgba(20,10,34,.35) 42%,rgba(20,10,34,0) 60%)';
    const svg = document.querySelector('.wordmark svg').cloneNode(true);
    svg.style.cssText = 'position:absolute;left:56px;top:50%;width:360px;height:auto;overflow:visible;transform:translateY(-50%) rotate(-3deg)';
    o.appendChild(svg);
    document.body.appendChild(o);
  });
  await h.wait(300);
  const scene = (await h.page.screenshot({ type: 'png' })).toString('base64');
  await h.context.close();

  const c = await newPage({ width: 1024, height: 500 }, 1);
  await c.page.setContent(`<html><body style="margin:0"><img src="data:image/png;base64,${scene}" style="display:block;width:1024px;height:500px"></body></html>`);
  await c.page.waitForTimeout(300);
  await c.page.screenshot({ path: `${store}/feature-graphic.jpg`, type: 'jpeg', quality: 92 });
  await c.context.close();
}

await browser.close();
assert.deepEqual(errors, [], errors.join('\n'));
console.log(`store assets -> ${store}`);
