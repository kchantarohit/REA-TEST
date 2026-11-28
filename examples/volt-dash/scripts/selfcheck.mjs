// Assert-based self-check for the pure game rules:
//  - pattern generator, per stage: every row has a passable lane at the moment the hero
//    reaches it (sliders counted in their final lane, lasers in their state at that moment),
//    rows are spaced for the stage speed cap, pickups never sit inside an obstacle,
//    each stage introduces its obstacle and earlier stages never contain later ones;
//  - moving-obstacle timing: lasers hold one state through the whole pass, sliders finish
//    drifting with time to react, rollers meet the hero exactly at their row, gaps are jumpable;
//  - economy: costs/durations escalate, save validation and v1 -> v3 / v2 -> v3 migration;
//  - v3: daily-word letter tokens never sit inside obstacles, Clank's chase state machine
//    (stumble -> close -> caught, timeout fall-back), combo math, outfits, word, achievements;
//  - v4: graphics tiers + auto-detect, v3 -> v4 save migration, and the shipped asset
//    manifest (crew .glb structure and triangle budgets, ASSETS.md + in-app licence texts).
//  - v5: set pieces ride through the same per-row checks (chained roof rows must share a
//    passable lane instead of a reaction gap), Clank's attacks (warning never under 1.2 s at
//    any speed or frame rate, always a safe lane or action, quiet stretches really are empty,
//    never on top of a set piece), the input buffer, coyote time and jump arc, weekly
//    challenges, Route Pass rewards paying exactly once, the rival race and v4 -> v5 migration.
import assert from 'node:assert/strict';
import * as T from '../src/track.js';
import * as C from '../src/catalog.js';
import * as M from '../src/meta.js';
import { readFileSync, existsSync } from 'node:fs';
import { SAVE_KEY, V2_KEY, V3_KEY, V4_KEY, defaults, migrateV1, openSave, sanitize } from '../src/save.js';
import * as FEELM from '../src/feel.js';
import * as A from '../src/attacks.js';
import * as SP from '../src/setpieces.js';
import { RACE, raceStep } from '../src/rival.js';
import { QUALITY_IDS, TIERS, detectQuality, normQuality, pixelRatio } from '../src/quality.js';
import { CHASE, createChase } from '../src/chase.js';

const SEEDS = 300;
const R = 0.35; // pickup radius used for overlap checks
const STAGES = 8;
const LATE = ['roller', 'slider', 'laser', 'gap'];
const INTRO = { roller: 2, slider: 3, laser: 4, gap: 5 };
const seen = Array.from({ length: STAGES + 1 }, () => new Set());
let rows = 0;
let walls = 0;
let maxBlocked = 0;
let laserChecks = 0;
let letters = 0;
let lastLetter = -Infinity;
let minLetterGap = Infinity;
let pieceRows = 0;
let chainedRows = 0;
const piecesSeen = new Set();

for (let seed = 1; seed <= SEEDS; seed++) {
  const gen = T.createGenerator(seed);
  let s = T.START_S;
  let prevEnd = -Infinity;
  let prevChain = null; // passable lanes of a chained (roof) row, to check against the next row
  let shortGap = null; // a set-piece row followed by a short gap (only fine before an empty row)
  let i = 0;
  while (s < T.STAGE_LEN * STAGES) {
    const row = gen.next(s);
    rows++;
    const where = `seed ${seed} row ${i} (stage ${row.stage}, s=${row.s.toFixed(1)})`;
    assert.equal(row.stage, T.stageAt(row.s), `${where}: stage mismatch`);
    for (const o of row.obstacles) {
      seen[row.stage].add(o.kind);
      if (o.kind in INTRO) assert.ok(row.stage >= INTRO[o.kind], `${where}: ${o.kind} before stage ${INTRO[o.kind]}`);
    }

    // Passability at the meet moment.
    const passable = T.passableLanes(row.obstacles);
    assert.ok(passable.length >= 1, `${where}: no passable lane`);
    assert.ok(passable.includes(row.safeLane), `${where}: safe lane ${row.safeLane} is blocked`);
    maxBlocked = Math.max(maxBlocked, 3 - passable.length);
    if (row.obstacles.length === 3 && row.obstacles.every((o) => o.kind === row.obstacles[0].kind)) walls++;

    // Spacing and geometry.
    assert.ok(row.s >= prevEnd, `${where}: overlaps previous row`);
    const gapTime = (row.nextS - row.end) / T.stageCap(row.stage);
    if (shortGap) {
      // a short gap is only allowed in front of a row with nothing to react to (Spark Rush)
      assert.equal(row.obstacles.length, 0, `${shortGap}: short gap before a row with obstacles`);
      shortGap = null;
    }
    if (prevChain) {
      // a roof chain leaves no reaction gap, so the lane you are already in must stay open
      assert.ok(passable.some((l) => prevChain.includes(l)), `${where}: chained row shares no passable lane with the row before`);
      prevChain = null;
    }
    if (row.piece) {
      pieceRows++;
      piecesSeen.add(row.piece.id);
    }
    if (row.piece?.chained) {
      chainedRows++;
      prevChain = passable;
      // falling off a roof is never fatal: every roof in a chain is a ramped pod
      for (const o of row.obstacles) if (o.kind === 'pod' && row.slots[o.lane] === 'R') assert.ok(o.ramp, `${where}: chained roof without a ramp`);
    } else if (row.piece && gapTime < T.MIN_GAP_TIME) shortGap = where;
    else assert.ok(gapTime >= T.MIN_GAP_TIME, `${where}: gap ${gapTime.toFixed(3)}s < ${T.MIN_GAP_TIME}s`);
    const meetLanes = new Map();
    for (const o of row.obstacles) {
      assert.ok(o.s >= row.s && o.s + o.len <= row.end + 1e-9, `${where}: obstacle outside row`);
      const ml = T.meetLane(o);
      assert.ok(!meetLanes.has(ml), `${where}: two obstacles in lane ${ml} at meet`);
      meetLanes.set(ml, o);

      if (o.kind === 'slider') {
        assert.ok(Math.abs(o.to - o.lane) === 1, `${where}: slider must move exactly one lane`);
        assert.notEqual(o.to, row.safeLane, `${where}: slider drifts into the safe lane`);
        assert.ok(!row.obstacles.some((p) => p !== o && p.lane === o.to), `${where}: slider target lane occupied`);
        // Still in its start lane while the warning shows, fully across before the hero gets close.
        assert.equal(T.sliderX(o, o.s - T.DRIFT_START - 1), T.laneX(o.lane));
        assert.equal(T.sliderX(o, o.s - T.DRIFT_END), T.laneX(o.to));
        for (let d = o.s - T.DRIFT_END; d <= o.s + o.len; d += 0.5) assert.equal(T.sliderX(o, d), T.laneX(o.to), `${where}: slider moving near hero`);
      }
      if (o.kind === 'laser') {
        // One state for the whole time the hero's body overlaps the beam (plus margin).
        const on = T.laserOn(o, o.s);
        for (let d = o.s - T.HALF_D - 0.6; d <= o.s + o.len + T.HALF_D + 0.6; d += 0.05) {
          assert.equal(T.laserOn(o, d), on, `${where}: laser toggles mid-pass`);
          laserChecks++;
        }
        // And it visibly toggles on the approach.
        const states = new Set();
        for (let d = o.s - 80; d < o.s - 5; d += 2) states.add(T.laserOn(o, d));
        assert.equal(states.size, 2, `${where}: laser never toggles on approach`);
      }
      if (o.kind === 'roller') {
        assert.ok(Math.abs(T.rollerS(o, o.s) - o.s) < 1e-9, `${where}: roller does not meet at its row`);
        assert.ok(T.rollerS(o, o.s - 50) > o.s, `${where}: roller should start ahead of its row`);
      }
    }

    // Pickups never inside anything at meet time (sliders: both lanes; lasers/rollers: whole lane interval).
    if (row.letter) {
      letters++;
      minLetterGap = Math.min(minLetterGap, row.letter.s - lastLetter);
      lastLetter = row.letter.s;
      // A letter owns its lane in its row: no obstacle, no Spark line, no gem or power-up there.
      assert.ok(!row.obstacles.some((o) => o.lane === row.letter.lane || T.meetLane(o) === row.letter.lane), `${where}: letter shares a lane with an obstacle`);
      assert.ok(!row.cells.some((c) => c.lane === row.letter.lane), `${where}: letter on a Spark line`);
      assert.ok(row.gem?.lane !== row.letter.lane && row.power?.lane !== row.letter.lane, `${where}: letter on another pickup`);
    }
    const pickups = [...row.cells, ...(row.power ? [row.power] : []), ...(row.gem ? [row.gem] : []), ...(row.letter ? [row.letter] : [])];
    for (const c of pickups) {
      for (const o of row.obstacles) {
        const lanes = o.kind === 'slider' ? [o.lane, o.to] : [o.lane];
        if (!lanes.includes(c.lane) || c.s + R < o.s || c.s - R > o.s + o.len) continue;
        if (o.kind === 'barrier') assert.ok(c.y - R > T.BARRIER_H, `${where}: pickup inside barrier`);
        else if (o.kind === 'gate') assert.ok(c.y + R < T.GATE_BOTTOM, `${where}: pickup inside gate`);
        else if (o.kind === 'pod') {
          const top = Math.max(T.podSurface(o, c.s - R), T.podSurface(o, c.s), T.podSurface(o, c.s + R));
          assert.ok(c.y - R > top, `${where}: pickup inside pod`);
        } else if (o.kind === 'gap') assert.ok(c.y - R > 0.3, `${where}: pickup in a gap`);
        else assert.fail(`${where}: pickup inside ${o.kind}`);
      }
    }
    prevEnd = row.end;
    if (i === 0) lastLetter = -Infinity;
    s = row.nextS;
    i++;
  }
}

