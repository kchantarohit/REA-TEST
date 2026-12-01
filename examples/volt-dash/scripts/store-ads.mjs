// Advertising-style Google Play art, built from fresh renders of our own game (run build.sh first: this
// stages scenes with the test build's ?debug=1 hooks, which draw nothing on screen). Two phases:
//   1. capture  -> build/ads-cap/*.png   gameplay/menu frames, transparent courier portraits, the wordmark
//   2. compose  -> store/ads/*.jpg       ad layouts rendered as HTML in Chromium, then saved as JPEG q92
// Outputs: en|th-phone-01..08 (1080x1920), en|th-tablet-01..04 (2560x1440), feature-graphic-ad.jpg
// (1024x500, no alpha) and preview-sheet.jpg (all phone slides, small, for review on a phone).
// Env: ONLY=hero,attack,... limits the capture keys; SKIP_CAP=1 composes from the existing captures.
// Fonts: Bricolage Grotesque (src/fonts, OFL) for Latin; Kanit (art/fonts/kanit, OFL) for Thai.
// Needs Playwright (global) and ImageMagick (`identify`, `montage`).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ICONS } from '../src/icons.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright'); // preinstalled globally (NODE_PATH)

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cap = resolve(root, 'build/ads-cap');
const out = resolve(root, 'store/ads');
mkdirSync(cap, { recursive: true });
mkdirSync(out, { recursive: true });
const base = pathToFileURL(resolve(root, 'android/assets/index.html')).href;
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
const want = (k) => !process.env.SKIP_CAP && (!ONLY || ONLY.has(k));
const d = new Date();
const TODAY = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const errors = [];

