// Balance simulator. A simulated courier (casual / average / good) plays real runs on the
// real track generator (set pieces, Spark lines, gems, power-ups and daily-word letters as
// they actually spawn), Clank attacks at the real cadence, and every run is banked with the
// game's own economy code (meta.js applyRun, missions, daily drop, word hunt, weekly
// challenges, Route Pass). Between runs the courier buys greedily: the next Sparks-priced
// courier as soon as it is affordable, otherwise the cheapest upgrade; Gem couriers when the
// Gems are there. Prints days-to-unlock per courier, upgrade level and Route Pass tier.
//
// Usage: node scripts/sim.mjs [days=30] [--json]
// Skill model (hypothesis, no player data exists): per-row crash risk, per-attack failure,
// the share of spawned Sparks a player actually collects, and runs per day.
import * as T from '../src/track.js';
import * as C from '../src/catalog.js';
import * as M from '../src/meta.js';
import * as A from '../src/attacks.js';
import { defaults } from '../src/save.js';

const DAYS = Number(process.argv.find((a) => /^\d+$/.test(a)) || 30);
const JSON_OUT = process.argv.includes('--json');
const SKILLS = {
  // crash: risk per row that has something to dodge (grows with stage); attack: chance an attack ends the run
  casual: { crash: 0.03, grow: 0.45, attack: 0.18, collect: 0.42, gem: 0.45, letter: 0.55, sessions: 1, runs: 8 },
  average: { crash: 0.0125, grow: 0.42, attack: 0.08, collect: 0.55, gem: 0.65, letter: 0.75, sessions: 2, runs: 8 },
  good: { crash: 0.0055, grow: 0.4, attack: 0.03, collect: 0.68, gem: 0.85, letter: 0.9, sessions: 3, runs: 8 },
};
const MENU_SECS = 14; // menus, countdown and results between runs

function playRun(rnd, sk, S, seed) {
  const first = !S.tutorialDone;
  const gen = T.createGenerator(seed, { opening: first });
  const ups = Object.values(S.upgrades).reduce((a, b) => a + b, 0) - 5; // 0..25
  const collect = Math.min(0.9, sk.collect * (1 + 0.012 * ups)); // magnet / hyper upgrades
  const crashK = 1 - 0.008 * ups; // longer shields
  const st = { jumps: 0, rolls: 0, gates: 0, lanes: 0, powers: 0, bestCombo: 0, escapes: 0, caught: 0, scooter: 0, near: 0, shook: 0, pieces: 0, rivals: 0 };
  let s = T.START_S;
  let cells = 0;
  let gems = 0;
  let letters = 0;
  let nextAttack = A.attackInterval(1, rnd()) * T.stageCap(1) * 0.85;
  let combo = 0;
  let pieceOpen = '';
  let dead = 0;
  while (!dead) {
    const row = gen.next(s);
    const stage = row.stage;
    const hazard = row.obstacles.length ? sk.crash * crashK * (1 + sk.grow * (stage - 1)) * (row.obstacles.length === 3 ? 1.3 : 1) : 0;
    if (!first || row.s > 900) if (rnd() < hazard) dead = row.s + T.RAMP_LEN;
    if (dead) break;
    for (const o of row.obstacles) {
      if (o.kind === 'barrier' || o.kind === 'gap') st.jumps += rnd() < 0.5 ? 1 : 0;
      if (o.kind === 'gate' && rnd() < 0.45) {
        st.rolls++;
        st.gates++;
      }
    }
    if (row.obstacles.length) {
      st.lanes += rnd() < 0.7 ? 1 : 0;
      combo = rnd() < 0.85 ? combo + 1 : 0;
      st.bestCombo = Math.max(st.bestCombo, combo);
      if (rnd() < sk.collect * 0.14) st.near++;
    }
    cells += Math.round(row.cells.length * collect * (0.85 + rnd() * 0.3));
    if (row.gem && rnd() < sk.gem) gems++;
    if (row.power && rnd() < sk.gem) st.powers++;
    if (row.letter && rnd() < sk.letter) letters++;
    if (row.piece?.index === 0) pieceOpen = row.piece.id;
    if (row.piece && row.piece.index === row.piece.count - 1 && pieceOpen === row.piece.id) {
      st.pieces++;
      if (row.piece.id === 'rival' && rnd() < sk.collect * 0.9) {
        st.rivals++;
        gems += C.RIVAL_GEMS;
        cells += C.RIVAL_SPARKS;
      }
      pieceOpen = '';
    }
    if (row.s >= nextAttack) {
      if (rnd() < sk.attack * (first ? 0 : 1)) {
        dead = row.s;
        st.caught++;
        break;
      }
      st.shook++;
      cells += A.ATTACK.BONUS(stage);
      nextAttack = row.s + A.attackInterval(stage, rnd()) * T.stageCap(stage) * 0.85;
    }
    s = row.nextS;
  }
  const meters = Math.floor(dead);
  // run time: speed ramps from SPEED_MIN towards each stage cap
  let t = 0;
  for (let d = 0, v = T.SPEED_MIN; d < meters; t += 0.25) {
    v = T.accelerate(v, 0.25, T.stageAt(d));
    d += v * 0.25;
  }
  st.stage = T.stageAt(meters);
  const mult = C.scoreMultiplier(S.missions.tier, S.level, false);
  const score = Math.floor((meters + cells * 5) * mult * (1 + Math.min(1, st.bestCombo / 40)));
  return { meters, cells, gems, letters, secs: t, stats: { ...st, cells, meters, score, combo: st.bestCombo } };
}