for (const k of LATE) {
  assert.ok(seen[INTRO[k]].has(k), `${k} never appears in its intro stage ${INTRO[k]}`);
  for (let st = INTRO[k]; st <= STAGES; st++) assert.ok(seen[st].has(k), `${k} missing from stage ${st}`);
}

// Gaps: a jump started anywhere in a reasonable window clears GAP_LEN plus the hero's depth, at the slowest speed.
// v5: measured on the real arc (fast rise, short apex hang, faster fall) at the default Feel.
const arc = FEELM.jumpArc(FEELM.launchSpeed(T.JUMP_H, T.GRAVITY), T.GRAVITY);
const air = arc.air;
const window = T.SPEED_MIN * air - (T.GAP_LEN + 2 * T.HALF_D);
assert.ok(window >= 2.5, `gap jump window only ${window.toFixed(2)} m at ${T.SPEED_MIN} u/s`);
// Sliders: drift finishes with time for a lane change plus reaction even at top speed.
assert.ok(T.DRIFT_END / T.SPEED_MAX >= T.LANE_TIME + 0.3, 'slider drift ends too late at SPEED_MAX');
assert.ok(T.TELEGRAPH - T.DRIFT_START >= 30, 'slider telegraph too short');
// Rollers: never move far enough per physics substep (1/120 s) to tunnel through the hero.
assert.ok(((1 + T.ROLLER_RATIO) * T.SPEED_MAX) / 120 < T.ROLLER_LEN + 2 * T.HALF_D, 'roller can tunnel');

// Pod surface: ramp rises linearly to the top, top is flat, nothing past the end.
const ramp = { kind: 'pod', lane: 0, s: 0, len: T.RAMP_LEN + T.POD_LEN, ramp: true };
assert.equal(T.podSurface(ramp, 0), 0);
assert.equal(T.podSurface(ramp, T.RAMP_LEN / 2), T.POD_H / 2);
assert.equal(T.podSurface(ramp, T.RAMP_LEN), T.POD_H);
assert.equal(T.podSurface(ramp, T.RAMP_LEN + T.POD_LEN + 0.01), -Infinity);
assert.equal(T.podSurface({ kind: 'pod', lane: 0, s: 10, len: T.POD_LEN, ramp: false }, 9.99), -Infinity);

// Speed: caps rise per stage, never exceed SPEED_MAX, two lane changes fit the min gap.
for (let st = 2; st <= 20; st++) assert.ok(T.stageCap(st) >= T.stageCap(st - 1) && T.stageCap(st) <= T.SPEED_MAX);
assert.equal(T.accelerate(T.SPEED_MIN, 1, 1), T.SPEED_MIN + T.ACCEL);
assert.equal(T.accelerate(T.stageCap(1), 1, 1), T.stageCap(1));
assert.ok(T.MIN_GAP_TIME >= 2 * T.LANE_TIME + 0.3, 'gap too short for two lane changes');
let t = 0;
for (let v = T.SPEED_MIN, d = 0; d < T.STAGE_LEN; t += 0.1) {
  v = T.accelerate(v, 0.1, 1);
  d += v * 0.1;
}
assert.ok(t > 35 && t < 70, `stage 2 reached after ${t.toFixed(0)} s of clean running (want ~1 min)`);
// v5: the first 10 s already feel quick (v4 started at 14 m/s)
let v10 = T.SPEED_MIN;
for (let k = 0; k < 100; k++) v10 = T.accelerate(v10, 0.1, 1);
assert.ok(T.SPEED_MIN >= 18 && v10 >= 21, `speed after 10 s only ${v10.toFixed(1)} m/s`);

// Economy tables escalate.
for (const k in C.UPGRADES) {
  const dur = C.UPGRADES[k].dur;
  assert.equal(dur.length, C.MAX_UPGRADE);
  for (let i = 1; i < dur.length; i++) assert.ok(dur[i] > dur[i - 1], `${k} duration must grow`);
}
for (let l = 2; l < C.MAX_UPGRADE; l++) assert.ok(C.upgradeCost(l) > C.upgradeCost(l - 1));
assert.equal(C.upgradeCost(C.MAX_UPGRADE), null);
assert.equal(C.charUpgradeCost(C.MAX_CHAR_LEVEL), null);
assert.equal(new Set(C.CHARACTERS.map((c) => c.id)).size, C.CHARACTERS.length);
assert.ok(C.CHARACTERS.length >= 6);
assert.deepEqual(C.addXp(1, 0, C.xpForLevel(1) + 5), { level: 2, xp: 5, ups: 1 });
assert.equal(C.scoreMultiplier(99, 1, false), C.MAX_TIER);
for (let tier = 1; tier <= 30; tier++) {
  const set = C.missionSet(tier);
  assert.equal(new Set(set.map((m) => m.type)).size, 3);
  assert.deepEqual(set, C.missionSet(tier), 'mission sets must be deterministic');
  for (const m of set) assert.ok(m.target > 0 && Number.isFinite(m.target));
}
for (let i = 0; i < 1000; i++) assert.ok(C.rollMystery(i / 1000));
assert.deepEqual(C.dailyStatus({ last: '', streak: 0 }, '2026-01-01'), { claimable: true, slot: 0 });
assert.deepEqual(C.dailyStatus({ last: '2026-01-01', streak: 1 }, '2026-01-01'), { claimable: false, slot: 0 });
assert.deepEqual(C.dailyStatus({ last: '2026-01-31', streak: 3 }, '2026-02-01'), { claimable: true, slot: 3 });
assert.deepEqual(C.dailyStatus({ last: '2026-01-01', streak: 7 }, '2026-01-02'), { claimable: true, slot: 0 });
assert.deepEqual(C.dailyStatus({ last: '2026-01-01', streak: 5 }, '2026-01-04'), { claimable: true, slot: 0 });

