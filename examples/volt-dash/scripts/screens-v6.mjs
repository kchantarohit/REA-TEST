// v6 walk-through of the NEW things only (the v5 walk-through is scripts/screens.mjs).
// Headless, built android/assets/index.html at 390x844, touch, isMobile, DPR 1, SwiftShader.
// Shots go to out/screens-v6/: each courier ability live, the full meter + button, every new
// power-up in use, a power-up combo, a delivery (pickup, en route, DELIVERED), the shop's
// ability training, the crew card, the volume sliders, and the v5 audit fixes (impact frame,
// crate landing marker, two-row Spark river). Fails on any console or page error.
// (v5 notes follow.) v5 walk-through: v1/v2/v3/v4 -> v5 save
// migration; the home Route Pass ticket and its sheet (scooter skins); weekly challenges on the
// Jobs board; the seven-strong crew; the hidden Feel panel (5 taps on the version label); the
// 3-2-1-GO countdown; the scripted first run (late dodge = near-miss, the gentle Clank sweep,
// the Rooftop Run); near-miss slow-mo; crash hit-stop; each Clank attack with its telegraph;
// every set piece (Rooftop Run, Laser Alley, Slick Street, Rival Dash, Spark Rush); the ghost
// best line and NEW BEST; the results story; stages 1-5; draw calls per graphics tier; 44px
// targets on small and large phones; Back routing.
// Saves PNGs to out/screens-v5/ and fails on any console or page error.
// Some moments last a fraction of a second (hit-stop 0.11 s, slow-mo 0.25 s); debug hooks
// (?debug=1 only) stretch them so a software-rendered screenshot can catch them.
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright'); // preinstalled globally (NODE_PATH), not a project dependency

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shots = resolve(root, 'out/screens-v6');
rmSync(shots, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
const base = pathToFileURL(resolve(root, 'android/assets/index.html')).href;
const SAVE5 = 'voltdash.save.v6';
const SAVE4 = 'voltdash.save.v4';
const SAVE3 = 'voltdash.save.v3';
const SAVE2 = 'voltdash.save.v2';
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
const want = (k) => !ONLY || ONLY.has(k);
const d = new Date();
const TODAY = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const saved = [];

async function newPage(viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const cdp = await context.newCDPSession(page);
  const h = {
    page,
    context,
    state: () => page.evaluate(() => window.__voltState()),
    save: () => page.evaluate(() => window.__voltSave()),
    back: () => page.evaluate(() => window.__onBack()),
    dbg: (fn, arg) => page.evaluate(([f, a]) => window.__voltDebug[f](a), [fn, arg]),
    wait: (ms) => page.waitForTimeout(ms),
    until: (fn, arg, timeout = 60_000) => page.waitForFunction(fn, arg, { timeout, polling: 16 }),
    async shot(name) {
      await page.screenshot({ path: `${shots}/${name}.png` });
      saved.push(name);
    },
    async tap(sel) {
      await page.locator(sel).first().tap({ force: true }); // the road button arrow nudges forever, so it is never 'stable'
    },
    async swipe(x0, y0, x1, y1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
      for (let i = 1; i <= 3; i++) {
        const t = i / 3;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
  };
  return h;
}

/** A mid-game v5 save: plenty of currency, one of each supply, some stats, trophies and pass progress. */
const seeded = {
  v: 6, settings: { sound: true, music: true, vibe: true, quality: 'medium' }, best: 8250, cells: 24000, gems: 80, level: 7, xp: 420, tutorialDone: true, runs: 12,
  items: { headstart: 2, revive: 1, booster: 1, mystery: 1, scooter: 2 },
  upgrades: { magnet: 1, spring: 3, shield: 2, x2: 1, hyper: 2 },
  chars: { rio: 2, mina: 1, tomas: 1, esme: 1, noor: 1, oskar: 1, juno: 1 },
  abil: { rio: { dur: 2, rate: 3 }, mina: { dur: 1, rate: 1 } },
  selected: 'rio',
  missions: { tier: 3, progress: [999999, 40, 2], claimed: [false, false, false] },
  daily: { last: '', streak: 0 },
  word: { day: TODAY, got: [true, true, false, false, false], claimed: false },
  stats: { runs: 12, meters: 6400, bestMeters: 1320, sparks: 2310, gems: 9, jumps: 260, rolls: 140, bestCombo: 11, escapes: 4, caught: 1, scooters: 2, words: 1, stage: 3, near: 31, shook: 5, pieces: 4, rivals: 1 },
  ach: ['first', 'onfire', 'swept'],
  pass: { xp: 4300, paid: 7 },
  skins: { own: [0, 1], sel: 1 },
};
const quiet = { headstart: false, revive: false, booster: false, scooter: false };
async function seed(h, data, query = '?seed=7&debug=1') {
  await h.page.goto(base + query);
  await h.page.evaluate(([k, v]) => {
    localStorage.clear();
    localStorage.setItem(k, v);
  }, [SAVE5, JSON.stringify(data)]);
  await h.page.goto(base + query);
  await h.wait(1300);
}
async function startRun(h, waitPlaying = true) {
  await h.tap('#btn-play');
  await h.wait(350);
  await h.tap('[data-act="go"]');
  if (waitPlaying) await h.until(() => window.__voltState().mode === 'playing', null, 20_000);
}


const AB = ['rio', 'mina', 'tomas', 'esme', 'noor', 'oskar', 'juno'];
const ahead = (k, lo, hi, lane = null) => window.__voltState().ahead.some((o) => (k === '*' || o.k === k) && o.a > lo && o.a < hi && (lane == null || o.l === lane));
const perf = {};

// ---------- 1. abilities: meter full + button, then each of the seven live ----------
if (want('abilities')) {
  for (const id of AB) {
    const h = await newPage();
    await seed(h, { ...seeded, selected: id, tips: { ability: id !== 'rio' }, loadout: { ...quiet } }, `?seed=${50 + AB.indexOf(id)}&debug=1&god=1&stage=${id === 'esme' || id === 'mina' ? 2 : 1}`);
    await startRun(h);
    await h.until(() => window.__voltState().run > 4 && window.__voltState().chase === 'away', null, 30_000);
    assert.ok(await h.dbg('charge'), `${id}: meter fills`);
    await h.wait(450);
    if (id === 'rio') {
      assert.ok(await h.page.locator('#btn-ability.full').isVisible(), 'button pulses when full');
      const box = await h.page.locator('#btn-ability').boundingBox();
      assert.ok(box.width >= 56 && box.height >= 56, `ability button ${box.width}px`);
      assert.ok(await h.page.locator('#tutorial.tip').isVisible(), 'first-time tip shows');
      await h.shot('80-ability-meter-full');
    }
    if (id === 'esme' || id === 'mina' || id === 'tomas') await h.until(() => window.__voltState().ahead.filter((o) => o.a > 12 && o.a < 70).length >= 3, null, 40_000);
    if (id === 'noor' || id === 'juno') {
      // fire it with the two-finger tap this time
      await h.page.evaluate(() => {
        const c = document.querySelector('#game canvas');
        const mk = (id, x) => new Touch({ identifier: id, target: c, clientX: x, clientY: 500 });
        const t1 = mk(1, 120);
        const t2 = mk(2, 270);
        c.dispatchEvent(new TouchEvent('touchstart', { changedTouches: [t1], touches: [t1], bubbles: true, cancelable: true }));
        c.dispatchEvent(new TouchEvent('touchstart', { changedTouches: [t2], touches: [t1, t2], bubbles: true, cancelable: true }));
        c.dispatchEvent(new TouchEvent('touchend', { changedTouches: [t2], touches: [t1], bubbles: true, cancelable: true }));
        c.dispatchEvent(new TouchEvent('touchend', { changedTouches: [t1], touches: [], bubbles: true, cancelable: true }));
      });
    } else await h.tap('#btn-ability');
    await h.wait(80);
    let st = await h.state();
    assert.ok(st.abOn > 0, `${id}: ability running (${JSON.stringify({ on: st.abOn, full: st.abFull })})`);
    if (id === 'noor') {
      await h.swipe(200, 600, 200, 480);
      await h.wait(260);
      await h.swipe(200, 600, 200, 480);
      await h.wait(250);
    } else if (id === 'rio' || id === 'tomas') await h.wait(700);
    else await h.wait(id === 'juno' ? 500 : 380);
    st = await h.state();
    await h.shot(`81-ability-${id}`);
    if (id === 'esme') assert.ok(st.ahead.filter((o) => o.a > 3 && o.a < 110).length === 0, `Spark Storm cleared the road: ${JSON.stringify(st.ahead)}`);
    if (id === 'noor') assert.ok(st.y > 1.5, `Air Time double jump (y ${st.y})`);
    if (id === 'rio') perf.ability = (await h.dbg('info')).calls;
    console.log(`ability ${id}: ok`);
    await h.context.close();
  }
}

// ---------- 2. the new power-ups in use, a combo, the road Mystery Parcel ----------
if (want('powers')) {
  const run = async (q) => {
    const h = await newPage();
    await seed(h, { ...seeded, loadout: { ...quiet } }, q);
    await startRun(h);
    await h.until(() => window.__voltState().run > 4 && window.__voltState().chase === 'away', null, 30_000);
    return h;
  };
  // a real hook on the road (seeded run), seen from afar with its light column
  {
    const h = await run('?seed=61&debug=1&god=1');
    await h.until(() => window.__voltState().powersAhead.some((p) => p.a > 25 && p.a < 60), null, 90_000);
    await h.shot('82-powerup-from-afar');
    await h.context.close();
  }
  {
    const h = await run('?seed=62&debug=1&god=1');
    await h.dbg('power', 'zip');
    await h.wait(900);
    assert.ok((await h.state()).zip, 'riding the zipline');
    await h.shot('83-zipline');
    await h.until(() => !window.__voltState().zip, null, 20_000);
    await h.wait(700);
    const st = await h.state();
    assert.ok(st.mode === 'playing' && st.y < 0.1, 'dropped back onto the road');
    await h.context.close();
  }
  {
    const h = await run('?seed=63&debug=1&god=1');
    await h.dbg('power', 'kite');
    await h.wait(200);
    assert.ok((await h.state()).kite, 'kite held');
    await h.swipe(200, 600, 200, 480);
    await h.wait(700);
    assert.ok((await h.state()).glide, 'gliding');
    await h.swipe(200, 600, 80, 605);
    await h.wait(300);
    await h.shot('84-glide-kite');
    await h.until(() => !window.__voltState().glide, null, 20_000);
    await h.wait(800);
    assert.equal((await h.state()).mode, 'playing', 'glide landed safely');
    await h.context.close();
  }
  {
    const h = await run('?seed=64&debug=1&god=1');
    await h.dbg('power', 'stomp');
    await h.until(() => {
      const s = window.__voltState();
      return s.ahead.some((o) => o.l === s.lane && o.a > 8 && o.a < 20 && o.k !== 'gap');
    }, null, 40_000);
    await h.swipe(200, 500, 200, 620);
    await h.wait(120);
    await h.shot('85-stomp-boots');
    await h.context.close();
  }
  {
    const h = await run('?seed=65&debug=1&god=1');
    await h.dbg('power', 'drone');
    await h.wait(1500);
    assert.ok((await h.state()).drone, 'drone out');
    await h.shot('86-buddy-drone');
    await h.dbg('power', 'x2');
    await h.wait(250);
    assert.ok((await h.state()).combos.includes('shift'), 'Double Shift combo');
    await h.shot('87-combo-double-shift');
    await h.context.close();
  }
  {
    const h = await run('?seed=66&debug=1&god=1');
    await h.dbg('power', 'magnet');
    await h.dbg('power', 'hyper');
    await h.wait(250);
    assert.ok((await h.state()).combos.includes('vortex'), 'Vortex combo');
    await h.shot('88-combo-vortex');
    await h.context.close();
  }
  {
    const h = await run('?seed=67&debug=1&god=1');
    await h.dbg('power', 'parcel');
    await h.wait(700);
    await h.shot('89-mystery-parcel-unbox');
    await h.context.close();
  }
}

// ---------- 3. a delivery: parcel ahead, en route, the door, DELIVERED ----------
if (want('delivery')) {
  const h = await newPage();
  await seed(h, { ...seeded, loadout: { ...quiet } }, '?seed=71&debug=1&god=1');
  await startRun(h);
  await h.until(() => window.__voltState().run > 5 && window.__voltState().chase === 'away', null, 30_000);
  await h.dbg('parcel', 55);
  await h.wait(700);
  await h.shot('90-delivery-parcel-ahead');
  await h.until(() => window.__voltState().deliv === 'carry', null, 20_000);
  await h.wait(300);
  await h.shot('91-delivery-picked-up');
  await h.wait(3000);
  const st = await h.state();
  assert.ok(st.delivDist > 0 && st.delivT > 0, 'HUD shows distance and time');
  assert.ok(await h.page.locator('#deliv.carry').isVisible(), 'delivery chip visible');
  await h.shot('92-delivery-en-route');
  await h.dbg('door', 60);
  await h.wait(900);
  await h.shot('93-delivery-door');
  await h.until(() => window.__voltState().deliveries > 0, null, 20_000);
  await h.wait(250);
  await h.shot('94-delivered');
  await h.context.close();
}

// ---------- 4. menus: shop ability training, crew card, volume sliders ----------
if (want('menus')) {
  const h = await newPage();
  await seed(h, seeded);
  await h.tap('.nav-btn[data-tab="shop"]');
  await h.wait(500);
  await h.tap('[data-shop-tab="abilities"]');
  await h.wait(400);
  assert.equal(await h.page.locator('.ab-card').count(), 7, 'seven abilities in the shop');
  await h.shot('95-shop-abilities');
  const cells0 = (await h.save()).cells;
  await h.tap('[data-act="ab-up"][data-arg="rio"]');
  await h.wait(400);
  const sv = await h.save();
  assert.ok(sv.abil.rio.dur === 3 && sv.cells < cells0, 'training charges and levels up');
  await h.tap('[data-shop-tab="upgrades"]');
  await h.wait(300);
  await h.page.locator('#shop-list .row-card').nth(6).scrollIntoViewIfNeeded();
  await h.wait(200);
  await h.shot('96-shop-new-powerups');
  await h.tap('.nav-btn[data-tab="chars"]');
  await h.wait(900);
  assert.ok((await h.page.locator('#char-card').innerText()).includes('Rush Hour'), 'crew card shows the ability');
  await h.shot('97-crew-card-ability');
  await h.tap('.nav-btn[data-tab="home"]');
  await h.wait(300);
  await h.tap('#btn-settings');
  await h.wait(500);
  await h.page.locator('#vol-music').evaluate((el) => {
    el.value = '55';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await h.wait(200);
  assert.equal((await h.save()).settings.musicVol, 55, 'music volume saved');
  await h.shot('98-settings-volume');
  await h.tap('.nav-btn[data-tab="trophies"]').catch(() => {});
  await h.context.close();
}

// ---------- 5. v5 audit fixes: impact frame, crate marker, two-row Spark river; Medium draw calls ----------
if (want('fixes')) {
  {
    const h = await newPage();
    await seed(h, { ...seeded, gems: 0, items: { ...seeded.items, revive: 0 }, loadout: { ...quiet } }, '?seed=11&debug=1&god=1');
    await startRun(h);
    await h.wait(3500);
    // steady state, measured like v5: once Clank has dropped out of shot (he adds ~40-60 calls while he looms)
    await h.until(() => !window.__voltState().clankShown, null, 30_000);
    const info = [];
    for (let i = 0; i < 10; i++) {
      info.push((await h.dbg('info')).calls);
      await h.wait(300);
    }
    perf.medium = Math.max(...info);
    perf.mediumMedian = info.sort((a, b) => a - b)[5];
    await h.dbg('crash', 0);
    await h.wait(60);
    await h.shot('99a-crash-impact-frame');
    await h.context.close();
  }
  {
    const h = await newPage();
    await seed(h, { ...seeded, loadout: { ...quiet } }, '?seed=21&debug=1&god=1');
    await startRun(h);
    await h.until(() => window.__voltState().chase === 'away' && window.__voltState().run > 4, null, 60_000);
    await h.dbg('attack', 'smash');
    await h.until(() => window.__voltState().attack === 'hit', null, 20_000);
    await h.wait(300);
    await h.shot('99b-crate-landing-marker');
    await h.context.close();
  }
  {
    const h = await newPage();
    await seed(h, { ...seeded, loadout: { ...quiet } }, '?seed=31&debug=1&god=1&stage=3&piece=rush');
    await startRun(h);
    await h.until(() => window.__voltState().piece === 'rush', null, 60_000);
    await h.wait(2400);
    await h.shot('99c-spark-rush-river');
    await h.context.close();
  }
  console.log('draw calls (Medium, stage 1, steady): max', perf.medium, 'median', perf.mediumMedian, '| Rio ability live:', perf.ability);
  // the v5 build on the same seed and moment measures 93 / 93 / 100 (scripts run by hand, see AUDIT.md v6)
  assert.ok(perf.medium <= 105 && perf.mediumMedian <= 96, `Medium draw calls ${perf.medium} / ${perf.mediumMedian}`);
}

await browser.close();
console.log(`screens: ${saved.length} -> ${shots}`);
console.log(`console/page errors: ${errors.length}`);
for (const e of errors) console.log('  ' + e);
assert.equal(errors.length, 0, 'expected zero console errors');