async function newPage(viewport, scale) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  const cdp = await context.newCDPSession(page);
  return {
    page,
    context,
    state: () => page.evaluate(() => window.__voltState()),
    dbg: (fn, arg) => page.evaluate(([f, a]) => window.__voltDebug[f](a), [fn, arg]),
    wait: (ms) => page.waitForTimeout(ms),
    until: (fn, arg, timeout = 90_000) => page.waitForFunction(fn, arg, { timeout, polling: 16 }),
    tap: (sel) => page.locator(sel).first().tap({ force: true }),
    shot: (name) => page.screenshot({ path: `${cap}/${name}.png`, type: 'png' }),
    async swipe(x0, y0, x1, y1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
      for (let i = 1; i <= 3; i++) {
        const t = i / 3;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
  };
}

/** A mid-game save (same as store-assets.mjs): the full crew, a stocked wallet, pass progress, tips seen. */
const seeded = {
  v: 6, settings: { sound: false, music: false, vibe: true, quality: 'high' }, best: 18250, cells: 24000, gems: 80, level: 12, xp: 420, tutorialDone: true, runs: 40,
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
const CREW = ['rio', 'mina', 'tomas', 'esme', 'noor', 'oskar', 'juno'];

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
/** Seed, start a run and get clear of the opening (Clank behind, running freely). */
async function run(h, data, query) {
  await seed(h, { ...seeded, loadout: { ...quiet }, ...data }, query);
  await startRun(h);
  await h.until(awayRunning);
}
/** Landscape scenes fill the whole width (the centred play column is for real tablets). */
async function wide(h) {
  await h.page.addStyleTag({ content: 'body{max-width:none!important}' });
  await h.page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await h.wait(300);
}

const PHONE = [{ width: 360, height: 640 }, 3];
const TAB = [{ width: 1280, height: 720 }, 2];

// ======================= 1. captures =======================
if (want('hero')) {
  // Clank right behind: a stumble lets him close in, then he looms over the courier's shoulder
  const h = await newPage(...PHONE);
  await run(h, {}, '?seed=21&debug=1&god=1');
  await h.dbg('stumble');
  await h.until(() => window.__voltState().clankShown);
  await h.wait(Number(process.env.HERO_MS || 900));
  await h.shot('p-hero');
  await h.context.close();
}
if (want('intro')) {
  const h = await newPage(...PHONE);
  await seed(h, { ...seeded, loadout: { ...quiet } }, '?seed=21&debug=1&god=1');
  await h.tap('#btn-play');
  await h.wait(350);
  await h.tap('[data-act="go"]');
  await h.until(() => window.__voltState().mode === 'countdown');
  await h.wait(1300);
  await h.shot('p-intro');
  await h.context.close();
}
if (want('attack')) {
  const h = await newPage(...PHONE);
  await run(h, {}, '?seed=21&debug=1&god=1');
  assert.ok(await h.dbg('attack', 'sweep'));
  await h.until(() => window.__voltState().attack === 'warn');
  await h.wait(700);
  await h.shot('p-attack');
  await h.context.close();
}
if (want('ability')) {
  for (const [id, stage, ms] of [['esme', 2, 380], ['tomas', 1, 700]]) {
    const h = await newPage(...PHONE);
    await run(h, { selected: id }, `?seed=53&debug=1&god=1&stage=${stage}`);
    assert.ok(await h.dbg('charge'));
    await h.until(() => window.__voltState().ahead.filter((o) => o.a > 12 && o.a < 70).length >= 3);
    await h.tap('#btn-ability');
    await h.wait(ms);
    await h.shot(`p-ability-${id}`);
    await h.context.close();
  }
}
if (want('zip')) {
  const h = await newPage(...PHONE);
  await run(h, {}, '?seed=62&debug=1&god=1&stage=2');
  await h.dbg('power', 'zip');
  await h.wait(900);
  assert.ok((await h.state()).zip, 'riding the zipline');
  await h.shot('p-zip');
  await h.context.close();
}
if (want('kite')) {
  const h = await newPage(...PHONE);
  await run(h, {}, '?seed=63&debug=1&god=1&stage=2');
  await h.dbg('power', 'kite');
  await h.wait(200);
  await h.swipe(200, 600, 200, 480);
  await h.wait(900);
  assert.ok((await h.state()).glide, 'gliding');
  await h.shot('p-kite');
  await h.context.close();
}
if (want('delivery')) {
  const h = await newPage(...PHONE);
  await run(h, {}, '?seed=71&debug=1&god=1');
  await h.dbg('parcel', 55);
  await h.until(() => window.__voltState().deliv === 'carry');
  await h.dbg('door', 60);
  await h.until(() => window.__voltState().deliveries > 0);
  await h.wait(250);
  await h.shot('p-delivered');
  await h.context.close();
}
if (want('stages')) {
  for (let s = 1; s <= 5; s++) {
    const h = await newPage(...PHONE);
    await run(h, { selected: CREW[s] }, `?seed=${80 + s}&debug=1&god=1&stage=${s}`);
    await h.wait(1500);
    await h.shot(`p-stage${s}`);
    await h.context.close();
  }
}
if (want('combo')) {
  const h = await newPage(...PHONE);
  await run(h, {}, '?seed=66&debug=1&god=1&stage=3');
  await h.dbg('power', 'magnet');
  await h.dbg('power', 'hyper');
  await h.wait(250);
  assert.ok((await h.state()).combos.includes('vortex'), 'Vortex combo');
  await h.shot('p-vortex');
  await h.context.close();
}
if (want('piece')) {
  const h = await newPage(...PHONE);
  await seed(h, { ...seeded, loadout: { ...quiet } }, '?seed=31&debug=1&god=1&stage=4&piece=laser');
  await startRun(h);
  await h.until(() => window.__voltState().piece === 'laser');
  await h.wait(2600);
  await h.until(() => window.__voltState().ahead.some((o) => o.k === 'laser' && o.a > 6 && o.a < 16));
  await h.shot('p-laser');
  await h.context.close();
}
if (want('menus')) {
  const h = await newPage(...PHONE);
  await seed(h, seeded, '?debug=1');
  await h.shot('p-home');
  await h.tap('.nav-btn[data-tab="shop"]');
  await h.wait(500);
  await h.tap('[data-shop-tab="upgrades"]');
  await h.wait(600);
  await h.shot('p-shop');
  await h.tap('.nav-btn[data-tab="chars"]');
  await h.wait(900);
  await h.shot('p-crew');
  await h.context.close();
}
if (want('portraits')) {
  const h = await newPage({ width: 400, height: 400 }, 1);
  await seed(h, seeded, '?debug=1');
  await h.until(() => !!window.__voltPortrait('rio', 64), null, 30_000);
  for (const id of CREW) {
    const url = await h.page.evaluate((i) => window.__voltPortrait(i, 768), id);
    writeFileSync(`${cap}/portrait-${id}.png`, Buffer.from(url.split(',')[1], 'base64'));
  }
  writeFileSync(`${cap}/wordmark.svg`, await h.page.evaluate(() => document.querySelector('.wordmark svg').outerHTML));
  await h.context.close();
}
// landscape gameplay for the tablet set (full-width scene, HUD on)
{
  const shots = [
    ['t-attack', '?seed=21&debug=1&god=1', {}, async (h) => {
      await h.dbg('attack', 'smash');
      await h.until(() => window.__voltState().attack === 'warn');
      await h.wait(450);
    }],
    ['t-ability', '?seed=53&debug=1&god=1&stage=2', { selected: 'esme' }, async (h) => {
      await h.dbg('charge');
      // the big landscape frame renders slowly under SwiftShader: give the traffic time to show up
      await h.until(() => window.__voltState().ahead.filter((o) => o.a > 10 && o.a < 90).length >= 2, null, 240_000);
      await h.dbg('ability');
      await h.wait(450);
    }],
    ['t-zip', '?seed=62&debug=1&god=1&stage=2', {}, async (h) => {
      await h.dbg('power', 'zip');
      await h.wait(900);
    }],
    ['t-delivered', '?seed=71&debug=1&god=1&stage=3', {}, async (h) => {
      await h.dbg('parcel', 55);
      await h.until(() => window.__voltState().deliv === 'carry');
      await h.dbg('door', 60);
      await h.until(() => window.__voltState().deliveries > 0);
      await h.wait(300);
    }],
  ];
  for (const [name, q, data, act] of shots) {
    if (!want('tablet') && !want(name)) continue;
    const h = await newPage(...TAB);
    await seed(h, { ...seeded, loadout: { ...quiet }, ...data }, q);
    await wide(h);
    // These big frames render slowly under SwiftShader, so the short-lived callouts (ability name, DELIVERED
    // stamp) would be gone by the time the frame is grabbed: hold them on screen, unanimated, for the shot.
    await h.page.addStyleTag({ content: '.ab-call,.ab-call *,.deliv-stamp,.deliv-stamp *{animation:none!important;opacity:1!important}' });
    await h.page.evaluate(() => {
      const remove = Element.prototype.remove;
      Element.prototype.remove = function () {
        if (!this.matches?.('.ab-call,.deliv-stamp')) remove.call(this);
      };
    });
    await startRun(h);
    await h.until(awayRunning);
    await act(h);
    await h.shot(name);
    await h.context.close();
  }
}
// feature graphic scene: the countdown intro frames the courier with Clank right behind; no HUD
if (want('feature')) {
  const h = await newPage({ width: 1024, height: 500 }, 2);
  await seed(h, { ...seeded, loadout: { ...quiet } }, '?seed=21&debug=1&god=1');
  await wide(h);
  await h.tap('#btn-play');
  await h.wait(350);
  await h.tap('[data-act="go"]');
  await h.until(() => window.__voltState().mode === 'countdown');
  await h.wait(Number(process.env.FG_MS || 1300));
  await h.page.evaluate(() => window.__pause());
  await h.page.addStyleTag({ content: '#hud,#menu,#toasts,#layer-slot,.overlay,.layer,.vignette,.surge-glow{visibility:hidden!important}' });
  await h.wait(300);
  await h.shot('f-scene');
  await h.context.close();
}
assert.deepEqual(errors, [], errors.join('\n'));
// ======================= 2. compose =======================
// Every layout is plain HTML rendered at the exact output size (deviceScaleFactor 1), so text stays crisp.
const C = { ink: '#1a0b26', ink2: '#26122f', cream: '#fff1dc', pink: '#ff4f7b', cyan: '#3ee6f0', bolt: '#ffd23f', amber: '#ffc46b', dusk: '#2a1540', plum: '#43235f' };
const wordmark = readFileSync(`${cap}/wordmark.svg`, 'utf8');
const BOLT = (w, rot = 8, extra = '') =>
  `<svg viewBox="128 2 52 66" style="width:${w}px;overflow:visible;${extra}"><path d="M150 6 l-14 30 h12 l-8 26 l26 -36 h-13 l9 -20 z" fill="${C.bolt}" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round" transform="rotate(${rot} 150 30)" paint-order="stroke"/></svg>`;
/** The icon's synthwave sunset: a gradient disc with the lower half cut into thinning bars. */
let discN = 0;
const DISC = (size, style = '') => {
  const id = `d${discN++}`;
  const bars = [[58, 2.2], [66, 3], [73.5, 3.8], [80.5, 4.6], [87.5, 5.4], [94, 6.2]].map(([y, h]) => `<rect x="0" y="${y}" width="100" height="${h}" fill="#000"/>`).join('');
  return `<svg viewBox="0 0 100 100" style="position:absolute;width:${size}px;height:${size}px;${style}"><defs><linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd23f"/><stop offset=".45" stop-color="#ff9a4c"/><stop offset=".8" stop-color="#ff4f7b"/><stop offset="1" stop-color="#d9367a"/></linearGradient><mask id="m${id}"><rect width="100" height="100" fill="#fff"/>${bars}</mask></defs><circle cx="50" cy="50" r="50" fill="url(#g${id})" mask="url(#m${id})"/></svg>`;
};
const ic = (name, size = 48) => `<span class="ic" style="width:${size}px;height:${size}px">${ICONS[name]}</span>`;
const pos = (o) => `left:${o.x}px;top:${o.y}px;transform:rotate(${o.r || 0}deg)${o.s ? ` scale(${o.s})` : ''};`;

const CSS = (W, H) => `
@font-face { font-family: Bricolage; src: url(../../src/fonts/bricolage-grotesque-latin.woff2) format('woff2'); font-weight: 200 800; font-stretch: 75% 100%; }
@font-face { font-family: Kanit; src: url(../../art/fonts/kanit/Kanit-Black.ttf) format('truetype'); font-weight: 900; }
@font-face { font-family: Kanit; src: url(../../art/fonts/kanit/Kanit-Bold.ttf) format('truetype'); font-weight: 700; }
* { box-sizing: border-box; }
html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; }
body { position: relative; font-family: Bricolage, Kanit, sans-serif; color: ${C.cream};
  background: radial-gradient(120% 70% at 50% 108%, #7a2a6a 0%, #4a1d58 30%, transparent 62%), linear-gradient(180deg, #120720 0%, #1e0d33 40%, #2a1540 100%); }
.abs { position: absolute; }
.ic { display: inline-block; flex: none; } .ic svg { width: 100%; height: 100%; display: block; }
.stars { position: absolute; inset: 0; background-image: radial-gradient(2.4px 2.4px at 12% 8%, #fff6 50%, transparent 52%), radial-gradient(2px 2px at 82% 5%, #fff5 50%, transparent 52%), radial-gradient(3px 3px at 64% 14%, #ffd23f88 50%, transparent 52%), radial-gradient(2px 2px at 30% 18%, #3ee6f066 50%, transparent 52%), radial-gradient(2.4px 2.4px at 92% 22%, #fff4 50%, transparent 52%), radial-gradient(2px 2px at 6% 30%, #ff4f7b77 50%, transparent 52%); }
.streak { position: absolute; height: 10px; border-radius: 10px; transform-origin: left center; }
/* headline: condensed heavy display, cream with an ink die-cut edge, a few degrees off true */
.head { position: absolute; display: flex; flex-direction: column; align-items: center; gap: 26px; text-align: center; }
.hl { margin: 0; font-weight: 800; font-stretch: 75%; letter-spacing: -.012em; line-height: .9; text-transform: uppercase; white-space: nowrap;
  color: ${C.cream}; -webkit-text-stroke: .1em ${C.ink}; paint-order: stroke fill; filter: drop-shadow(0 14px 16px rgba(8,2,16,.6)); }
.hl em { font-style: normal; color: ${C.bolt}; } .hl i { font-style: normal; color: ${C.pink}; } .hl b { color: ${C.cyan}; }
.th .hl { line-height: 1.08; letter-spacing: 0; -webkit-text-stroke-width: .085em; padding-top: .06em; }
.sub { display: inline-block; padding: .3em .7em .36em; border-radius: 18px; background: ${C.cream}; color: ${C.ink2}; font-weight: 700; font-stretch: 85%;
  border: 5px solid ${C.ink}; box-shadow: 0 14px 26px -10px rgba(8,2,16,.8); white-space: nowrap; line-height: 1.1; }
.th .sub { font-stretch: 100%; line-height: 1.3; padding: .2em .7em .26em; }
/* phone and cards: an ink body with the icon's cream sticker edge */
.phone { position: absolute; border-radius: 86px; padding: 20px; background: ${C.ink};
  box-shadow: 0 0 0 9px ${C.cream}, 0 0 0 14px ${C.ink}, 0 50px 70px -24px rgba(6,1,14,.9); }
.phone img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 66px; }
.phone::after { content: ''; position: absolute; top: 34px; left: 50%; width: 22px; height: 22px; margin-left: -11px; border-radius: 50%; background: #0a0410; box-shadow: inset 0 0 0 4px #2b1a3a; }
.land { position: absolute; border-radius: 64px; padding: 22px; background: ${C.ink}; box-shadow: 0 0 0 10px ${C.cream}, 0 0 0 16px ${C.ink}, 0 60px 90px -30px rgba(6,1,14,.9); }
.land img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 44px; }
.card { position: absolute; border-radius: 34px; overflow: visible; background: ${C.ink}; padding: 10px;
  box-shadow: 0 0 0 8px ${C.cream}, 0 0 0 13px ${C.ink}, 0 34px 50px -18px rgba(6,1,14,.9); }
.card img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 26px; }
.tag { left: -20px; top: -30px; transform: rotate(-4deg); }
/* stickers: tone fill, ink line, cream die-cut ring */
.stk { position: absolute; display: inline-flex; align-items: center; gap: .32em; padding: .26em .62em .3em; border-radius: .42em; border: 5px solid ${C.ink};
  font-weight: 800; font-stretch: 75%; text-transform: uppercase; line-height: 1; white-space: nowrap; letter-spacing: .01em;
  box-shadow: 0 0 0 8px ${C.cream}, 0 18px 30px -10px rgba(6,1,14,.85); }
.th .stk { text-transform: none; font-stretch: 100%; line-height: 1.25; padding: .12em .6em .18em; letter-spacing: 0; }
.stk .ic { width: 1.05em; height: 1.05em; }
.t-pink { background: ${C.pink}; color: ${C.cream}; } .t-bolt { background: ${C.bolt}; color: ${C.ink}; } .t-cyan { background: ${C.cyan}; color: ${C.ink}; }
.t-cream { background: ${C.cream}; color: ${C.ink2}; } .t-ink { background: ${C.ink}; color: ${C.bolt}; }
.burst { position: absolute; display: grid; place-items: center; }
.burst svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.burst span { position: relative; text-align: center; font-weight: 800; font-stretch: 75%; line-height: .86; color: ${C.ink}; text-transform: uppercase; }
.th .burst span { line-height: 1.1; font-stretch: 100%; }
/* courier cut-out popping out of a sunset disc (the icon's composition) */
.pop { position: absolute; }
.pop .clip { position: absolute; left: 0; bottom: 0; overflow: hidden;
  filter: drop-shadow(6px 0 0 ${C.ink}) drop-shadow(-6px 0 0 ${C.ink}) drop-shadow(0 6px 0 ${C.ink}) drop-shadow(0 -6px 0 ${C.ink})
          drop-shadow(9px 0 0 ${C.cream}) drop-shadow(-9px 0 0 ${C.cream}) drop-shadow(0 9px 0 ${C.cream}) drop-shadow(0 -9px 0 ${C.cream})
          drop-shadow(0 22px 22px rgba(6,1,14,.7)); }
.pop .clip > * { position: absolute; }
.pop.sm .clip { filter: drop-shadow(3px 0 0 ${C.ink}) drop-shadow(-3px 0 0 ${C.ink}) drop-shadow(0 3px 0 ${C.ink}) drop-shadow(0 -3px 0 ${C.ink})
          drop-shadow(5px 0 0 ${C.cream}) drop-shadow(-5px 0 0 ${C.cream}) drop-shadow(0 5px 0 ${C.cream}) drop-shadow(0 -5px 0 ${C.cream}) drop-shadow(0 10px 12px rgba(6,1,14,.7)); }
.name { position: absolute; left: 50%; transform: translateX(-50%) rotate(-3deg); }
.strip { position: absolute; background: ${C.cream}; border: 6px solid ${C.ink}; border-radius: 28px; box-shadow: 0 26px 40px -14px rgba(6,1,14,.9); }
.wm svg { width: 100%; height: auto; display: block; overflow: visible; }
.wm { filter: drop-shadow(4px 0 0 ${C.cream}) drop-shadow(-4px 0 0 ${C.cream}) drop-shadow(0 4px 0 ${C.cream}) drop-shadow(0 -4px 0 ${C.cream}) drop-shadow(0 14px 18px rgba(6,1,14,.7)); }
`;
const streaks = (list) => list.map(([x, y, w, col, op = 0.9, r = -14]) => `<div class="streak" style="left:${x}px;top:${y}px;width:${w}px;background:${col};opacity:${op};transform:rotate(${r}deg)"></div>`).join('');
const head = (o) => `<div class="head" data-fit="${o.maxW},${o.maxH}" style="left:${o.x ?? 0}px;top:${o.y}px;width:${o.w ?? 1080}px;transform:rotate(${o.r ?? -3}deg);${o.align ? `align-items:${o.align};text-align:left;` : ''}">
  <h1 class="hl" style="font-size:${o.size}px">${o.lines.join('<br>')}</h1>${o.sub ? `<div class="sub" style="font-size:${o.subSize || 44}px;transform:rotate(${o.subR ?? 1.5}deg)">${o.sub}</div>` : ''}</div>`;
const phone = (src, o) => {
  const w = o.w || 720;
  const h = Math.round((w - 40) * 16 / 9) + 40;
  return `<div class="phone" style="width:${w}px;height:${h}px;${pos(o)}"><img src="${src}.png" style="object-position:${o.op || 'center'}"></div>`;
};
const land = (src, o) => {
  const w = o.w || 1500;
  const h = Math.round((w - 44) * 9 / 16) + 44;
  return `<div class="land" style="width:${w}px;height:${h}px;${pos(o)}"><img src="${src}.png"></div>`;
};
const card = (src, o) => `<div class="card" style="width:${o.w}px;height:${o.h}px;${pos(o)}"><img src="${src}.png" style="object-position:${o.op || 'center'}"></div>${o.tag && !o.lateTag ? cardTag(o) : ''}`;
/** A card's label, drawn as its own layer (same box and tilt) so it sits above any overlapping card. */
const cardTag = (o) => `<div class="abs" style="width:${o.w}px;height:${o.h}px;${pos(o)}">${o.tag}</div>`;
const stk = (text, o) => `<div class="stk t-${o.t || 'pink'}" style="font-size:${o.size || 48}px;${pos(o)}">${o.icon ? ic(o.icon) : ''}<span>${text}</span></div>`;
const tag = (text, t = 'bolt', size = 38) => `<div class="stk t-${t} tag" style="position:absolute;font-size:${size}px">${text}</div>`;
const burst = (text, o) => {
  const n = 14, R = 50, r = 41;
  const pts = Array.from({ length: n * 2 }, (_, i) => { const a = (Math.PI * i) / n - Math.PI / 2; const rr = i % 2 ? r : R; return `${(50 + rr * Math.cos(a)).toFixed(2)},${(50 + rr * Math.sin(a)).toFixed(2)}`; }).join(' ');
  return `<div class="burst" style="width:${o.d}px;height:${o.d}px;${pos(o)}"><svg viewBox="0 0 100 100"><polygon points="${pts}" fill="${C.cream}" stroke="${C.cream}" stroke-width="9" stroke-linejoin="round"/><polygon points="${pts}" fill="${o.fill || C.bolt}" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/></svg><span style="font-size:${o.size}px;color:${o.color || C.ink}">${text}</span></div>`;
};
/** A courier head-and-shoulders render breaking out of the top of a sunset disc (sticker-outlined). */
const pop = (id, o) => {
  const S = o.d;
  const sm = S < 200 ? ' sm' : '';
  return `<div class="pop${sm}" style="width:${S}px;height:${Math.round(S * 1.5)}px;${pos(o)}"><div class="clip" style="width:${S}px;height:${Math.round(S * 1.5)}px;border-radius:0 0 ${S / 2}px ${S / 2}px">
    ${DISC(S, `left:0;bottom:0;`)}<img src="portrait-${id}.png" style="width:${Math.round(S * 1.32)}px;left:${Math.round(-S * 0.16 + (o.dx || 0) * S)}px;bottom:${Math.round(-S * 0.04)}px"></div>${o.label || ''}</div>`;
};

/** Render one layout to a JPEG, shrinking each headline until it fits its box. */
async function render(name, W, H, lang, body) {
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>${CSS(W, H)}</style></head><body class="${lang}">${body}</body></html>`;
  const file = `${cap}/_${name}.html`;
  writeFileSync(file, html);
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(() => document.fonts.ready);
  const fits = await page.evaluate(() => {
    const out = [];
    for (const box of document.querySelectorAll('[data-fit]')) {
      const [mw, mh] = box.dataset.fit.split(',').map(Number);
      const hl = box.querySelector('.hl');
      const sub = box.querySelector('.sub');
      let f = parseFloat(hl.style.fontSize);
      while ((hl.scrollWidth > mw || box.offsetHeight > mh || (sub && sub.offsetWidth > mw)) && f > 40) {
        f -= 2;
        hl.style.fontSize = `${f}px`;
        if (sub && sub.offsetWidth > mw) sub.style.fontSize = `${parseFloat(sub.style.fontSize) - 1}px`;
      }
      out.push(f);
    }
    return out;
  });
  await page.waitForTimeout(150);
  const path = `${out}/${name}.jpg`;
  await page.screenshot({ path, type: 'jpeg', quality: 92 });
  await ctx.close();
  const size = statSync(path).size;
  assert.ok(size < 8 * 1024 * 1024, `${name} under 8 MB`);
  const dim = execFileSync('identify', ['-format', '%wx%h', path], { encoding: 'utf8' });
  assert.equal(dim, `${W}x${H}`, `${name} is ${W}x${H}`);
  console.log(`${name}.jpg ${dim} ${(size / 1024).toFixed(0)} KB headline ${fits.join('/')}px`);
}

// ---------- copy ----------
const T = {
  en: {
    s1: { lines: ['<em>Run.</em> Dodge.', '<i>Deliver.</i>'], sub: 'A rooftop-to-skyway courier dash', badge: 'No ads • Plays offline', warn: 'Clank is right behind you!' },
    s2: { lines: ['Outrun', '<i>Clank</i>'], sub: 'The street-sweeper mech wants you swept up', a: ['Brush sweep', 'Crate smash', 'Surge'] },
    s3: { lines: ['7 couriers,', '<em>7 super moves</em>'], sub: 'Every courier has a special ability', burst: '7<br>heroes', new: 'New: abilities',
      names: ['Rio', 'Mina', 'Tomas', 'Esme', 'Noor', 'Oskar', 'Juno'] },
    s4: { lines: ['Grab wild', '<b>power-ups</b>'], sub: 'Zipline, glide kite, stomp boots and more', p: ['Zipline Hook', 'Glide Kite', 'Stomp Boots', 'Buddy Drone', 'Mystery Parcel'] },
    s5: { lines: ['Deliver', 'the <em>parcel</em>'], sub: 'Grab it, carry it, get it stamped', j: 'Delivery jobs', perfect: 'Perfect drop bonus' },
    s6: { lines: ['<em>5</em> neon', 'worlds'], sub: 'From Neon City to the Cosmic Skyway', st: ['Neon City', 'Sunset Canyon', 'Frost Line', 'Storm Foundry', 'Cosmic Skyway'] },
    s7: { lines: ['Epic <i>combos</i>', '& set pieces'], sub: 'Rooftop Run, Laser Alley, Rival Dash…', c: ['Vortex', 'Sky Sweep', 'Double Shift', 'Wrecking Crew'], laser: 'Laser Alley' },
    s8: { lines: ['Upgrade', 'your <b>crew</b>'], sub: 'Weekly jobs, trophies and a Route Pass', pass: 'Route Pass', week: 'Weekly jobs', troph: 'Trophies', badge: 'No ads • Plays offline' },
    tag: 'Run • Dodge • Deliver',
  },
  th: {
    s1: { lines: ['<em>วิ่ง</em> หลบ', '<i>ส่งของ!</i>'], sub: 'ซิ่งส่งพัสดุทั่วเมืองนีออน', badge: 'ไม่มีโฆษณา • เล่นออฟไลน์ได้' },
    s2: { lines: ['หนีเจ้า', '<i>แคลงค์</i> ให้พ้น!'], sub: 'หุ่นรถกวาดถนนไล่ล่าคุณไม่หยุด', a: ['แปรงกวาด', 'ลังถล่ม', 'พุ่งชาร์จ'] },
    s3: { lines: ['7 ฮีโร่', '<em>7 ท่าไม้ตาย</em>'], sub: 'ทุกคนมีสกิลพิเศษเป็นของตัวเอง', burst: '7<br>ฮีโร่', new: 'ใหม่! สกิลพิเศษ',
      names: ['Rio', 'Mina', 'Tomas', 'Esme', 'Noor', 'Oskar', 'Juno'] },
    s4: { lines: ['เก็บ<b>พาวเวอร์อัป</b>', 'สุดป่วน!'], sub: 'โหนสลิง ร่อนว่าว กระทืบพื้น และอีกเพียบ', p: ['ตะขอโหนสลิง', 'ว่าวร่อน', 'รองเท้ากระทืบ', 'โดรนคู่หู', 'กล่องปริศนา'] },
    s5: { lines: ['ส่ง<em>พัสดุ</em>', 'ให้ถึงมือ!'], sub: 'รับของ วิ่งฝ่าเมือง ประทับตราส่งสำเร็จ', j: 'งานส่งของ', perfect: 'โบนัสส่งเพอร์เฟกต์' },
    s6: { lines: ['<em>5</em> โลก', 'นีออน'], sub: 'จากเมืองนีออนสู่ทางด่วนจักรวาล', st: ['เมืองนีออน', 'หุบเขาตะวันตก', 'เส้นทางน้ำแข็ง', 'โรงหลอมพายุ', 'ทางด่วนจักรวาล'] },
    s7: { lines: ['คอมโบ<i>สุดมันส์</i>', 'ฉากสุดอลัง'], sub: 'วิ่งบนหลังคา ตรอกเลเซอร์ แข่งกับคู่ปรับ', c: ['Vortex', 'Sky Sweep', 'Double Shift', 'Wrecking Crew'], laser: 'ตรอกเลเซอร์' },
    s8: { lines: ['อัปเกรด', '<b>ทีม</b>ของคุณ'], sub: 'งานรายสัปดาห์ ถ้วยรางวัล และ Route Pass', pass: 'Route Pass', week: 'งานรายสัปดาห์', troph: 'ถ้วยรางวัล', badge: 'ไม่มีโฆษณา • เล่นออฟไลน์ได้' },
    tag: 'วิ่ง • หลบ • ส่งของ',
  },
};

// ---------- phone slides (1080x1920) ----------
const HEAD = { y: 64, maxW: 960, maxH: 560 };
const sky = (disc) => `<div class="stars"></div>${disc}`;
const PHONE_SLIDES = [
  ['run', (t) => sky(DISC(980, 'left:250px;top:470px;')) +
    streaks([[-40, 900, 260, C.cyan], [-60, 960, 180, C.pink], [-30, 1030, 120, C.cream, .6], [850, 760, 300, C.cyan, .8], [900, 820, 220, C.pink], [940, 890, 140, C.cream, .6]]) +
    head({ ...HEAD, size: 196, lines: t.s1.lines, sub: t.s1.sub }) +
    phone('p-hero', { x: 250, y: 650, w: 700, r: 4 }) +
    BOLT(140, 12, 'position:absolute;left:890px;top:500px;filter:drop-shadow(0 12px 14px rgba(6,1,14,.7))') +
    pop('rio', { x: 26, y: 1160, d: 360, r: -6 }) +
    stk(t.s1.badge, { x: 60, y: 1760, r: -3, t: 'bolt', size: 50, icon: 'check' })],
  ['clank', (t) => sky(DISC(900, 'left:-260px;top:520px;')) +
    streaks([[860, 700, 280, C.pink], [900, 770, 200, C.cyan], [940, 840, 120, C.cream, .6], [-40, 1500, 220, C.cyan, .8], [-60, 1570, 160, C.pink]]) +
    head({ ...HEAD, size: 200, lines: t.s2.lines, sub: t.s2.sub }) +
    phone('p-attack', { x: 180, y: 660, w: 720, r: -4 }) +
    stk(t.s2.a[0], { x: 600, y: 1170, r: 5, t: 'pink', size: 52, icon: 'clank' }) +
    stk(t.s2.a[1], { x: 30, y: 1420, r: -6, t: 'bolt', size: 52, icon: 'siren' }) +
    stk(t.s2.a[2], { x: 700, y: 1560, r: 4, t: 'cyan', size: 52, icon: 'hyper' })],
  ['abilities', (t) => sky(DISC(940, 'left:300px;top:480px;')) +
    streaks([[-40, 820, 240, C.cyan], [-60, 890, 160, C.pink], [880, 1140, 260, C.pink], [920, 1210, 160, C.cyan]]) +
    head({ ...HEAD, size: 180, lines: t.s3.lines, sub: t.s3.sub }) +
    phone('p-ability-esme', { x: 200, y: 640, w: 680, r: 3 }) +
    burst(t.s3.burst, { x: 760, y: 560, d: 270, r: 10, size: 74 }) +
    stk(t.s3.new, { x: 36, y: 820, r: -7, t: 'pink', size: 50, icon: 'star' }) +
    `<div class="strip" style="left:30px;top:1525px;width:1020px;height:190px;transform:rotate(-2deg)"></div>` +
    t.s3.names.map((n, i) => pop(CREW[i], { x: 52 + i * 142, y: 1380 - (i % 2) * 16, d: 128, r: (i % 2 ? 3 : -3),
      label: `<div class="stk t-${['pink', 'cyan', 'bolt'][i % 3]} name" style="bottom:-62px;font-size:30px;padding:.18em .45em .22em;border-width:3px;box-shadow:0 0 0 5px ${C.cream}">${n}</div>` })).join('')],
  ['powerups', (t) => sky(DISC(900, 'left:-200px;top:560px;')) +
    streaks([[870, 700, 260, C.cyan], [910, 770, 180, C.bolt], [-40, 1620, 220, C.pink], [-60, 1690, 140, C.cyan]]) +
    head({ ...HEAD, size: 180, lines: t.s4.lines, sub: t.s4.sub }) +
    phone('p-zip', { x: 300, y: 650, w: 700, r: 4 }) +
    card('p-kite', { x: 40, y: 1080, w: 360, h: 470, r: -7, op: '50% 45%', tag: tag(t.s4.p[1], 'cyan', 34) }) +
    stk(t.s4.p[0], { x: 30, y: 730, r: -5, t: 'bolt', size: 46, icon: 'zip' }) +
    stk(t.s4.p[2], { x: 70, y: 1660, r: 3, t: 'pink', size: 44, icon: 'stomp' }) +
    stk(t.s4.p[3], { x: 640, y: 1770, r: -3, t: 'cream', size: 44, icon: 'drone' })],
  ['delivery', (t) => sky(DISC(960, 'left:180px;top:460px;')) +
    streaks([[-40, 760, 260, C.bolt], [-60, 830, 170, C.pink], [880, 1500, 240, C.cyan], [920, 1570, 150, C.cream, .6]]) +
    head({ ...HEAD, size: 196, lines: t.s5.lines, sub: t.s5.sub }) +
    phone('p-delivered', { x: 190, y: 650, w: 700, r: -3 }) +
    stk(t.s5.j, { x: 640, y: 800, r: 6, t: 'bolt', size: 52, icon: 'parcel' }) +
    stk(t.s5.perfect, { x: 40, y: 1690, r: -4, t: 'cyan', size: 46, icon: 'deliver' })],
  ['worlds', (t) => sky(DISC(1100, 'left:-10px;top:520px;opacity:.9')) +
    streaks([[-40, 700, 220, C.cyan], [880, 690, 220, C.pink]]) +
    head({ ...HEAD, maxH: 520, size: 220, lines: t.s6.lines, sub: t.s6.sub }) +
    (() => {
      const cards = [[1, 40, 650, -5], [2, 600, 670, 5], [3, 320, 1050, -2], [4, 40, 1440, 4], [5, 600, 1420, -4]].map(([s, x, y, r]) =>
        ({ x, y, r, w: 440, h: 360, op: '50% 74%', lateTag: true, tag: tag(t.s6.st[s - 1], ['pink', 'bolt', 'cyan', 'pink', 'bolt'][s - 1], 40), src: `p-stage${s}` }));
      return cards.map((o) => card(o.src, o)).join('') + cards.map(cardTag).join('');
    })()],
  ['combos', (t) => sky(DISC(900, 'left:330px;top:500px;')) +
    streaks([[-40, 1000, 240, C.pink], [-60, 1070, 160, C.cyan], [900, 1600, 220, C.bolt]]) +
    head({ ...HEAD, size: 180, lines: t.s7.lines, sub: t.s7.sub }) +
    phone('p-vortex', { x: 330, y: 650, w: 690, r: 4 }) +
    card('p-laser', { x: 34, y: 1010, w: 380, h: 520, r: -6, op: '50% 60%', tag: tag(t.s7.laser, 'pink', 36) }) +
    stk(t.s7.c[0], { x: 40, y: 730, r: -6, t: 'cyan', size: 50, icon: 'combo' }) +
    stk(t.s7.c[1], { x: 60, y: 870, r: 3, t: 'bolt', size: 44, icon: 'kite' }) +
    stk(t.s7.c[2], { x: 50, y: 1640, r: -3, t: 'pink', size: 44, icon: 'drone' }) +
    stk(t.s7.c[3], { x: 560, y: 1770, r: 3, t: 'cream', size: 44, icon: 'stomp' })],
  ['crew', (t) => sky(DISC(960, 'left:-240px;top:520px;')) +
    streaks([[880, 700, 240, C.cyan], [920, 770, 160, C.pink], [-40, 1300, 200, C.bolt]]) +
    head({ ...HEAD, size: 196, lines: t.s8.lines, sub: t.s8.sub }) +
    phone('p-crew', { x: 34, y: 650, w: 650, r: -3 }) +
    pop('juno', { x: 790, y: 570, d: 230, r: 8 }) +
    stk(t.s8.week, { x: 690, y: 960, r: -5, t: 'cyan', size: 40, icon: 'week' }) +
    stk(t.s8.troph, { x: 730, y: 1060, r: 4, t: 'pink', size: 40, icon: 'trophy' }) +
    card('p-shop', { x: 680, y: 1180, w: 360, h: 460, r: 5, op: '50% 28%' }) +
    stk(t.s8.pass, { x: 640, y: 1640, r: -4, t: 'bolt', size: 48, icon: 'pass' }) +
    stk(t.s8.badge, { x: 90, y: 1785, r: -2, t: 'ink', size: 48, icon: 'check' })],
];
const PONLY = process.env.SLIDES ? new Set(process.env.SLIDES.split(',').map(Number)) : null; // e.g. SLIDES=1,3
const PARTS = new Set((process.env.PARTS || 'phone,tablet,feature,sheet').split(','));
const LANGS = (process.env.LANGS || 'en,th').split(',');
for (const lang of PARTS.has('phone') ? LANGS : []) {
  for (const [i, [slug, make]] of PHONE_SLIDES.entries()) {
    if (PONLY && !PONLY.has(i + 1)) continue;
    await render(`${lang}-phone-0${i + 1}-${slug}`, 1080, 1920, lang, make(T[lang]));
  }
}

// ---------- tablet slides (2560x1440, landscape) ----------
const THEAD = { x: 110, y: 0, w: 1000, maxW: 880, maxH: 640, align: 'flex-start', r: -3 };
const TAB_SLIDES = [
  ['run', (t) => sky(DISC(1200, 'left:1500px;top:-80px;')) + streaks([[-40, 1100, 360, C.cyan], [-60, 1180, 240, C.pink], [2300, 1250, 320, C.cyan]]) +
    `<div class="wm abs" style="left:110px;top:120px;width:380px">${wordmark}</div>` +
    head({ ...THEAD, y: 420, size: 200, lines: t.s1.lines, sub: t.s1.sub }) +
    land('t-attack', { x: 1010, y: 250, w: 1480, r: 3 }) +
    pop('rio', { x: 110, y: 960, d: 330, r: -6 }) +
    BOLT(130, 12, 'position:absolute;left:2380px;top:1080px;filter:drop-shadow(0 12px 14px rgba(6,1,14,.7))') +
    stk(t.s1.badge, { x: 560, y: 1200, r: -3, t: 'bolt', size: 60, icon: 'check' })],
  ['abilities', (t) => sky(DISC(1150, 'left:1350px;top:-120px;')) + streaks([[-40, 1180, 320, C.pink], [2300, 1240, 300, C.cyan]]) +
    head({ ...THEAD, y: 170, size: 170, lines: t.s3.lines, sub: t.s3.sub }) +
    land('t-ability', { x: 1060, y: 260, w: 1400, r: -3 }) +
    burst(t.s3.burst, { x: 2250, y: 130, d: 260, r: 10, size: 72 }) +
    t.s3.names.map((n, i) => pop(CREW[i], { x: 110 + i * 132, y: 860 - (i % 2) * 14, d: 120, r: (i % 2 ? 3 : -3),
      label: `<div class="stk t-${['pink', 'cyan', 'bolt'][i % 3]} name" style="bottom:-56px;font-size:28px;padding:.18em .45em .22em;border-width:3px;box-shadow:0 0 0 5px ${C.cream}">${n}</div>` })).join('') +
    stk(t.s3.new, { x: 120, y: 1220, r: -4, t: 'pink', size: 54, icon: 'star' })],
  ['powerups', (t) => sky(DISC(1150, 'left:1500px;top:-60px;')) + streaks([[-40, 1150, 320, C.cyan], [2300, 1240, 300, C.bolt]]) +
    head({ ...THEAD, y: 220, size: 190, lines: t.s4.lines, sub: t.s4.sub }) +
    land('t-zip', { x: 1060, y: 300, w: 1400, r: 3 }) +
    stk(t.s4.p[0], { x: 120, y: 870, r: -5, t: 'bolt', size: 52, icon: 'zip' }) +
    stk(t.s4.p[1], { x: 560, y: 900, r: 4, t: 'cyan', size: 52, icon: 'kite' }) +
    stk(t.s4.p[2], { x: 140, y: 1060, r: 3, t: 'pink', size: 52, icon: 'stomp' }) +
    stk(t.s4.p[3], { x: 600, y: 1090, r: -4, t: 'cream', size: 52, icon: 'drone' })],
  ['delivery', (t) => sky(DISC(1150, 'left:1400px;top:-100px;')) + streaks([[-40, 1180, 320, C.bolt], [2300, 1250, 300, C.pink]]) +
    head({ ...THEAD, y: 230, size: 200, lines: t.s5.lines, sub: t.s5.sub }) +
    land('t-delivered', { x: 1060, y: 280, w: 1400, r: -3 }) +
    stk(t.s5.j, { x: 120, y: 900, r: -4, t: 'bolt', size: 56, icon: 'parcel' }) +
    stk(t.s8.badge, { x: 120, y: 1080, r: 3, t: 'ink', size: 54, icon: 'check' }) +
    pop('mina', { x: 2250, y: 980, d: 260, r: 6 })],
];
for (const lang of PARTS.has('tablet') ? LANGS : []) {
  for (const [i, [slug, make]] of TAB_SLIDES.entries()) {
    if (PONLY && !PONLY.has(i + 1)) continue;
    await render(`${lang}-tablet-0${i + 1}-${slug}`, 2560, 1440, lang, make(T[lang]));
  }
}

// ---------- feature graphic (1024x500, no alpha; centre ~40% kept free of text) ----------
if (PARTS.has('feature')) {
  await render('feature-graphic-ad', 1024, 500, 'en',
    `<img src="f-scene.png" style="position:absolute;inset:0;width:1024px;height:500px;object-fit:cover">` +
    `<div class="abs" style="inset:0;background:linear-gradient(90deg,rgba(18,7,32,.88),rgba(18,7,32,.5) 30%,rgba(18,7,32,0) 46%,rgba(18,7,32,0) 70%,rgba(18,7,32,.55))"></div>` +
    `<div class="wm abs" style="left:38px;top:64px;width:270px;transform:rotate(-3deg)">${wordmark}</div>` +
    stk(T.en.tag, { x: 40, y: 352, r: -3, t: 'bolt', size: 30 }) +
    pop('rio', { x: 790, y: 150, d: 210, r: 5 }) +
    BOLT(70, 14, 'position:absolute;left:930px;top:40px;filter:drop-shadow(0 6px 8px rgba(6,1,14,.7))'));
}

// ---------- contact sheet: every phone slide small, EN rows then TH rows ----------
if (PARTS.has('sheet')) {
  const files = ['en', 'th'].flatMap((l) => PHONE_SLIDES.map(([slug], i) => `${out}/${l}-phone-0${i + 1}-${slug}.jpg`));
  execFileSync('montage', [...files, '-tile', '4x4', '-geometry', '256x455+8+8', '-background', '#140a22', '-quality', '90', `${out}/preview-sheet.jpg`]);
  console.log('preview-sheet.jpg', execFileSync('identify', ['-format', '%wx%h', `${out}/preview-sheet.jpg`], { encoding: 'utf8' }));
}
assert.deepEqual(errors, [], errors.join('\n'));
await browser.close();
console.log(`ads -> ${out}`);
