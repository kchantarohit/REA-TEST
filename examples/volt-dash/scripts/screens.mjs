// Headless check of the built android/assets/index.html at a phone viewport (390x844,
// touch, isMobile, DPR 1, SwiftShader WebGL). v5 walk-through: v1/v2/v3/v4 -> v5 save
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
const shots = resolve(root, 'out/screens-v5');
rmSync(shots, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
const base = pathToFileURL(resolve(root, 'android/assets/index.html')).href;
const SAVE5 = 'voltdash.save.v6'; // v6: the current key (this v5 walk-through still runs against the v6 build)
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
  v: 5, settings: { sound: true, music: true, vibe: true, quality: 'high' }, best: 8250, cells: 24000, gems: 80, level: 7, xp: 420, tutorialDone: true, runs: 12,
  items: { headstart: 2, revive: 1, booster: 1, mystery: 1, scooter: 2 },
  upgrades: { magnet: 1, spring: 3, shield: 2, x2: 1, hyper: 2 },
  chars: { rio: 2, tomas: 1, esme: 1 },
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

// ---------- 1. migrations: v1 / v2 / v3 / v4 -> v5 ----------
if (want('migrate')) {
  const cases = [
    ['v1', { 'voltdash.best': '4321', 'voltdash.cells': '987', 'voltdash.muted': 'true' }, (s) => s.best === 4321 && s.cells === 987 && s.settings.sound === false && s.tutorialDone],
    ['v2', { [SAVE2]: JSON.stringify({ v: 2, best: 8250, cells: 24000, gems: 80, level: 7, chars: { volt: 2, moss: 1 }, selected: 'moss', missions: { tier: 3, progress: [9, 40, 2], claimed: [false, false, false] } }) }, (s) => s.chars.rio === 2 && s.chars.tomas === 1 && s.selected === 'tomas' && s.gems === 80],
    ['v3', { [SAVE3]: JSON.stringify({ ...seeded, v: 3, pass: undefined, outfits: { rio: { own: [0, 1], sel: 1 } }, settings: { music: false, quality: 'high' } }) }, (s) => s.outfits.rio.sel === 1 && s.settings.music === false && s.best === 8250],
    ['v4', { [SAVE4]: JSON.stringify({ ...seeded, v: 4, pass: undefined, skins: undefined, settings: { ...seeded.settings, quality: 'medium' } }) }, (s) => s.settings.quality === 'medium' && s.cells === 24000 && s.stats.bestMeters === 1320 && s.pass.xp === 0],
  ];
  for (const [name, store, ok] of cases) {
    const h = await newPage();
    await h.page.goto(base);
    await h.page.evaluate((st) => {
      localStorage.clear();
      for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v);
    }, store);
    await h.page.goto(base);
    await h.wait(1300);
    const s = await h.save();
    assert.equal(s.v, 6);
    assert.ok(ok(s), `${name} -> v5 carries progress`);
    assert.ok(await h.page.evaluate((k) => !!localStorage.getItem(k), SAVE5), `${name}: v5 save written`);
    console.log(`${name} -> v5 ok`);
    if (name === 'v4') await h.shot('00-migrated-from-v4');
    await h.context.close();
  }
}