// Save: garbage sanitizes to defaults; v1 keys migrate once; corrupt JSON doesn't throw.
const junk = sanitize({ best: -5, cells: 'x', gems: 1e99, upgrades: { magnet: 99 }, chars: { bit: 3, nope: 2 }, selected: 'nope', daily: { last: 'bad' } });
assert.equal(junk.best, 0);
assert.equal(junk.cells, 0);
assert.equal(junk.upgrades.magnet, C.MAX_UPGRADE);
assert.deepEqual(junk.chars, { mina: 3, rio: 1 }, 'v2 robot ids map to couriers, unknown ids drop');
assert.equal(junk.selected, 'rio');
assert.equal(junk.daily.last, '');
const mem = (init) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
};
const v1 = mem({ 'voltdash.best': '1234', 'voltdash.cells': '567', 'voltdash.muted': 'true' });
const opened = openSave(v1);
assert.ok(opened.migrated);
assert.equal(opened.data.best, 1234);
assert.equal(opened.data.cells, 567);
assert.equal(opened.data.settings.sound, false);
assert.equal(opened.migrated, 'v1');
assert.ok(v1.m.has(SAVE_KEY), 'migration must persist the v3 save');
assert.equal(openSave(v1).migrated, '', 'migration runs only once');
assert.equal(migrateV1(() => null), null);
assert.equal(openSave(mem({ [SAVE_KEY]: '{not json' })).data.best, 0);
assert.equal(openSave(null).data.level, 1);

// Meta actions: purchases charge exactly once, refuse when broke, missions tier up after 3 claims.
{
  const S = defaults();
  assert.deepEqual(M.buyUpgrade(S, 'magnet'), { ok: false, reason: 'funds' });
  S.cells = 10000;
  assert.ok(M.buyUpgrade(S, 'magnet').ok);
  assert.equal(S.cells, 10000 - C.upgradeCost(1));
  assert.equal(S.upgrades.magnet, 2);
  assert.equal(M.unlockChar(S, 'noor').reason, 'level');
  assert.ok(M.unlockChar(S, 'mina').ok && S.selected === 'mina');
  assert.ok(M.upgradeChar(S, 'mina').ok && S.chars.mina === 2);
  assert.ok(M.powerDuration(S, 'magnet') > C.UPGRADES.magnet.dur[1], 'Mina perk stretches magnet');
  assert.equal(M.powerDuration(S, 'shield'), C.UPGRADES.shield.dur[0], 'perk only stretches its own power');
  S.gems = 3;
  assert.ok(M.buyItem(S, 'revive').ok && S.gems === 0 && S.items.revive === 1);
  S.items.mystery = 1;
  assert.ok(M.openMystery(S, 0.5).ok && S.items.mystery === 0);
  const tier = S.missions.tier;
  S.missions.progress = [1e9, 1e9, 1e9];
  for (let i = 0; i < 3; i++) assert.ok(M.claimMission(S, i).ok);
  assert.equal(S.missions.tier, tier + 1, 'three claims bump the tier');
  assert.equal(M.claimMission(S, 0).ok, false);
  const run = M.applyRun(S, { score: 5000, meters: 900, cells: 120, gems: 1, stats: { jumps: 5 } });
  assert.ok(run.isBest && S.best === 5000 && run.xp === C.runXp(900, 120));
  assert.ok(M.claimDaily(S, '2026-03-01').ok && !M.claimDaily(S, '2026-03-01').ok);
}

// ---------- v3: letters ----------
assert.ok(letters > SEEDS * 4, `too few letter slots (${letters})`);
assert.ok(minLetterGap >= T.LETTER_EVERY - 15, `letter slots only ${minLetterGap.toFixed(0)} m apart`);

// ---------- v3: save migration v2 -> v3 (robot ids map to couriers, everything carries) ----------
{
  const v2save = {
    v: 2, best: 8250, cells: 24000, gems: 80, level: 7, xp: 420, tutorialDone: true, runs: 12,
    settings: { sound: false, music: true, vibe: false, quality: 'low' },
    items: { headstart: 2, revive: 1, booster: 1, mystery: 1 },
    upgrades: { magnet: 1, spring: 3, shield: 2, x2: 1, hyper: 2 },
    chars: { volt: 2, moss: 1, orbit: 5 }, selected: 'orbit',
    loadout: { headstart: false, revive: true, booster: false },
    missions: { tier: 3, progress: [999, 40, 2], claimed: [true, false, false] },
    daily: { last: '2026-11-20', streak: 4 },
  };
  const store = mem({ [V2_KEY]: JSON.stringify(v2save), 'voltdash.best': '5' });
  const o = openSave(store);
  assert.equal(o.migrated, 'v2', 'v2 save wins over stale v1 keys');
  const d = o.data;
  assert.equal(d.v, 5);
  for (const k of ['best', 'cells', 'gems', 'level', 'xp', 'tutorialDone']) assert.equal(d[k], v2save[k], `v2 ${k} carries over`);
  assert.deepEqual(d.upgrades, v2save.upgrades);
  assert.deepEqual(d.items, { ...v2save.items, scooter: 0 });
  assert.deepEqual(d.chars, { rio: 2, tomas: 1, oskar: 5 }, 'owned/upgraded characters map to couriers');
  assert.equal(d.selected, 'oskar');
  assert.deepEqual(d.missions, v2save.missions);
  assert.deepEqual(d.daily, v2save.daily);
  assert.deepEqual(d.settings, v2save.settings);
  assert.equal(d.loadout.headstart, false);
  assert.equal(d.stats.runs, 12, 'run counter seeds lifetime stats');
  assert.deepEqual(d.outfits.rio, { own: [0], sel: 0 });
  assert.ok(store.m.has(SAVE_KEY) && store.m.has(V2_KEY), 'v3 written, v2 kept for older APKs');
  assert.equal(openSave(store).migrated, '', 'v2 migration runs once');
  assert.deepEqual(openSave(store).data, d, 'migrated save round-trips');
  // v1 straight to v3
  const v1only = openSave(mem({ 'voltdash.best': '900', 'voltdash.cells': '50' }));
  assert.equal(v1only.migrated, 'v1');
  assert.equal(v1only.data.v, 5);
  assert.equal(v1only.data.best, 900);
  assert.equal(v1only.data.cells, 50);
  assert.deepEqual(v1only.data.chars, { rio: 1 });
  // corrupt v3 does not fall back to deleting progress silently: it starts fresh but keeps v2 untouched
  const bad = mem({ [SAVE_KEY]: '{oops', [V2_KEY]: JSON.stringify(v2save) });
  assert.equal(openSave(bad).data.best, 0);
  assert.ok(bad.m.get(V2_KEY).includes('8250'));
  // hostile values validate
  const h = sanitize({ outfits: { rio: { own: [2, 2, 9, -1, 'x'], sel: 9 } }, word: { day: 'nope', got: [1, true] }, ach: ['first', 'fake', 'first'], stats: { jumps: -4, meters: 'x' } });
  assert.deepEqual(h.outfits.rio, { own: [0, 2], sel: 0 });
  assert.deepEqual(h.word, { day: '', got: [false, true, false, false, false], claimed: false });
  assert.deepEqual(h.ach, ['first']);
  assert.equal(h.stats.jumps, 0);
}

