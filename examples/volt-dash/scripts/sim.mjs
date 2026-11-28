// Balance simulator. A simulated courier (casual / average / good) plays real runs on the
// real track generator (set pieces, Spark lines, gems, power-ups and daily-word letters as
// they actually spawn), Clank attacks at the real cadence, and every run is banked with the
// game's own economy code (meta.js applyRun, missions, daily drop, word hunt, weekly
// challenges, Route Pass). Between runs the courier buys greedily: the next Sparks-priced
// courier as soon as it is affordable, otherwise the cheapest upgrade; Gem couriers when the
// Gems are there. Prints days-to-unlock per courier, upgrade level and Route Pass tier.
//
// v6: power-ups per run, the courier ability (charged by Sparks, tricks, near-misses and Shook
// Clank; each use makes the next stretch safer and pays a little), delivery jobs, power-up
// combos, and ability training in the buying policy.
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
  // v6: miss = chance a carried parcel misses the door, clean = chance a delivery is perfect
  casual: { crash: 0.03, grow: 0.45, attack: 0.18, collect: 0.42, gem: 0.45, letter: 0.55, sessions: 1, runs: 8, miss: 0.2, clean: 0.4 },
  average: { crash: 0.0125, grow: 0.42, attack: 0.08, collect: 0.55, gem: 0.65, letter: 0.75, sessions: 2, runs: 8, miss: 0.1, clean: 0.6 },
  good: { crash: 0.0055, grow: 0.4, attack: 0.03, collect: 0.68, gem: 0.85, letter: 0.9, sessions: 3, runs: 8, miss: 0.04, clean: 0.8 },
};
const MENU_SECS = 14; // menus, countdown and results between runs

function playRun(rnd, sk, S, seed) {
  const first = !S.tutorialDone;
  const gen = T.createGenerator(seed, { opening: first });
  const ups = Object.values(S.upgrades).reduce((a, b) => a + b, 0) - 5; // 0..25
  const collect = Math.min(0.9, sk.collect * (1 + 0.012 * ups)); // magnet / hyper upgrades
  const crashK = 1 - 0.008 * ups; // longer shields
  const st = { jumps: 0, rolls: 0, gates: 0, lanes: 0, powers: 0, bestCombo: 0, escapes: 0, caught: 0, scooter: 0, near: 0, shook: 0, pieces: 0, rivals: 0, deliveries: 0, perfect: 0, abilities: 0, pcombos: 0 };
  // v6
  const ab = M.ability(S);
  let charge = 0;
  let firstFull = null;
  let safeTo = -1; // ability running until this track position
  let v = T.SPEED_MIN;
  let t = 0;
  let nextParcel = first ? 40 : 22;
  let carry = null; // {to}
  const live = []; // [kind, until s]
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
    const dt = (row.nextS - s) / v;
    t += dt;
    v = T.accelerate(v, dt, stage);
    const shielded = row.s < safeTo;
    const hazard = (row.obstacles.length ? sk.crash * crashK * (1 + sk.grow * (stage - 1)) * (row.obstacles.length === 3 ? 1.3 : 1) : 0) * (shielded ? 0.5 : 1);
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
      if (rnd() < 0.85) charge += C.CHARGE.trick * 0.6; // not every cleared row is a scored trick
      combo = rnd() < 0.85 ? combo + 1 : 0;
      st.bestCombo = Math.max(st.bestCombo, combo);
      if (rnd() < sk.collect * 0.14) {
        st.near++;
        charge += C.CHARGE.near;
      }
    }
    const got = Math.round(row.cells.length * collect * (shielded && ab.id === 'mina' ? 1.35 : 1) * (0.85 + rnd() * 0.3));
    cells += got;
    charge += got * C.CHARGE.spark;
    if (charge >= ab.need) {
      // use it at once: the next stretch is much safer, and it pays a little
      firstFull ??= t;
      charge = 0;
      st.abilities++;
      safeTo = row.s + (ab.id === 'tomas' ? 4 * v : ab.id === 'esme' ? ab.dur : ab.dur * v);
      cells += ab.id === 'esme' ? 35 : ab.id === 'mina' ? 0 : 10;
    }
    if (row.power && rnd() < sk.gem) {
      const k = row.power.kind === 'parcel' ? C.rollRoadParcel(rnd(), rnd()).power || '' : row.power.kind;
      if (row.power.kind === 'parcel' && !k) cells += 30; // Gems and jackpots, averaged
      for (let i = live.length - 1; i >= 0; i--) if (live[i][1] < row.s) live.splice(i, 1);
      if (k && C.POWER_COMBOS.some((c) => (c.a === k && live.some((l) => l[0] === c.b)) || (c.b === k && live.some((l) => l[0] === c.a)))) st.pcombos++;
      if (k) live.push([k, row.s + M.powerDuration(S, k) * v]);
    }
    // delivery jobs: a parcel every 45-70 s; delivered if you survive the trip and find the door
    if (!carry && t >= nextParcel) {
      if (rnd() < sk.gem + 0.1) carry = { to: row.s + 300 + rnd() * 200 };
      nextParcel = t + C.DELIVERY.EVERY[0] + rnd() * (C.DELIVERY.EVERY[1] - C.DELIVERY.EVERY[0]);
    }
    if (carry && row.s >= carry.to) {
      if (rnd() > sk.miss) {
        st.deliveries++;
        const clean = rnd() < sk.clean;
        if (clean) st.perfect++;
        cells += C.DELIVERY.sparks(stage) + (clean ? C.DELIVERY.perfect(stage) : 0);
        charge += C.DELIVERY.CHARGE;
      }
      carry = null;
    }
    if (row.gem && rnd() < sk.gem) gems++;
    if (row.power) st.powers += 1; // spawned (the HUD counts what you see); collection is modelled above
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
      charge += C.CHARGE.shook;
      nextAttack = row.s + A.attackInterval(stage, rnd()) * (carry ? A.ATTACK.CARRY : 1) * T.stageCap(stage) * 0.85;
    }
    s = row.nextS;
  }
  const meters = Math.floor(dead);
  st.stage = T.stageAt(meters);
  const mult = C.scoreMultiplier(S.missions.tier, S.level, false);
  const score = Math.floor((meters + cells * 5) * mult * (1 + Math.min(1, st.bestCombo / 40)));
  return { meters, cells, gems, letters, secs: t, firstFull, stats: { ...st, cells, meters, score, combo: st.bestCombo } };
}