function simulate(name, sk, days) {
  const rnd = T.mulberry32(0xbeef + name.length * 101);
  const S = defaults();
  S.settings.quality = 'medium';
  const out = { name, runs: 0, minutes: 0, stage3Min: null, couriers: {}, upgrades: {}, pass: {}, gemsEarned: 0, gemsByDay: [], stalls: [], meters: [], sparks: [], sessions: {} };
  let lastBuyDay = 1;
  let seed = 1;
  const start = new Date(2026, 10, 23); // a Monday
  const buy = (day) => {
    let bought = true;
    while (bought) {
      bought = false;
      // the 2nd courier (Mina) as soon as affordable; Gem couriers whenever the Gems are there
      for (const c of C.CHARACTERS) {
        if (S.chars[c.id] || !c.unlock || c.unlock.pass) continue;
        if ((c.id === 'mina' || c.unlock.gems) && M.unlockChar(S, c.id).ok) {
          out.couriers[c.id] = day;
          bought = true;
        }
      }
      const opts = Object.keys(C.UPGRADES).map((k) => ({ k, cost: C.upgradeCost(S.upgrades[k]) })).filter((o) => o.cost != null).sort((a, b) => a.cost - b.cost);
      if (opts[0] && S.cells < opts[0].cost) {
        // can't afford the next upgrade: a Sparks courier only if there is spare cash for one
        for (const c of C.CHARACTERS) {
          if (S.chars[c.id] || !c.unlock || c.unlock.pass || c.unlock.gems) continue;
          if (S.cells - c.unlock.cells >= 0 && M.unlockChar(S, c.id).ok) {
            out.couriers[c.id] = day;
            bought = true;
          }
        }
      } else if (!opts.length) {
        for (const c of C.CHARACTERS) if (!S.chars[c.id] && c.unlock && !c.unlock.pass && M.unlockChar(S, c.id).ok) (out.couriers[c.id] = day), (bought = true);
      }
      if (opts[0] && M.buyUpgrade(S, opts[0].k).ok) {
        const lvl = S.upgrades[opts[0].k];
        out.upgrades[lvl] = out.upgrades[lvl] || {};
        out.upgrades[lvl][opts[0].k] = day;
        out.stalls.push(day - lastBuyDay);
        lastBuyDay = day;
        bought = true;
      }
    }
  };
  for (let day = 1; day <= days; day++) {
    const date = new Date(start);
    date.setDate(start.getDate() + day - 1);
    const today = C.dayKey(date);
    const week = C.weekKey(date);
    const g0 = S.gems;
    const dly = M.claimDaily(S, today);
    if (dly.ok) M.addPassXp(S, 0);
    for (let ses = 0; ses < sk.sessions; ses++) {
      for (let r = 0; r < sk.runs; r++) {
        const run = playRun(rnd, sk, S, seed++);
        out.runs++;
        out.minutes += (run.secs + MENU_SECS) / 60;
        out.meters.push(run.meters);
        out.sparks.push(run.cells);
        if (out.stage3Min == null && run.stats.stage >= 3) out.stage3Min = out.minutes;
        for (let l = 0; l < run.letters; l++) M.collectLetter(S, today);
        M.applyRun(S, { score: run.stats.score, meters: run.meters, cells: run.cells, gems: run.gems, stats: run.stats, today: week });
        S.tutorialDone = true;
        M.claimWord(S, today);
        for (let i = 0; i < 3; i++) M.claimMission(S, i);
        for (let i = 0; i < 5; i++) M.claimWeekly(S, week, i);
        buy(day);
        if (out.sessions.mina == null && S.chars.mina) out.sessions.mina = (day - 1) * sk.sessions + ses + 1;
      }
    }
    const p = C.passTier(S.pass.xp).tier;
    for (let t = 1; t <= p; t++) if (out.pass[t] == null) out.pass[t] = day;
    out.gemsByDay.push(S.gems - g0);
  }
  out.final = { gems: S.gems, cells: S.cells, level: S.level, tier: C.passTier(S.pass.xp).tier, chars: Object.keys(S.chars).length, missionTier: S.missions.tier };
  out.maxStall = Math.max(0, ...out.stalls);
  return out;
}