// ---------- v3: Clank's chase state machine ----------
{
  const run = (c, secs) => {
    let ev = null;
    for (let t = 0; t < secs; t += 1 / 60) ev = c.update(1 / 60) || ev;
    return ev;
  };
  const c = createChase();
  assert.equal(c.mode, 'away');
  c.start();
  assert.equal(c.mode, 'intro');
  assert.ok(c.gap <= CHASE.NEAR, 'visible right behind at the start');
  run(c, CHASE.INTRO_TIME + 0.05);
  assert.equal(c.mode, 'away', 'drops back after the intro');
  run(c, 8);
  assert.equal(c.gap, CHASE.FAR, 'fully off-screen once away');
  assert.equal(c.danger(), 0);
  // stumble -> close (warning), closes the gap fast
  assert.equal(c.stumble(), 'close');
  run(c, 1.2);
  assert.equal(c.gap, CHASE.NEAR, 'closes in within ~1 s');
  assert.ok(c.danger() > 0.99);
  // timeout: ~6 s without stumbles -> falls back, reported once as an escape
  assert.equal(run(c, CHASE.CLOSE_TIME - 1.2 - 0.1), null, 'no escape before the timeout');
  assert.equal(c.mode, 'close');
  assert.equal(run(c, 0.2), 'escaped');
  assert.equal(c.mode, 'away');
  assert.equal(run(c, 1), null, 'escape fires once');
  // stumble -> close -> second stumble while close = caught
  assert.equal(c.stumble(), 'close');
  run(c, 3);
  assert.equal(c.stumble(), 'caught', 'second stumble while close catches you');
  run(c, 1);
  assert.equal(c.gap, CHASE.LUNGE, 'lunges onto the runner');
  // revive / shield save releases; a stumble during the intro counts as the first one
  c.release();
  assert.equal(c.mode, 'away');
  c.start();
  assert.equal(c.stumble(), 'close');
  assert.equal(c.stumble(), 'caught');
  c.hide();
  assert.equal(c.gap, CHASE.FAR);
  c.lunge();
  assert.equal(c.mode, 'caught');
}

// ---------- v3: combo math ----------
{
  assert.equal(C.comboMult(0), 1);
  assert.equal(C.comboMult(2), 1);
  assert.equal(C.comboMult(3), 1.25);
  assert.equal(C.comboMult(9), 1.75);
  assert.equal(C.comboMult(24), 3);
  assert.equal(C.comboMult(999), 3, 'combo multiplier caps at x3');
  for (let n = 1; n < 60; n++) assert.ok(C.comboMult(n) >= C.comboMult(n - 1), 'multiplier never drops as the chain grows');
  assert.equal(C.comboWord(3), 'NICE');
  assert.equal(C.comboWord(6), 'GREAT');
  assert.equal(C.comboWord(10), 'INSANE');
  assert.equal(C.comboWord(15), 'INSANE');
  assert.equal(C.comboWord(4), null);
  let k = { n: 0, last: -99 };
  k = C.comboAdd(k, 1);
  assert.equal(k.n, 1);
  k = C.comboAdd(k, 1 + C.COMBO_WINDOW); // exactly on the window edge still chains
  assert.equal(k.n, 2);
  assert.equal(C.comboLive(k, k.last + C.COMBO_WINDOW + 0.01), 0, 'chain expires after the window');
  k = C.comboAdd(k, k.last + C.COMBO_WINDOW + 0.5);
  assert.equal(k.n, 1, 'a late trick starts a new chain');
}