// ---------- 2. menus: home Route Pass, pass sheet, weekly challenges, crew, feel panel ----------
if (want('menus')) {
  const h = await newPage();
  await seed(h, seeded);
  assert.equal(await h.back(), 'exit', 'Back on the home tab exits');
  assert.ok((await h.page.locator('#btn-pass').innerText()).includes('Tier'), 'home shows the Route Pass tier');
  await h.shot('01-home-route-pass');
  await h.tap('#btn-pass');
  await h.wait(500);
  assert.equal((await h.state()).sheet, 'pass');
  assert.equal(await h.page.locator('.tier-tile').count(), 30, '30 tiers');
  await h.shot('02-route-pass');
  await h.tap('[data-act="skin"][data-arg="0"]');
  await h.wait(200);
  assert.equal((await h.save()).skins.sel, 0, 'scooter skin switched');
  assert.equal(await h.back(), 'closed');
  await h.tap('.nav-btn[data-tab="missions"]');
  await h.wait(500);
  assert.equal(await h.page.locator('#weekly-list .w-card').count(), 5, 'five weekly challenges');
  await h.page.locator('#weekly-list').scrollIntoViewIfNeeded();
  await h.wait(300);
  await h.shot('03-jobs-weekly');
  await h.tap('.nav-btn[data-tab="chars"]');
  await h.wait(900);
  assert.equal(await h.page.locator('#char-dots .crew-face').count(), 7, 'seven couriers in the strip');
  await h.tap('.crew-face[data-arg="6"]');
  await h.wait(900);
  assert.ok((await h.page.locator('#char-card').innerText()).includes('Juno'));
  await h.shot('04-crew-juno');
  await h.tap('.nav-btn[data-tab="trophies"]');
  await h.wait(400);
  await h.tap('[data-act="trophy-tab"][data-arg="stats"]');
  await h.wait(300);
  await h.shot('05-logbook');
  // Feel panel: 5 taps on the version label
  await h.tap('.nav-btn[data-tab="home"]');
  await h.wait(300);
  await h.tap('#btn-settings');
  await h.wait(500);
  await h.shot('06-settings');
  for (let i = 0; i < 5; i++) await h.tap('[data-act="ver"]');
  await h.wait(500);
  assert.equal((await h.state()).sheet, 'feel', 'five taps open the Feel panel');
  await h.page.locator('#feel-jump').evaluate((el) => {
    el.value = '1.9';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await h.wait(200);
  assert.equal(JSON.parse(await h.page.evaluate(() => localStorage.getItem('voltdash.feel.v1'))).jump, 1.9, 'feel value saved under its own key');
  await h.shot('07-feel-panel');
  await h.tap('[data-act="feel-reset"]');
  await h.wait(300);
  assert.equal(JSON.parse(await h.page.evaluate(() => localStorage.getItem('voltdash.feel.v1'))).jump, 1.6, 'reset to defaults');
  await h.context.close();
}

// ---------- 3. the first run: countdown, near-miss, gentle Clank sweep, Rooftop Run ----------
if (want('first')) {
  const h = await newPage();
  await h.page.goto(base + '?seed=3&debug=1');
  await h.page.evaluate(() => localStorage.clear());
  await h.page.goto(base + '?seed=3&debug=1');
  await h.wait(1200);
  await startRun(h, false);
  await h.until(() => window.__voltState().mode === 'countdown', null, 10_000);
  await h.wait(250);
  await h.shot('10-countdown-3');
  await h.until(() => document.querySelector('#countdown b.go'), null, 10_000);
  await h.wait(120);
  await h.shot('11-countdown-go');
  await h.until(() => window.__voltState().mode === 'playing', null, 10_000);
  let st = await h.state();
  assert.ok(st.opening && st.tut === 1, 'scripted opening + tutorial on the first run');
  // a late dodge of the first pod = a near-miss
  await h.until(() => window.__voltState().ahead.some((o) => o.k === 'pod' && o.l === 1 && o.a <= 9 && o.a > 2), null, 30_000);
  await h.swipe(200, 600, 80, 605);
  await h.until(() => window.__voltState().near > 0, null, 5000);
  await h.shot('12-first-run-near-miss');
  // the gentle sweep telegraph, then its result
  await h.until(() => window.__voltState().attack === 'warn', null, 30_000);
  st = await h.state();
  assert.equal(st.attackKind, 'sweep', 'the opening throws a sweep');
  await h.wait(200);
  // step out of the red lane, then film the telegraph
  await h.swipe(200, 600, st.lane === 2 ? 80 : 320, 605);
  await h.wait(60);
  await h.shot('13-first-run-sweep-warning');
  await h.until(() => window.__voltState().shook > 0, null, 10_000);
  await h.wait(150);
  await h.shot('14-first-run-shook-clank');
  // line up on the middle lane for the Rooftop Run's ramp
  await h.until(() => window.__voltState().ahead.some((o) => o.k === 'pod' && o.l === 1 && o.a < 70 && o.a > 22), null, 30_000);
  for (let st2 = await h.state(); st2.lane !== 1; st2 = await h.state()) {
    await h.swipe(200, 600, st2.lane < 1 ? 320 : 80, 605);
    await h.wait(150);
  }
  await h.until(() => window.__voltState().y > 2.2, null, 30_000);
  await h.wait(200);
  await h.shot('15-first-run-rooftop');
  st = await h.state();
  assert.ok(st.run < 32, `the opening's Rooftop Run starts within ~30 s (at ${st.run} s)`);
  await h.context.close();
}

// ---------- 4. juice: near-miss slow-mo, crash hit-stop, results ----------
if (want('juice')) {
  const h = await newPage();
  await seed(h, { ...seeded, gems: 0, items: { ...seeded.items, revive: 0 }, loadout: { ...quiet } }, '?seed=11&debug=1&god=1');
  await startRun(h);
  await h.wait(3500);
  await h.dbg('nearMiss', 1.5);
  await h.wait(120);
  assert.ok((await h.state()).slow, 'near-miss slow-mo');
  await h.shot('20-near-miss-slowmo');
  await h.wait(1600);
  await h.dbg('crash', 1.5);
  await h.wait(150);
  const st = await h.state();
  assert.ok(st.hitStop && st.mode === 'dying', 'crash hit-stop');
  await h.shot('21-crash-hitstop');
  await h.wait(1500);
  await h.shot('22-crash-tumble');
  await h.page.waitForSelector('#over:not([hidden])', { timeout: 15_000 });
  await h.wait(1900);
  await h.shot('23-results');
  const txt = (await h.page.locator('#over').innerText()).toLowerCase();
  for (const t of ['near-misses', 'shook clank', 'route pass', 'distance']) assert.ok(txt.includes(t), `results show ${t}`);
  assert.ok((await h.page.locator('#over-goal').innerText()).length > 10, 'results name one next goal');
  await h.context.close();
}

// ---------- 5. Clank's attacks: telegraph + hit for each ----------
if (want('attacks')) {
  for (const kind of ['sweep', 'smash', 'surge']) {
    const h = await newPage();
    await seed(h, { ...seeded, loadout: { ...quiet } }, '?seed=21&debug=1&god=1');
    await startRun(h);
    await h.until(() => window.__voltState().chase === 'away' && window.__voltState().run > 4, null, 60_000);
    assert.ok(await h.dbg('attack', kind));
    await h.until(() => window.__voltState().attack === 'warn', null, 20_000);
    await h.wait(kind === 'sweep' ? 700 : 450);
    await h.shot(`3${['sweep', 'smash', 'surge'].indexOf(kind)}a-attack-${kind}-warning`);
    await h.until(() => window.__voltState().attack === 'hit', null, 20_000);
    await h.wait(kind === 'smash' ? 380 : kind === 'surge' ? 900 : 120);
    await h.shot(`3${['sweep', 'smash', 'surge'].indexOf(kind)}b-attack-${kind}-hit`);
    if (kind === 'surge') assert.ok((await h.state()).surging, 'surge window running');
    await h.until(() => window.__voltState().shook > 0, null, 30_000);
    console.log(`attack ${kind}: telegraphed, hit, shaken off`);
    await h.context.close();
  }
}

// ---------- 6. set pieces + the rival race ----------
if (want('pieces')) {
  const PIECE_STAGE = { rooftop: 5, laser: 4, slick: 3, rival: 2, rush: 3 };
  for (const [id, stage] of Object.entries(PIECE_STAGE)) {
    const h = await newPage();
    await seed(h, { ...seeded, loadout: { ...quiet } }, `?seed=31&debug=1&god=1&stage=${stage}&piece=${id}`);
    await startRun(h);
    await h.until((p) => window.__voltState().piece === p, id, 60_000);
    await h.wait(450);
    await h.shot(`4${Object.keys(PIECE_STAGE).indexOf(id)}a-piece-${id}-title`);
    if (id === 'rooftop') await h.until(() => window.__voltState().y > 2.2, null, 20_000);
    else await h.wait(2600);
    if (id === 'laser') await h.until(() => window.__voltState().ahead.some((o) => o.k === 'laser' && o.a > 6 && o.a < 16), null, 20_000);
    await h.shot(`4${Object.keys(PIECE_STAGE).indexOf(id)}b-piece-${id}`);
    if (id === 'rival') {
      assert.ok((await h.state()).race != null, 'race chip live');
      // stay on the Spark river until Vex is passed
      await h.until(() => window.__voltState().raceWon, null, 40_000).catch(() => {});
      const st = await h.state();
      console.log('rival race: won', st.raceWon, 'lead', st.race);
      await h.wait(250);
      await h.shot('43c-rival-race-result');
    }
    await h.context.close();
  }
}

// ---------- 7. ghost best line and NEW BEST ----------
if (want('ghost')) {
  const h = await newPage();
  await seed(h, { ...seeded, stats: { ...seeded.stats, bestMeters: 260 }, loadout: { ...quiet } }, '?seed=41&debug=1&god=1');
  await startRun(h);
  await h.until(() => {
    const s = window.__voltState();
    return s.ghost != null && s.ghost < 34 && s.ghost > 14;
  }, null, 60_000);
  await h.shot('50-ghost-best-line');
  await h.until(() => window.__voltState().ghostDone, null, 20_000);
  await h.wait(200);
  await h.shot('51-new-best');
  await h.context.close();
}

// ---------- 8. stages 1-5 in High, stage 1 in Medium and Low, draw calls per tier ----------
const perf = {};
async function frameTime(h) {
  return h.page.evaluate(() => new Promise((res) => {
    const t = [];
    let last = performance.now();
    const tick = (now) => {
      t.push(now - last);
      last = now;
      if (t.length < 90) requestAnimationFrame(tick);
      else {
        t.sort((a, b) => a - b);
        res({ median: Math.round(t[45] * 10) / 10, p90: Math.round(t[81] * 10) / 10 });
      }
    };
    requestAnimationFrame(tick);
  }));
}
if (want('stages')) {
  for (const [n, q] of [[1, 'high'], [2, 'high'], [3, 'high'], [4, 'high'], [5, 'high'], [1, 'medium'], [1, 'low']]) {
    const h = await newPage();
    await seed(h, { ...seeded, settings: { ...seeded.settings, quality: q }, loadout: { ...quiet } }, `?seed=${11 + n}&stage=${n}&god=1&debug=1`);
    await startRun(h);
    await h.wait(3200);
    assert.equal((await h.state()).stage, n, `debug param starts in stage ${n}`);
    if (n === 1) {
      // steady state: once Clank has dropped out of shot (he adds ~40-60 calls while he looms)
      await h.until(() => !window.__voltState().clankShown, null, 30_000);
      const calls = [];
      for (let i = 0; i < 6; i++) {
        calls.push((await h.dbg('info')).calls);
        await h.wait(400);
      }
      perf[q] = { ...(await frameTime(h)), callsMax: Math.max(...calls), callsMedian: calls.sort((a, b) => a - b)[3] };
    }
    const kind = { 1: 'pod', 2: 'roller', 3: 'slider', 4: 'laser', 5: 'gap' }[n];
    await h.until((k) => window.__voltState().ahead.some((o) => o.k === k && o.a > 8 && o.a < 22), kind, 180_000);
    await h.shot(`6${n}-stage${n}-${q}`);
    await h.context.close();
  }
  console.log('frame time per tier (stage 1, SwiftShader software GL; median/p90 ms, draw calls):', JSON.stringify(perf));
  assert.ok(perf.medium.callsMax <= 95, `Medium draw calls ${perf.medium.callsMax} (target about 90 or fewer)`);
}

// ---------- 9. small and large phones: 44px targets, Back routing ----------
if (want('phones')) {
  for (const [w, hh] of [[360, 780], [412, 915]]) {
    const h = await newPage({ width: w, height: hh });
    await seed(h, seeded);
    await h.shot(`70-home-${w}x${hh}`);
    for (const tab of ['missions', 'chars']) {
      await h.tap(`.nav-btn[data-tab="${tab}"]`);
      await h.wait(700);
      const small = await h.page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && b.offsetParent && (r.width < 44 || r.height < 44);
      }).map((b) => b.id || b.className || b.textContent.trim()));
      assert.deepEqual(small, [], `buttons under 44px at ${w}x${hh} (${tab}): ${small.join(', ')}`);
    }
    await h.shot(`71-crew-${w}x${hh}`);
    await h.context.close();
  }
  const h = await newPage();
  await seed(h, { ...seeded, loadout: { ...quiet } }, '?seed=5&debug=1&god=1');
  await startRun(h);
  assert.equal(await h.back(), 'paused', 'Back in a run pauses');
  await h.wait(200);
  await h.shot('72-pause');
  assert.equal(await h.back(), 'home', 'Back on pause ends the shift');
  await h.context.close();
}

await browser.close();
console.log(`screens: ${saved.length} -> ${shots}`);
console.log(`console/page errors: ${errors.length}`);
for (const e of errors) console.log('  ' + e);
assert.equal(errors.length, 0, 'expected zero console errors');