const pct = (arr, q) => {
  const a = [...arr].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(q * a.length))];
};
const res = Object.entries(SKILLS).map(([n, sk]) => simulate(n, sk, DAYS));
if (JSON_OUT) {
  console.log(JSON.stringify(res, null, 1));
  process.exit(0);
}
const cell = (v) => (v == null ? '-' : String(v));
const row = (label, f) => `| ${label} | ${res.map((r) => cell(f(r))).join(' | ')} |`;
const lines = [];
lines.push(`Volt Dash balance sim: ${DAYS} days; runs/day casual ${SKILLS.casual.sessions * SKILLS.casual.runs}, average ${SKILLS.average.sessions * SKILLS.average.runs}, good ${SKILLS.good.sessions * SKILLS.good.runs}`);
lines.push('');
lines.push(`| Metric | ${res.map((r) => r.name).join(' | ')} |`);
lines.push(`|---|${res.map(() => '---').join('|')}|`);
lines.push(row('Median run (m)', (r) => pct(r.meters, 0.5)));
lines.push(row('90th pct run (m)', (r) => pct(r.meters, 0.9)));
lines.push(row('Median Sparks per run', (r) => pct(r.sparks, 0.5)));
lines.push(row('Minutes to first stage 3', (r) => (r.stage3Min == null ? null : r.stage3Min.toFixed(1))));
lines.push(row('Session that hires Mina (2nd courier)', (r) => r.sessions.mina));
for (const c of C.CHARACTERS.slice(1)) lines.push(row(`Day ${c.name.split(' ')[0]} joins`, (r) => (c.unlock.pass ? r.pass[30] : r.couriers[c.id])));
for (let l = 2; l <= C.MAX_UPGRADE; l++) lines.push(row(`Day all 5 upgrades reach Lv ${l}`, (r) => (r.upgrades[l] && Object.keys(r.upgrades[l]).length === 5 ? Math.max(...Object.values(r.upgrades[l])) : null)));
lines.push(row('Longest gap between upgrades (days)', (r) => r.maxStall));
for (const t of [1, 5, 10, 15, 20, 25, 30]) lines.push(row(`Day Route Pass tier ${t}`, (r) => r.pass[t]));
lines.push(row('Gems earned per day (median)', (r) => pct(r.gemsByDay, 0.5)));
lines.push(row(`Gems in the bank on day ${DAYS}`, (r) => r.final.gems));
lines.push(row(`Couriers on day ${DAYS}`, (r) => r.final.chars));
lines.push(row(`Job board tier on day ${DAYS}`, (r) => r.final.missionTier));
console.log(lines.join('\n'));