// ---------- v3: outfits, daily word, achievements ----------
{
  const S = defaults();
  assert.equal(M.wearOutfit(S, 'rio', 1).reason, 'funds');
  S.gems = C.OUTFIT_PRICE[1];
  assert.ok(M.wearOutfit(S, 'rio', 1).bought && S.gems === 0 && S.outfits.rio.sel === 1);
  assert.ok(M.wearOutfit(S, 'rio', 0).ok && !M.wearOutfit(S, 'rio', 1).bought, 'owned outfits are free to re-wear');
  assert.equal(M.wearOutfit(S, 'esme', 1).reason, 'locked', 'locked couriers cannot buy outfits');
  for (const ch of C.CHARACTERS) assert.equal(ch.outfits.length, C.OUTFIT_PRICE.length);
  assert.deepEqual(new Set(Object.values(C.CHAR_MAP)), new Set(C.CHARACTERS.slice(0, 6).map((c) => c.id)), 'every v2 id maps to a distinct courier');

  for (const w of C.WORDS) assert.match(w, /^[A-Z]{5}$/);
  assert.equal(C.wordOfDay('2026-11-28'), C.wordOfDay('2026-11-28'));
  assert.ok(new Set(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05'].map(C.wordOfDay)).size >= 3, 'the word changes from day to day');
  const day = '2026-11-28';
  assert.equal(M.claimWord(S, day).ok, false);
  for (let i = 0; i < 5; i++) assert.equal(M.collectLetter(S, day), i, 'letters fill in order');
  assert.equal(M.collectLetter(S, day), -1);
  const gems = S.gems;
  assert.ok(M.claimWord(S, day).ok && S.gems >= gems + C.WORD_GEMS && S.stats.words === 1);
  assert.equal(M.claimWord(S, day).ok, false, 'one reward per day');
  assert.equal(M.wordStatus(S, '2026-11-29').got.filter(Boolean).length, 0, 'a new day starts a new word');

  const run = M.applyRun(S, { score: 10, meters: 2100, cells: 30, gems: 0, stats: { jumps: 3, rolls: 2, bestCombo: 11, caught: 1, scooter: 1, stage: 5 } });
  const ids = run.unlocked.map((a) => a.id);
  for (const id of ['first', 'crosstown', 'onfire', 'swept', 'skyway']) assert.ok(ids.includes(id), `${id} unlocks`);
  assert.ok(!ids.includes('untouch'));
  assert.equal(M.checkAchievements(S).length, 0, 'achievements pay out once');
  assert.ok(C.ACHIEVEMENTS.length >= 10 && C.ACHIEVEMENTS.length <= 15);
  assert.equal(new Set(C.ACHIEVEMENTS.map((a) => a.id)).size, C.ACHIEVEMENTS.length);
}

// ---------- v4: v3 -> v4 save migration (the old default "high" is re-detected) ----------
{
  const v3save = {
    v: 3, best: 9100, cells: 31000, gems: 64, level: 9, xp: 120, tutorialDone: true, runs: 40,
    settings: { sound: true, music: false, vibe: true, quality: 'high' },
    items: { headstart: 1, revive: 2, booster: 0, scooter: 3, mystery: 1 },
    upgrades: { magnet: 4, spring: 2, shield: 3, x2: 1, hyper: 5 },
    chars: { rio: 3, mina: 2, esme: 1 }, selected: 'esme',
    outfits: { rio: { own: [0, 2], sel: 2 }, esme: { own: [0, 1], sel: 1 } },
    missions: { tier: 5, progress: [10, 20, 30], claimed: [true, false, true] },
    word: { day: '2026-11-27', got: [true, true, true, false, false], claimed: false },
    stats: { runs: 40, meters: 52000, bestCombo: 14 }, ach: ['first', 'onfire'],
  };
  const store = mem({ [V3_KEY]: JSON.stringify(v3save), [V2_KEY]: '{"best": 5}' });
  const o = openSave(store);
  assert.equal(o.migrated, 'v3', 'v3 save wins over an older v2 save');
  const d = o.data;
  assert.equal(d.v, 5);
  for (const k of ['best', 'cells', 'gems', 'level', 'xp', 'tutorialDone', 'runs', 'selected']) assert.equal(d[k], v3save[k], `v3 ${k} carries over`);
  assert.deepEqual(d.chars, v3save.chars);
  assert.deepEqual(d.upgrades, v3save.upgrades);
  assert.deepEqual(d.items, v3save.items);
  assert.deepEqual(d.outfits.rio, v3save.outfits.rio);
  assert.deepEqual(d.outfits.esme, v3save.outfits.esme);
  assert.deepEqual(d.missions, v3save.missions);
  assert.deepEqual(d.word, v3save.word);
  assert.deepEqual(d.ach, v3save.ach);
  assert.equal(d.stats.bestCombo, 14);
  assert.equal(d.settings.music, false, 'v3 settings carry over');
  assert.equal(d.settings.quality, '', 'v3 "high" was the default: v4 re-detects it');
  assert.ok(store.m.has(SAVE_KEY) && store.m.has(V3_KEY), 'v4 written, v3 kept for older APKs');
  assert.equal(openSave(store).migrated, '', 'v3 migration runs once');
  assert.deepEqual(openSave(store).data, d, 'migrated v4 save round-trips');
  const low = openSave(mem({ [V3_KEY]: JSON.stringify({ ...v3save, settings: { quality: 'low' } }) }));
  assert.equal(low.data.settings.quality, 'low', 'an explicit v3 "low" is kept');
  const v2low = openSave(mem({ [V2_KEY]: JSON.stringify({ best: 3, settings: { quality: 'high' } }) }));
  assert.equal(v2low.migrated, 'v2');
  assert.equal(v2low.data.settings.quality, '', 'v2 "high" is re-detected too');
  assert.equal(openSave(mem({ [V3_KEY]: '{bad' })).data.best, 0, 'corrupt v3 starts fresh');
  const r = openSave(mem({ [SAVE_KEY]: JSON.stringify({ ...v3save, v: 4, settings: { quality: 'medium' } }) }));
  r.reset();
  assert.equal(r.data.settings.quality, 'medium', 'progress reset keeps the graphics tier');
}

// ---------- v4: graphics tiers ----------
{
  assert.deepEqual([...QUALITY_IDS], ['low', 'medium', 'high']);
  for (const q of QUALITY_IDS) assert.equal(normQuality(q), q);
  for (const q of ['ultra', '', null, 3, 'HIGH']) assert.equal(normQuality(q), '', `${q} normalises to auto`);
  assert.equal(sanitize({ settings: { quality: 'medium' } }).settings.quality, 'medium');
  assert.equal(sanitize({ settings: { quality: 'ultra' } }).settings.quality, '');
  assert.equal(defaults().settings.quality, '', 'fresh installs auto-detect');
  assert.ok(!TIERS.low.post && !TIERS.low.ink && TIERS.low.fx < 0.5, 'Low: no post, no outlines, few particles');
  assert.ok(!TIERS.medium.post && TIERS.medium.ink, 'Medium: outlines, no post');
  assert.ok(TIERS.high.post && TIERS.high.ink && TIERS.high.fx === 1, 'High: everything');
  assert.equal(pixelRatio('low', 3), 1);
  assert.equal(pixelRatio('medium', 3), 1.5);
  assert.equal(pixelRatio('high', 3), 2);
  assert.equal(pixelRatio('high', 1), 1);
  assert.equal(pixelRatio('', 2.75), 1.5, 'unknown tier caps like Medium');
  const det = (o) => detectQuality(o);
  assert.equal(det({ gpu: 'Mali-400 MP', cores: 4, memory: 1 }), 'low');
  assert.equal(det({ gpu: 'Adreno (TM) 306', cores: 4 }), 'low');
  assert.equal(det({ gpu: 'Google SwiftShader', cores: 8, memory: 8 }), 'low');
  assert.equal(det({ gpu: 'Adreno (TM) 618', cores: 8, memory: 4 }), 'medium', 'mid-range Adreno 6xx');
  assert.equal(det({ gpu: 'Mali-G52 MC2', cores: 8, memory: 4 }), 'medium');
  assert.equal(det({ gpu: 'Adreno (TM) 740', cores: 8, memory: 8 }), 'high');
  assert.equal(det({ gpu: 'Mali-G710', cores: 8, memory: 8 }), 'high');
  assert.equal(det({ gpu: 'Adreno (TM) 740', cores: 8, memory: 2 }), 'low', 'tiny memory wins');
  assert.equal(det({}), 'medium', 'unknown devices get Medium');
  assert.equal(det({ gpu: 'Adreno (TM) 740', cores: 8, memory: 8, maxTexture: 2048 }), 'low');
}

// ---------- v4: shipped assets (crew .glb, credits, ASSETS.md) ----------
let crewTris = [];
{
  const root = new URL('..', import.meta.url);
  const glb = readFileSync(new URL('src/models/crew.glb', root));
  assert.equal(glb.toString('ascii', 0, 4), 'glTF', 'crew.glb is a binary glTF');
  assert.equal(glb.readUInt32LE(4), 2, 'glTF 2.0');
  const jsonLen = glb.readUInt32LE(12);
  assert.equal(glb.toString('ascii', 16, 20), 'JSON');
  const gl = JSON.parse(glb.toString('utf8', 20, 20 + jsonLen));
  const ids = [...C.CHARACTERS.map((c) => c.id), C.RIVAL.id];
  assert.equal(gl.skins.length, ids.length, 'one skin per courier (plus Vex, the rival)');
  for (const id of ids) {
    assert.ok(gl.nodes.some((n) => n.name === id), `${id} rig root`);
    for (const b of ['hips', 'head', 'eyeL', 'eyeR', 'mouth', 'swing', 'bag', 'scarf', 'thighL', 'footR', 'handL']) {
      assert.ok(gl.nodes.some((n) => n.name === `${id}_${b}`), `${id} has bone ${b}`);
    }
    const mesh = gl.meshes.find((m) => m.name === `${id}_body`);
    assert.ok(mesh, `${id} mesh`);
    const prim = mesh.primitives[0];
    for (const a of ['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0']) assert.ok(a in prim.attributes, `${id} has ${a}`);
    const tris = gl.accessors[prim.indices].count / 3;
    crewTris.push(tris);
    assert.ok(tris >= 2000 && tris <= 5500, `${id}: ${tris} triangles (budget 2k-5.5k)`);
  }
  assert.ok(!gl.images && !gl.textures, 'no textures: colour comes from the palette');
  assert.ok(glb.length < 2.5e6, `crew.glb ${(glb.length / 1e6).toFixed(2)} MB`);
  const assets = readFileSync(new URL('ASSETS.md', root), 'utf8');
  for (const s of ['Bricolage Grotesque', 'SIL Open Font License', 'three.js', 'MIT', 'art/build_models.py']) assert.ok(assets.includes(s), `ASSETS.md lists ${s}`);
  const credits = readFileSync(new URL('src/credits.js', root), 'utf8');
  for (const f of ['./fonts/OFL-bricolage-grotesque.txt', './licenses/three-LICENSE.txt']) {
    assert.ok(credits.includes(f), `credits ship ${f}`);
    assert.ok(existsSync(new URL(`src/${f.slice(2)}`, root)), `${f} exists`);
  }
  assert.match(readFileSync(new URL('src/licenses/three-LICENSE.txt', root), 'utf8'), /MIT License/);
  assert.match(readFileSync(new URL('src/fonts/OFL-bricolage-grotesque.txt', root), 'utf8'), /SIL OPEN FONT LICENSE/i);
}

// ---------- v5: feel (jump arc, coyote, input buffer, own storage key) ----------
let minWarn = Infinity;
let attackChecks = 0;
{
  const def = FEELM.feelDefaults();
  assert.deepEqual(FEELM.sanitizeFeel({ speed: 9, gravity: -1, jump: 'x', lane: 0.1, swipe: 5, cam: 3 }), { ...def, speed: FEELM.FEEL.speed.max, gravity: FEELM.FEEL.gravity.min, lane: 0.1, swipe: FEELM.FEEL.swipe.min, cam: 3 });
  for (const [k, f] of Object.entries(FEELM.FEEL)) assert.ok(f.min <= f.def && f.def <= f.max, `feel ${k} default inside its range`);
  const store = mem({ [SAVE_KEY]: JSON.stringify({ v: 5, best: 77 }) });
  const fe = FEELM.openFeel(store);
  fe.set('jump', 1.9);
  assert.equal(JSON.parse(store.m.get(FEELM.FEEL_KEY)).jump, 1.9, 'feel saves under its own key');
  assert.equal(JSON.parse(store.m.get(SAVE_KEY)).best, 77, 'feel never touches progress');
  fe.reset();
  assert.deepEqual(FEELM.openFeel(store).data, def, 'reset to defaults persists');
  assert.deepEqual(FEELM.openFeel(mem({ [FEELM.FEEL_KEY]: '{bad' })).data, def, 'corrupt feel falls back to defaults');
  // jump arc: hits its height, fast rise, short hang, faster fall; clears a barrier with margin
  const v0 = FEELM.launchSpeed(T.JUMP_H, T.GRAVITY);
  assert.ok(Math.abs(FEELM.jumpArc(v0, T.GRAVITY).apex - T.JUMP_H) < 0.01, 'launch speed reaches the jump height');
  const rise = v0 / T.GRAVITY;
  assert.ok(arc.air - rise < rise + 0.12, 'fall (with the apex hang) is quicker than a mirrored rise plus the hang');
  assert.ok(FEELM.gravityAt(-10, 60) > FEELM.gravityAt(10, 60) && FEELM.gravityAt(0, 60) < FEELM.gravityAt(10, 60), 'hang at the apex, heavier fall');
  assert.ok(arc.apex >= T.BARRIER_H + 0.5, 'jump clears a barrier with room');
  // time above barrier height covers the barrier's depth (plus the hero's) at top speed
  let above = 0;
  for (let y = 0, vy = v0, h = 1 / 480; y >= 0; ) {
    vy -= FEELM.gravityAt(vy, T.GRAVITY) * h;
    y += vy * h;
    if (y > T.BARRIER_H - 0.2) above += h;
  }
  assert.ok(above * T.SPEED_MAX > T.BARRIER_D + 2 * T.HALF_D, 'a barrier can be hopped at top speed');
  // the crate from Clank's smash is hoppable too
  assert.ok(arc.apex >= T.CRATE_H + 0.3, 'crate is jumpable');
  // coyote time
  assert.ok(FEELM.canJump(true, 0, false));
  assert.ok(FEELM.canJump(false, FEELM.COYOTE - 0.01, false), 'jump just after running off a ledge');
  assert.ok(!FEELM.canJump(false, FEELM.COYOTE + 0.02, false), 'but not long after');
  assert.ok(!FEELM.canJump(false, 0.01, true), 'no coyote double-jump after a real jump');
  assert.ok(FEELM.COYOTE >= 0.06 && FEELM.COYOTE <= 0.1 && FEELM.BUFFER >= 0.1 && FEELM.BUFFER <= 0.15);
  // input buffer: a swipe just before landing fires on touchdown; an old one expires
  const buf = FEELM.createActionBuffer(FEELM.BUFFER);
  const fired = [];
  buf.push('up', 1.0);
  buf.drain(1.05, () => false); // still airborne
  assert.equal(buf.size, 1, 'buffered while airborne');
  buf.drain(1.1, (a) => (fired.push(a), true)); // landed 100 ms later
  assert.deepEqual(fired, ['up'], 'buffered jump fires on touchdown');
  buf.push('up', 2.0);
  buf.drain(2.0 + FEELM.BUFFER + 0.01, (a) => (fired.push(`late-${a}`), true));
  assert.deepEqual(fired, ['up'], 'a swipe older than the buffer never fires');
  for (let k = 0; k < 7; k++) buf.push('left', 3 + k * 0.001);
  assert.equal(buf.size, 4, 'buffer is fixed size');
  buf.clear();
  // lane change stays snappy at the default
  assert.ok(T.LANE_TIME >= 0.09 && T.LANE_TIME <= 0.11, 'lane change 0.09-0.11 s');
}

// ---------- v5: Clank's attacks are always survivable ----------
{
  assert.ok(A.ATTACK.WARN >= 1.5 && A.ATTACK.MIN_WARN >= 1.2);
  for (let st = 1; st <= 10; st++) {
    const iv0 = A.attackInterval(st, 0);
    const iv1 = A.attackInterval(st, 1);
    assert.ok(iv0 >= 25 && iv1 <= 45, `stage ${st}: attacks every ${iv0}-${iv1} s`);
    if (st > 1) assert.ok(A.attackInterval(st, 0.5) <= A.attackInterval(st - 1, 0.5), 'attacks come more often later');
  }
  const laneWorst = FEELM.FEEL.lane.max; // slowest lane change the Feel panel allows
  const jumpAir = FEELM.jumpArc(FEELM.launchSpeed(FEELM.FEEL.jump.min, FEELM.FEEL.gravity.max), FEELM.FEEL.gravity.max).air;
  for (let st = 1; st <= 10; st++) {
    for (const mul of [FEELM.FEEL.speed.min, 1, FEELM.FEEL.speed.max]) {
      const cap = T.stageCap(st) * mul;
      for (const v0 of [T.SPEED_MIN * mul, (T.SPEED_MIN * mul + cap) / 2, cap]) {
        for (const fps of [30, 60, 120]) {
          // frame-by-frame: when does the telegraph start, and how long until the hit?
          const plan = { kind: 'sweep', sHit: 1000 };
          let d = 0;
          let v = v0;
          let warnAt = -1;
          let t = 0;
          const dt = 1 / fps;
          while (d < plan.sHit) {
            if (warnAt < 0 && A.warnStarts(plan, d, v)) warnAt = t;
            v = Math.min(cap, v + T.ACCEL * mul * dt);
            d += v * dt;
            t += dt;
          }
          const warn = t - warnAt;
          minWarn = Math.min(minWarn, warn);
          attackChecks++;
          assert.ok(warn >= A.ATTACK.MIN_WARN, `stage ${st} x${mul} ${v0.toFixed(0)} m/s @${fps}fps: warning only ${warn.toFixed(2)} s`);
          for (let lane = 0; lane < 3; lane++) {
            for (const two of [false, true]) {
              for (const r of [0.2, 0.8]) {
                const lanes = A.sweepLanes(lane, two, r);
                assert.ok(lanes.includes(lane) && lanes.length === (two ? 2 : 1), 'sweep hits your lane (+1 on a double)');
                assert.ok(A.safeLanes(lanes).length >= 1, 'a sweep always leaves a safe lane');
                assert.ok(A.stepsToSafety(lane, lanes) <= 2);
                assert.ok(A.survivable('sweep', { warn, laneTime: laneWorst, playerLane: lane, lanes }), `sweep not survivable (stage ${st}, lane ${lane})`);
              }
            }
          }
          assert.ok(A.survivable('smash', { warn, laneTime: laneWorst, jumpAir }), 'smash survivable');
          assert.ok(A.survivable('surge', { warn, laneTime: laneWorst }), 'surge survivable');
        }
      }
    }
  }
  // sweeps hit the lanes they mark, and jumping clears them
  assert.ok(A.sweptAt([1], 0, 0) && !A.sweptAt([1], T.LANE_W, 0) && !A.sweptAt([1], 0, 1.5));
  // planned attacks: never inside a set piece, the quiet stretch is really empty, surges keep passable rows
  for (let seed = 1; seed <= 60; seed++) {
    const rnd = T.mulberry32(seed * 977);
    for (let st = 1; st <= 6; st++) {
      const d = T.stageStart(st) + rnd() * 900;
      const avoid = [...T.pieceWindows(st), ...T.pieceWindows(st + 1)];
      const plan = A.planAttack({ d, stage: st, rnd, avoid });
      assert.ok(plan.sHit >= d + 300, 'planned far enough ahead for the generator');
      for (const w of avoid) assert.ok(plan.sHit < w.from - T.stageCap(st) || plan.sHit > w.to, `seed ${seed} stage ${st}: attack inside ${w.id}`);
      if (T.stageAt(plan.sHit) === 1) assert.notEqual(plan.kind, 'surge', 'no surges in stage 1');
      const gen = T.createGenerator(seed);
      if (plan.quiet) gen.quiet(plan.quiet[0], plan.quiet[1]);
      const capH = T.stageCap(T.stageAt(plan.sHit));
      if (plan.quiet) {
        assert.ok(plan.quiet[0] <= plan.sHit - A.ATTACK.WARN * capH && plan.quiet[1] >= plan.sHit, 'quiet stretch covers the telegraph and the hit');
        if (plan.kind === 'smash') assert.ok(plan.quiet[1] >= plan.sHit + A.ATTACK.CRATE_LEAD * capH + T.CRATE_LEN, 'quiet stretch covers the crate');
      }
      for (let s = T.START_S; s < plan.sHit + 400; ) {
        const row = gen.next(s);
        const inQuiet = plan.quiet && row.s < plan.quiet[1] && row.end > plan.quiet[0];
        if (inQuiet && !row.piece) assert.equal(row.obstacles.length, 0, `seed ${seed}: obstacle inside a quiet attack stretch`);
        if (row.s < plan.sHit + 4 * capH && row.end > plan.sHit - 2 * capH) assert.ok(T.passableLanes(row.obstacles).length >= 1, 'no unpassable row near an attack');
        s = row.nextS;
      }
    }
  }
}

// ---------- v5: set pieces ----------
{
  for (const id of ['rooftop', 'laser', 'slick', 'rival', 'rush']) assert.ok(piecesSeen.has(id), `set piece ${id} appears in the stream`);
  assert.ok(chainedRows > 0 && pieceRows > 0);
  for (const [id, pc] of Object.entries(SP.PIECES)) {
    for (let st = 1; st <= 8; st++) {
      const cap = T.stageCap(st);
      const rows = SP.compilePiece(pc, T.stageStart(st) + 100, st, cap, T.MIN_GAP_TIME + 0.15);
      const secs = (rows[rows.length - 1].nextS - rows[0].s) / cap;
      if (st <= 5) assert.ok(secs >= 14.5 && secs <= 26, `${id} lasts ${secs.toFixed(1)} s at stage ${st}`);
      else assert.ok(secs >= 12 && secs <= 26, `${id} lasts ${secs.toFixed(1)} s at stage ${st}`);
      for (const r of rows) assert.ok(T.passableLanes(r.obstacles).length >= 1, `${id}: row without a passable lane`);
      if (pc.beat) assert.ok(SP.beatLocked(rows), `${id}: gates must toggle on one beat`);
      if (pc.rival != null) for (const r of rows) assert.ok(!r.obstacles.some((o) => o.lane === pc.rival) && !r.cells.some((c) => c.lane === pc.rival), "the rival's lane stays clear");
      if (id === 'rush') for (const r of rows) assert.equal(r.obstacles.length, 0, 'Spark Rush has no obstacles');
      if (id === 'rooftop') assert.ok(rows.some((r) => r.cells.some((c) => c.y > T.POD_H + 1)), 'Sparks trail through the air between roofs');
    }
    assert.equal(rows0(pc).length, pc.rows.length);
  }
  function rows0(pc) {
    return SP.compilePiece(pc, 0, 1, T.stageCap(1), T.MIN_GAP_TIME);
  }
  // the scripted first run: a near-miss chance, a gentle sweep and a Rooftop Run inside 30 s
  const gen = T.createGenerator(5, { opening: true });
  let s0 = T.START_S;
  const marks = {};
  for (let k = 0; k < 14; k++) {
    const row = gen.next(s0);
    if (k === 0) marks.dodge = row.s + T.RAMP_LEN;
    for (const e of row.events || []) marks[e.type === 'title' ? e.id : e.type] = e.s;
    s0 = row.nextS;
  }
  let tt = 0;
  for (let v = T.SPEED_MIN, d = 0; d < (marks.rooftop ?? Infinity) + 60; tt += 0.05) {
    v = T.accelerate(v, 0.05, 1);
    d += v * 0.05;
    if (!marks.dodgeT && d >= marks.dodge) marks.dodgeT = tt;
    if (!marks.sweepT && d >= marks.sweep) marks.sweepT = tt;
  }
  assert.ok(marks.dodgeT < 8 && marks.sweep && marks.sweepT < 20 && tt < 30, `opening timing: dodge ${marks.dodgeT?.toFixed(1)} s, sweep ${marks.sweepT?.toFixed(1)} s, rooftop done ${tt.toFixed(1)} s`);
}

// ---------- v5: Route Pass, weekly challenges, rival race, next goal ----------
{
  assert.equal(C.PASS_REWARDS.length, C.PASS_TIERS);
  assert.equal(C.PASS_REWARDS[C.PASS_TIERS - 1].char, 'juno', 'tier 30 brings a new courier');
  assert.ok(C.PASS_REWARDS.filter((r) => r.skin != null).length >= 3 && C.PASS_REWARDS.some((r) => r.outfit) && C.PASS_REWARDS.some((r) => r.gems));
  assert.deepEqual(C.passTier(0), { tier: 0, into: 0, need: C.passXp(1) });
  let total = 0;
  for (let t2 = 1; t2 <= C.PASS_TIERS; t2++) total += C.passXp(t2);
  assert.equal(C.passTier(total).tier, C.PASS_TIERS);
  assert.equal(C.passTier(total - 1).tier, C.PASS_TIERS - 1);
  const S = defaults();
  const cells0 = S.cells;
  const paid = M.addPassXp(S, C.passXp(1) + C.passXp(2));
  assert.deepEqual(paid.map((p) => p.tier), [1, 2], 'two tiers pay out');
  assert.equal(S.cells, cells0 + C.PASS_REWARDS[0].cells);
  assert.equal(S.gems, C.PASS_REWARDS[1].gems);
  assert.deepEqual(M.addPassXp(S, 0), [], 'no XP, no payout');
  S.pass.xp = 0; // even if XP were lost and re-earned, paid tiers never pay twice
  assert.deepEqual(M.addPassXp(S, C.passXp(1) + C.passXp(2)), [], 'a tier never pays twice');
  assert.equal(M.unlockChar(S, 'juno').reason, 'pass', 'Juno only joins from the pass');
  const all = M.addPassXp(S, total);
  assert.equal(all.length, C.PASS_TIERS - 2, 'the remaining tiers pay once each');
  assert.equal(S.chars.juno, 1, 'Juno joined');
  assert.deepEqual(S.skins.own, [0, 1, 2, 3], 'scooter skins granted');
  assert.ok(S.outfits.rio.own.includes(1) && S.outfits.tomas.own.includes(1), 'outfits granted');
  assert.deepEqual(M.addPassXp(S, 99999), [], 'nothing past tier 30');
  assert.ok(M.wearSkin(S, 2).ok && S.skins.sel === 2 && !M.wearSkin(defaults(), 2).ok);
  assert.equal(M.passStatus(S).done, true);
  // weekly challenges: Monday keys, deterministic sets, progress resets weekly, claims pay once
  assert.equal(C.weekKey(new Date(2026, 10, 23)), '2026-11-23', 'Monday is its own week');
  assert.equal(C.weekKey(new Date(2026, 10, 29)), '2026-11-23', 'Sunday belongs to the Monday before');
  assert.equal(C.weekKey(new Date(2026, 10, 30)), '2026-11-30');
  assert.equal(C.weekKey(new Date(2027, 0, 1)), '2026-12-28', 'weeks cross the new year');
  const wkSets = new Set();
  for (let k = 0; k < 20; k++) {
    const wk = C.weekKey(new Date(2026, 0, 5 + 7 * k));
    const set = C.weeklySet(wk);
    assert.equal(set.length, 5);
    assert.equal(new Set(set.map((c) => c.type)).size, 5, 'five different challenges');
    assert.deepEqual(set, C.weeklySet(wk), 'same week, same challenges');
    for (const c of set) assert.ok(c.target > 0 && c.xp > 0 && (c.reward.cells || c.reward.gems));
    wkSets.add(set.map((c) => c.type).join());
  }
  assert.ok(wkSets.size >= 8, 'the challenges change from week to week');
  const W = defaults();
  const wk = '2026-11-23';
  const set = M.weeklyStatus(W, wk);
  const big = Object.fromEntries(set.map((c) => [c.type, c.target * 2]));
  const fresh = M.weeklyProgress(W, wk, big);
  assert.deepEqual(fresh, [true, true, true, true, true], 'progress completes challenges');
  const g0 = W.gems + W.cells;
  for (let k = 0; k < 5; k++) assert.ok(M.claimWeekly(W, wk, k).ok);
  assert.ok(W.gems + W.cells > g0 && W.pass.xp >= 5 * 350, 'claims pay currency and Route Pass XP');
  assert.equal(M.claimWeekly(W, wk, 0).ok, false, 'a weekly claim pays once');
  assert.equal(M.weeklyStatus(W, '2026-11-30').filter((c) => c.progress > 0).length, 0, 'a new week starts at zero');
  // a run feeds the weekly challenges and the pass
  const R = defaults();
  const res = M.applyRun(R, { score: 100, meters: 1500, cells: 200, gems: 0, stats: { near: 5, shook: 2, pieces: 1, combo: 6, stage: 2 }, today: wk });
  assert.ok(R.pass.xp === res.passXp && res.passXp === C.passRunXp({ near: 5, shook: 2, pieces: 1, meters: 1500 }) && R.stats.near === 5 && R.stats.shook === 2 && R.stats.pieces === 1);
  assert.ok(R.weekly.week === wk && R.weekly.progress.some((p) => p > 0));
  assert.ok(typeof M.nextGoal(R, { meters: 1500 }).text === 'string');
  // rival race
  assert.ok(raceStep(RACE.START_LEAD, 1, 0, 0) > RACE.START_LEAD, 'he pulls away if you collect nothing');
  let lead = RACE.START_LEAD;
  let k2 = 0;
  for (; lead > RACE.WIN && k2 < 200; k2++) lead = raceStep(lead, 0.1, 1, k2);
  assert.ok(lead <= RACE.WIN && k2 * 0.1 < 15, `a clean Spark streak passes him in ${(k2 * 0.1).toFixed(1)} s`);
  assert.ok(raceStep(0, 0, 1, 6) < raceStep(0, 0, 1, 1), 'a long chain closes faster');
}

// ---------- v5: save migration v4 -> v5 (everything carries; the graphics tier is a real choice) ----------
{
  const v4save = {
    v: 4, best: 12400, cells: 18000, gems: 51, level: 11, xp: 90, tutorialDone: true, runs: 77,
    settings: { sound: false, music: true, vibe: false, quality: 'high' },
    items: { headstart: 3, revive: 1, booster: 2, scooter: 1, mystery: 0 },
    upgrades: { magnet: 5, spring: 3, shield: 4, x2: 2, hyper: 6 },
    chars: { rio: 4, mina: 3, tomas: 1, oskar: 2 }, selected: 'mina',
    outfits: { mina: { own: [0, 2], sel: 2 } },
    missions: { tier: 7, progress: [100, 2, 0], claimed: [false, true, false] },
    daily: { last: '2026-11-27', streak: 5 },
    word: { day: '2026-11-28', got: [true, false, false, false, false], claimed: false },
    stats: { runs: 77, meters: 88000, bestMeters: 3100, bestCombo: 19, escapes: 12 }, ach: ['first', 'onfire', 'longhaul'],
  };
  const store = mem({ [V4_KEY]: JSON.stringify(v4save), [V3_KEY]: '{"best": 1}' });
  const o = openSave(store);
  assert.equal(o.migrated, 'v4', 'v4 save wins over an older v3 save');
  const d = o.data;
  assert.equal(d.v, 5);
  for (const k of ['best', 'cells', 'gems', 'level', 'xp', 'tutorialDone', 'runs', 'selected']) assert.equal(d[k], v4save[k], `v4 ${k} carries over`);
  for (const k of ['chars', 'upgrades', 'items', 'missions', 'daily', 'word', 'ach', 'settings']) assert.deepEqual(d[k], v4save[k], `v4 ${k} carries over`);
  assert.deepEqual(d.outfits.mina, v4save.outfits.mina);
  assert.equal(d.stats.bestMeters, 3100, 'the ghost line starts from the v4 best distance');
  assert.equal(d.settings.quality, 'high', 'a v4 graphics choice is kept');
  assert.deepEqual(d.pass, { xp: 0, paid: 0 });
  assert.deepEqual(d.skins, { own: [0], sel: 0 });
  assert.ok(store.m.has(SAVE_KEY) && store.m.has(V4_KEY), 'v5 written, v4 kept for older APKs');
  assert.equal(openSave(store).migrated, '', 'v4 migration runs once');
  assert.deepEqual(openSave(store).data, d, 'migrated v5 save round-trips');
  assert.equal(openSave(mem({ [V4_KEY]: '{bad', [V3_KEY]: JSON.stringify(v4save) })).data.best, 0, 'a corrupt v4 save starts fresh (older saves untouched)');
  const h = sanitize({ pass: { xp: -5, paid: 99 }, weekly: { week: 'nope', progress: [1, -2], claimed: [true] }, skins: { own: [3, 3, 9, 'x'], sel: 9 } });
  assert.deepEqual(h.pass, { xp: 0, paid: C.PASS_TIERS });
  assert.deepEqual(h.weekly, { week: '', progress: [1, 0, 0, 0, 0], claimed: [true, false, false, false, false] });
  assert.deepEqual(h.skins, { own: [0, 3], sel: 0 });
}

console.log(
  `selfcheck ok: ${rows} rows over ${SEEDS} seeds x ${STAGES} stages; every row passable at meet ` +
    `(max ${maxBlocked} blocked lanes, ${walls} full-width walls); ${laserChecks} laser timing samples; ` +
    `stage 2 after ${t.toFixed(0)} s; gap jump window ${window.toFixed(1)} m; economy + save/migration checks passed; ` +
    `${letters} letter slots (none inside obstacles); chase, combo, word, outfit and achievement checks passed; ` +
    `v4: quality tiers + auto-detect, crew.glb (${crewTris.join('/')} tris) and licences checked; ` +
    `v5: ${pieceRows} set-piece rows (${chainedRows} chained roofs) passable, ${attackChecks} attack timings (min warning ${minWarn.toFixed(2)} s, all survivable), ` +
    `quiet stretches empty, feel/coyote/buffer, weekly challenges, Route Pass pays once, rival race, v1/v2/v3/v4 -> v5 migration`,
);