function simulate(name, sk, days) {
  const rnd = T.mulberry32(0xbeef + name.length * 101);
  const S = defaults();
  S.settings.quality = 'medium';
  const out = { abDay: null, fullSecs: [], powersRun: [], abRun: [], delivRun: [], pcRun: [], name, runs: 0, minutes: 0, stage3Min: null, couriers: {}, upgrades: {}, pass: {}, gemsEarned: 0, gemsByDay: [], stalls: [], meters: [], sparks: [], sessions: {} };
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
      // v6: train the selected courier's ability when that is the cheapest thing on offer
      const abl = ['dur', 'rate'].map((k) => ({ k, cost: C.abilityCost(S.abil[S.selected][k]) })).filter((o) => o.cost != null).sort((a, b) => a.cost - b.cost)[0];
      if (abl && (!opts[0] || abl.cost < opts[0].cost) && M.buyAbility(S, S.selected, abl.k).ok) {
        bought = true;
        if (out.abDay == null && C.abilityCost(S.abil[S.selected].dur) == null && C.abilityCost(S.abil[S.selected].rate) == null) out.abDay = day;
        continue;
      }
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
        if (run.firstFull != null) out.fullSecs.push(run.firstFull);
        out.powersRun.push(run.stats.powers);
        out.abRun.push(run.stats.abilities);
        out.delivRun.push(run.stats.deliveries);
        out.pcRun.push(run.stats.pcombos);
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
lines.push(row('Power-ups per run (median)', (r) => pct(r.powersRun, 0.5)));
lines.push(row('Seconds to a full ability meter (median)', (r) => (r.fullSecs.length ? pct(r.fullSecs, 0.5).toFixed(0) : null)));
lines.push(row('Abilities used per run (median / 90th)', (r) => `${pct(r.abRun, 0.5)} / ${pct(r.abRun, 0.9)}`));
lines.push(row('Deliveries per run (median / 90th)', (r) => `${pct(r.delivRun, 0.5)} / ${pct(r.delivRun, 0.9)}`));
lines.push(row('Runs with a power-up combo', (r) => `${Math.round((100 * r.pcRun.filter((n) => n > 0).length) / r.pcRun.length)}%`));
lines.push(row('Minutes to first stage 3', (r) => (r.stage3Min == null ? null : r.stage3Min.toFixed(1))));
lines.push(row('Session that hires Mina (2nd courier)', (r) => r.sessions.mina));
for (const c of C.CHARACTERS.slice(1)) lines.push(row(`Day ${c.name.split(' ')[0]} joins`, (r) => (c.unlock.pass ? r.pass[30] : r.couriers[c.id])));
const NUP = Object.keys(C.UPGRADES).length;
for (let l = 2; l <= C.MAX_UPGRADE; l++) lines.push(row(`Day all ${NUP} power-ups reach Lv ${l}`, (r) => (r.upgrades[l] && Object.keys(r.upgrades[l]).length === NUP ? Math.max(...Object.values(r.upgrades[l])) : null)));
lines.push(row('Day the main ability is fully trained', (r) => r.abDay));
lines.push(row('Longest gap between upgrades (days)', (r) => r.maxStall));
for (const t of [1, 5, 10, 15, 20, 25, 30]) lines.push(row(`Day Route Pass tier ${t}`, (r) => r.pass[t]));
lines.push(row('Gems earned per day (median)', (r) => pct(r.gemsByDay, 0.5)));
lines.push(row(`Gems in the bank on day ${DAYS}`, (r) => r.final.gems));
lines.push(row(`Couriers on day ${DAYS}`, (r) => r.final.chars));
lines.push(row(`Job board tier on day ${DAYS}`, (r) => r.final.missionTier));
console.log(lines.join('\n'));
