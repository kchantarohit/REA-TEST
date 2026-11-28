// Pure game-economy data and formulas: upgrades, consumables, the courier crew and outfits,
// missions, daily rewards, the daily word, combos, achievements, XP curve and score multiplier. No DOM, so node can self-check it.
// v5: a seventh courier (Juno, Route Pass tier 30), the rival courier Vex, the 30-tier Route
// Pass, weekly challenges and scooter skins. Prices and payouts were tuned with scripts/sim.mjs.
import { mulberry32 } from './track.js';

export const MAX_UPGRADE = 6;
export const MAX_CHAR_LEVEL = 5;
export const MAX_TIER = 30; // mission tier == base score multiplier

/** Power-up upgrades: duration (s) per level 1..6 and the Cell cost to reach level n+1. */
export const UPGRADES = {
  magnet: { name: 'Magnet', desc: 'Pulls nearby Sparks into your pockets.', color: '#ff3d6e', dur: [8, 10, 12, 14, 17, 20] },
  spring: { name: 'Spring Boots', desc: 'Bouncy jumps onto cargo pod roofs.', color: '#4dff88', dur: [8, 10, 12, 14, 17, 20] },
  shield: { name: 'Shield', desc: 'Bubble that eats one crash.', color: '#4dc3ff', dur: [8, 10, 12, 14, 17, 20] },
  x2: { name: '2x Score', desc: 'Every point counts twice.', color: '#ffb02e', dur: [8, 10, 12, 14, 17, 20] },
  hyper: { name: 'Hyper Dash', desc: 'Unstoppable sprint that hoovers up Sparks.', color: '#b36bff', dur: [3, 3.6, 4.2, 4.8, 5.4, 6] },
  // v6 power-ups
  zip: { name: 'Zipline Hook', desc: 'Clip onto the overhead cable and zip above traffic.', color: '#3ee6f0', dur: [5, 5.5, 6, 6.5, 7, 8] },
  kite: { name: 'Glide Kite', desc: 'Your next jump becomes a long, steerable glide.', color: '#7dffcf', dur: [6, 6.5, 7, 7.5, 8, 9] },
  stomp: { name: 'Stomp Boots', desc: 'Swipe down to send a shockwave up your lane.', color: '#ff8a2b', dur: [10, 11, 12, 13.5, 15, 17] },
  drone: { name: 'Buddy Drone', desc: 'Grabs Sparks in the other lanes and blocks one hit.', color: '#c8ff4a', dur: [15, 17, 19, 21, 23, 26] },
};
// v6: the top two steps cost more (v5: 2,000 / 2,800), so good players stop maxing out in days
export const UPGRADE_COST = [300, 650, 1250, 3200, 6000]; // index = current level - 1 (tuned with scripts/sim.mjs)
export const upgradeCost = (level) => (level >= MAX_UPGRADE ? null : UPGRADE_COST[level - 1]);

/** Consumables bought in the shop and toggled in the pre-run loadout. */
export const ITEMS = {
  headstart: { name: 'Head Start', desc: 'Launch the run with a 400 m Hyper Dash.', price: { cells: 700 }, loadout: true },
  revive: { name: 'Second Chance', desc: 'Revive once after a crash (auto-offered).', price: { gems: 3 }, loadout: true },
  booster: { name: 'Score Booster', desc: '+1 score multiplier for one run.', price: { cells: 500 }, loadout: true },
  scooter: { name: 'Kick Scooter', desc: 'Ride for 30 s. Shrugs off one crash.', price: { cells: 900 }, loadout: true },
  mystery: { name: 'Mystery Parcel', desc: 'Random Sparks, Gems or an item.', price: { cells: 900 }, loadout: false },
};
export const SCOOTER_TIME = 30;
/** v6 road Mystery Parcel: usually a power-up, sometimes Gems, rarely a jackpot. `r` is 0..1. */
export const PARCEL_POWERS = ['magnet', 'shield', 'x2', 'hyper', 'kite', 'stomp', 'drone', 'spring'];
export const ROAD_PARCEL = [
  { w: 72, prize: { power: true } },
  { w: 16, prize: { gems: 1 } },
  { w: 5, prize: { gems: 2 } },
  { w: 3.5, prize: { cells: 500, jackpot: true } },
  { w: 3.5, prize: { charge: true, jackpot: true } },
];
export function rollRoadParcel(r, r2 = 0) {
  let x = r * ROAD_PARCEL.reduce((a, m) => a + m.w, 0);
  for (const m of ROAD_PARCEL) {
    if ((x -= m.w) < 0) return m.prize.power ? { power: PARCEL_POWERS[Math.floor(r2 * PARCEL_POWERS.length) % PARCEL_POWERS.length] } : m.prize;
  }
  return { power: PARCEL_POWERS[0] };
}
/**
 * v6 power-up combos: two power-ups live at once give a named bonus. `kite` counts while the
 * kite is held or gliding.
 */
export const POWER_COMBOS = [
  { id: 'vortex', a: 'magnet', b: 'hyper', name: 'Vortex', sub: 'Sparks swirl in from twice as far' },
  { id: 'shift', a: 'drone', b: 'x2', name: 'Double Shift', sub: 'Drone Sparks count twice' },
  { id: 'sweep', a: 'kite', b: 'magnet', name: 'Sky Sweep', sub: 'Magnet reaches the whole road' },
  { id: 'wreck', a: 'stomp', b: 'shield', name: 'Wrecking Crew', sub: 'Stomps clear all three lanes' },
];
/** Combos live for a set of active power-up kinds (anything with .has). */
export const activeCombos = (on) => POWER_COMBOS.filter((c) => on.has(c.a) && on.has(c.b));

// ---------- v6: courier abilities ----------
/**
 * One special ability per courier, charged by Sparks, near-misses, tricks and Shook Clank.
 * dur: seconds at duration level 1..5 (Tomas: obstacles he bursts through, plus a 12 s cap).
 */
export const ABILITIES = {
  rio: { name: 'Rush Hour', sub: 'Smash through barriers, gates and crates', color: '#3ee6f0', dur: [5, 5.5, 6, 6.6, 7.2], desc: 'A sprint that smashes through barriers, gates, lasers and crates. Pods still need dodging.' },
  mina: { name: 'Shortcut', sub: 'Follow the glowing path', color: '#ffc46b', dur: [6, 6.6, 7.2, 7.9, 8.6], desc: 'A glowing path marks the safest lane ahead, and every Spark flies to you.' },
  tomas: { name: 'Shoulder Barge', sub: 'Burst through the next 3 obstacles', color: '#ff9a3c', dur: [3, 4, 5, 6, 7], desc: 'Burst through the next obstacles of any kind (3, rising to 7 with training).' },
  esme: { name: 'Spark Storm', sub: 'Every obstacle turns to Sparks', color: '#ff4f7b', dur: [130, 145, 160, 175, 190], desc: 'Every obstacle in sight bursts into a shower of Sparks (reach grows with level).' },
  noor: { name: 'Air Time', sub: 'Double jump and glide', color: '#b58cff', dur: [6, 6.6, 7.2, 7.9, 8.6], desc: 'Double jump in the air and float down slowly.' },
  oskar: { name: 'Rubber Stamp', sub: 'Clank frozen. 2x score', color: '#7fe0b8', dur: [8, 8.8, 9.6, 10.5, 11.5], desc: 'Stamps Clank to a standstill (any attack is cancelled) and doubles your score.' },
  juno: { name: 'Slipstream', sub: 'Time slows down', color: '#ff8a4c', dur: [4, 4.4, 4.8, 5.3, 5.8], desc: 'Time runs at half speed. The music drops with it.' },
};
export const ABILITY_LEVELS = 5;
export const ABILITY_COST = [800, 2200, 4800, 8500]; // index = current level - 1, per track
export const abilityCost = (level) => (level >= ABILITY_LEVELS ? null : ABILITY_COST[level - 1]);
/** Meter points a full charge needs at charge-rate level 1..5. */
export const ABILITY_NEED = [100, 91, 83, 76, 70];
/** Meter points per event (about 25-35 s of decent play fills a level-1 meter; see BALANCE.md). */
export const CHARGE = { spark: 0.3, trick: 2.2, near: 4, shook: 14, delivery: 30 };
export const abilityDur = (id, level) => ABILITIES[id].dur[Math.max(1, Math.min(ABILITY_LEVELS, level)) - 1];
// Rio's sprint is only a little faster: rows stay 0.5 s apart (0.6 s / 1.15), enough for two lane changes and a reaction.
export const RUSH_MUL = 1.15;

// ---------- v6: delivery jobs ----------
export const DELIVERY = {
  EVERY: [45, 70], // seconds of running between parcels
  DIST: [300, 500], // metres from pickup to the drop-off door
  SLACK: 6, // seconds on the clock beyond the trip at the current speed
  CHARGE: 30, // ability meter points for a delivery
  COMBO: 3, // tricks added to the chain
  XP: 60,
  sparks: (stage) => 120 + 30 * Math.min(stage, 10),
  perfect: (stage) => 60 + 15 * Math.min(stage, 10), // extra for a clean trip (no stumbles)
  /** Seconds on the clock for a trip of `dist` metres at `speed`. */
  timer: (dist, speed) => dist / Math.max(1, speed) * 1.2 + 6,
};
export const HEADSTART_M = 400;
/** Gem price of the n-th paid revive in one run (n = 0, 1, 2...). */
export const reviveGems = (n) => Math.min(16, 2 ** n);

/** Mystery box prize table; `roll` takes a 0..1 random. */
export const MYSTERY = [
  { w: 34, prize: { cells: 600 } },
  { w: 20, prize: { cells: 1500 } },
  { w: 6, prize: { cells: 4000 } },
  { w: 14, prize: { gems: 2 } },
  { w: 5, prize: { gems: 6 } },
  { w: 8, prize: { item: 'headstart' } },
  { w: 8, prize: { item: 'booster' } },
  { w: 5, prize: { item: 'revive' } },
  { w: 7, prize: { item: 'scooter' } },
];
export function rollMystery(r) {
  let x = r * MYSTERY.reduce((a, m) => a + m.w, 0);
  for (const m of MYSTERY) if ((x -= m.w) < 0) return m.prize;
  return MYSTERY[0].prize;
}

/**
 * The Volt Dash courier crew: six original human runners. `perkKind` picks what the perk
 * does in the run; `perk(level)` is its strength at level 1..5. `unlock` is the price (and
 * optional account level gate). `look` feeds the model builder (characters.js); each
 * character has 3 outfits (0 = default, 1 and 2 are bought with Gems).
 */
export const CHARACTERS = [
  {
    id: 'rio', name: 'Rio Vance', role: 'Bike messenger, on foot', color: '#3ee6f0', perkKind: 'distance',
    bio: 'Never late. Occasionally early. Always loud about it.',
    unlock: null, perk: (l) => 2 * l, perkText: (l) => `+${2 * l}% score from distance`,
    look: { build: 'lean', skin: '#8d5a3b', hair: '#1c1210', hairStyle: 'twists', acc: 'headphones', bag: 'messenger', sex: 'm' },
    outfits: [
      { name: 'Dispatch Teal', top: '#1fb3b0', top2: '#ffc46b', legs: '#2b2440', shoes: '#f4efe6', acc: '#ff4f7b' },
      { name: 'Night Shift', top: '#3b2a6e', top2: '#3ee6f0', legs: '#191526', shoes: '#ff4f7b', acc: '#3ee6f0' },
      { name: 'Sodium Lamp', top: '#ff9a3c', top2: '#2a1540', legs: '#3d3550', shoes: '#ffffff', acc: '#2a1540' },
    ],
  },
  {
    id: 'mina', name: 'Mina Park', role: 'Route planner', color: '#ffc46b', perkKind: 'magnet',
    bio: 'Hears a Spark drop from three blocks away.',
    unlock: { cells: 1500 }, perk: (l) => 10 + 10 * l, perkText: (l) => `Magnet lasts +${10 + 10 * l}% longer`,
    look: { build: 'slim', skin: '#f1c9a5', hair: '#16121c', hairStyle: 'bob', acc: 'bigphones', bag: 'none', sex: 'f' },
    outfits: [
      { name: 'Raincoat', top: '#ffc23d', top2: '#2a1540', legs: '#26304d', shoes: '#ff4f7b', acc: '#ff4f7b' },
      { name: 'Mint Chip', top: '#7fe0b8', top2: '#ffffff', legs: '#2c2a3a', shoes: '#ffffff', acc: '#2c2a3a' },
      { name: 'Ultraviolet', top: '#8a4dff', top2: '#ffc46b', legs: '#1a1430', shoes: '#ffc46b', acc: '#ffc46b' },
    ],
  },
  {
    id: 'tomas', name: 'Tomas Okafor', role: 'Heavy-parcel specialist', color: '#ff9a3c', perkKind: 'shield',
    bio: 'Built like a delivery van. Gentle like a cat.',
    unlock: { cells: 7000 }, perk: (l) => 10 + 10 * l,
    perkText: (l) => `Shield lasts +${10 + 10 * l}% longer${l >= 5 ? ', blocks 2 hits' : ''}`,
    look: { build: 'broad', skin: '#4a2c1d', hair: '#120c0a', hairStyle: 'shaved', beard: true, acc: 'beanie', bag: 'backpack', sex: 'm' },
    outfits: [
      { name: 'Hi-Vis', top: '#ff7a2e', top2: '#e8ff5a', legs: '#2f3445', shoes: '#ffc46b', acc: '#2f3445' },
      { name: 'Forest', top: '#2f7a55', top2: '#ffc46b', legs: '#2b2233', shoes: '#ffffff', acc: '#ffc46b' },
      { name: 'Cobalt', top: '#2a5ad8', top2: '#ffffff', legs: '#1c1a2a', shoes: '#ff4f7b', acc: '#ff4f7b' },
    ],
  },
  {
    id: 'esme', name: 'Esme Duarte', role: 'Rooftop shortcut queen', color: '#ff4f7b', perkKind: 'x2',
    bio: 'Turns every shortcut into a show.',
    unlock: { gems: 30 }, perk: (l) => 10 + 10 * l, perkText: (l) => `2x Score lasts +${10 + 10 * l}% longer`,
    look: { build: 'slim', skin: '#c68e62', hair: '#b4321c', hairStyle: 'puff', acc: 'scarf', bag: 'hip', sex: 'f' },
    outfits: [
      { name: 'Hot Sauce', top: '#ff4f7b', top2: '#ffc46b', legs: '#1f1a33', shoes: '#ffffff', acc: '#ffc46b' },
      { name: 'Denim', top: '#3c6fb4', top2: '#ff9a3c', legs: '#2a2f4a', shoes: '#ff9a3c', acc: '#ff9a3c' },
      { name: 'Midnight', top: '#1d1a2e', top2: '#ff4f7b', legs: '#3a2850', shoes: '#ff4f7b', acc: '#ff4f7b' },
    ],
  },
  {
    id: 'noor', name: 'Noor Haddad', role: 'Parkour courier', color: '#b58cff', perkKind: 'jump',
    bio: 'Takes the stairs. All of them. At once.',
    unlock: { cells: 6000, level: 4 }, perk: (l) => 6 + 4 * l, perkText: (l) => `Jumps ${6 + 4 * l}% higher and floatier`,
    look: { build: 'slim', skin: '#d9a77c', hair: '#2a1a12', hairStyle: 'wrap', acc: 'none', bag: 'sling', sex: 'f' },
    outfits: [
      { name: 'Lavender', top: '#f2efe8', top2: '#b58cff', legs: '#2d2342', shoes: '#b58cff', acc: '#b58cff' },
      { name: 'Coral Run', top: '#ff7f6b', top2: '#fff1dc', legs: '#2a2238', shoes: '#fff1dc', acc: '#3ee6f0' },
      { name: 'Teal Tide', top: '#14837f', top2: '#ffc46b', legs: '#1e2a33', shoes: '#ffc46b', acc: '#ffc46b' },
    ],
  },
  {
    id: 'oskar', name: 'Oskar Lind', role: 'Retired postman, unretired', color: '#7fe0b8', perkKind: 'gems',
    bio: 'Forty years on the same route. Knows where the Gems hide.',
    unlock: { gems: 45, level: 6 }, perk: (l) => 0.5 + 0.5 * l, perkText: (l) => `${0.5 + 0.5 * l}% of Sparks turn into Gems`,
    look: { build: 'lean', skin: '#f0c8b0', hair: '#d8d4cc', hairStyle: 'short', beard: true, acc: 'flatcap', glasses: true, bag: 'satchel', sex: 'm' },
    outfits: [
      { name: 'Postal Blue', top: '#3b5ba8', top2: '#ff4f7b', legs: '#2c2c3c', shoes: '#5a3a26', acc: '#7a5a3a' },
      { name: 'Cardigan', top: '#c0673a', top2: '#fff1dc', legs: '#3a3346', shoes: '#2a2230', acc: '#3a3346' },
      { name: 'Sunday Best', top: '#2f6f5a', top2: '#ffc46b', legs: '#24202e', shoes: '#ffc46b', acc: '#ffc46b' },
    ],
  },
  {
    id: 'juno', name: 'Juno Achebe', role: 'Night-bus driver, off the clock', color: '#ff8a4c', perkKind: 'close',
    bio: 'Knows every gap in traffic by heart. Loves a close call.',
    unlock: { pass: 30 }, perk: (l) => 2 + l, perkText: (l) => `Every near-miss pays +${2 + l} Sparks`,
    look: { build: 'lean', skin: '#6b4430', hair: '#1a1014', hairStyle: 'twists', acc: 'none', glasses: true, bag: 'satchel', sex: 'f' },
    outfits: [
      { name: 'Route 9', top: '#ff8a4c', top2: '#fff1dc', legs: '#262036', shoes: '#3ee6f0', acc: '#3ee6f0' },
      { name: 'Last Bus', top: '#2b2a5c', top2: '#ffc46b', legs: '#17142a', shoes: '#ffc46b', acc: '#ff4f7b' },
      { name: 'Ticket Stub', top: '#fff1dc', top2: '#ff4f7b', legs: '#3b2a4e', shoes: '#ff4f7b', acc: '#ffc46b' },
    ],
  },
];
/** Vex, the rival courier who races you in Rival Dash (not playable; his own model in crew.glb). */
export const RIVAL = {
  id: 'vex', name: 'Vex', color: '#c8ff4a',
  look: { build: 'lean', skin: '#a8764f', hair: '#140d12', hairStyle: 'shaved', acc: 'scarf', glasses: true, bag: 'sling', sex: 'm' },
  outfits: [{ name: 'Crosstown', top: '#1b1824', top2: '#c8ff4a', legs: '#2a2638', shoes: '#c8ff4a', acc: '#c8ff4a' }],
};
export const RIVAL_GEMS = 1;
export const RIVAL_SPARKS = 150;
/** v2 robot id -> v3 courier id, so owned/upgraded characters carry over. */
export const CHAR_MAP = { volt: 'rio', bit: 'mina', moss: 'tomas', ember: 'esme', nimbus: 'noor', orbit: 'oskar' };
export const OUTFIT_PRICE = [0, 8, 15]; // Gems per outfit index
export const STARTER = 'rio';
export const CHAR_COST = [400, 900, 1800, 3200]; // index = current level - 1
export const charUpgradeCost = (level) => (level >= MAX_CHAR_LEVEL ? null : CHAR_COST[level - 1]);
export const charById = (id) => CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];

/** Account level: XP needed to go from `level` to level + 1. */
export const xpForLevel = (level) => 250 + 150 * (level - 1);
/** Apply gained XP; returns the new level/xp and how many levels were gained. */
export function addXp(level, xp, gained) {
  let l = level;
  let x = xp + gained;
  let ups = 0;
  while (x >= xpForLevel(l) && l < 99) {
    x -= xpForLevel(l);
    l++;
    ups++;
  }
  return { level: l, xp: x, ups };
}
/** XP for a finished run. */
export const runXp = (meters, cells, deliveries = 0) => Math.floor(meters / 10) + cells + 60 * deliveries;

/** Score multiplier: mission tier is the base, account level adds +2% per level, booster +1. */
export const scoreMultiplier = (tier, level, booster) => (Math.min(MAX_TIER, tier) + (booster ? 1 : 0)) * (1 + 0.02 * (level - 1));

/**
 * Missions. `per: 'run'` = must happen inside a single run (best run counts),
 * otherwise progress accumulates across runs.
 */
export const MISSION_TYPES = {
  cells: { text: (n) => `Collect ${n} Sparks`, base: 150, step: 60, per: 'total' },
  meters: { text: (n) => `Run ${n} m in one run`, base: 600, step: 180, per: 'run' },
  jumps: { text: (n) => `Jump ${n} times`, base: 25, step: 10, per: 'total' },
  gates: { text: (n) => `Roll under ${n} gates`, base: 6, step: 3, per: 'total' },
  stage: { text: (n) => `Reach stage ${n}`, base: 2, step: 0.5, per: 'run' },
  powers: { text: (n) => `Grab ${n} power-ups`, base: 3, step: 1, per: 'total' },
  score: { text: (n) => `Score ${n} in one run`, base: 1500, step: 900, per: 'run' },
  lanes: { text: (n) => `Switch lanes ${n} times`, base: 40, step: 15, per: 'total' },
};

/** The deterministic set of 3 missions for a tier. */
export function missionSet(tier) {
  const rnd = mulberry32(9001 + tier * 7919);
  const keys = Object.keys(MISSION_TYPES);
  const picked = [];
  while (picked.length < 3) {
    const k = keys[Math.floor(rnd() * keys.length)];
    if (!picked.includes(k)) picked.push(k);
  }
  return picked.map((type, i) => {
    const m = MISSION_TYPES[type];
    const raw = m.base + m.step * (tier - 1) * (0.8 + 0.4 * rnd());
    const target = type === 'stage' ? Math.min(12, Math.floor(raw)) : roundNice(raw);
    const reward = i === 2 ? { gems: 1 + Math.floor(tier / 4) } : { cells: 150 + 50 * tier };
    return { type, target, text: m.text(target), per: m.per, reward, xp: 60 + 20 * tier };
  });
}
function roundNice(v) {
  const step = v >= 1000 ? 100 : v >= 100 ? 10 : 1;
  return Math.max(step, Math.round(v / step) * step);
}

/** 7-day streak calendar. */
export const DAILY = [
  { cells: 200 }, { cells: 350 }, { gems: 1 }, { item: 'scooter' }, { item: 'headstart' }, { cells: 1000 }, { gems: 5 },
];
/** Local calendar day key (YYYY-MM-DD). */
export const dayKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
/** Whole local days between two day keys. */
export function daysBetween(a, b) {
  const pa = a.split('-').map(Number);
  const pb = b.split('-').map(Number);
  if (pa.length !== 3 || pb.length !== 3 || pa.some(isNaN) || pb.some(isNaN)) return Infinity;
  return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 864e5);
}
/**
 * Daily reward state for today: which calendar slot (0..6) is up and whether it can be claimed.
 * @param {{last: string, streak: number}} daily streak = days claimed in the current cycle
 */
export function dailyStatus(daily, today) {
  if (!daily.last) return { claimable: true, slot: 0 };
  const gap = daysBetween(daily.last, today);
  if (gap <= 0) return { claimable: false, slot: (daily.streak - 1 + 7) % 7 };
  if (gap === 1) return { claimable: true, slot: daily.streak % 7 };
  return { claimable: true, slot: 0 }; // missed a day: streak restarts
}

// ---------- combo ----------
/** Seconds without a new trick before the chain drops. */
export const COMBO_WINDOW = 3;
/** Score multiplier for a chain of n tricks: +0.25 every 3 tricks, capped at x3. */
export const comboMult = (n) => 1 + Math.min(8, Math.floor(n / 3)) * 0.25;
/** Popup word when the chain reaches n (null when nothing to shout). */
export const comboWord = (n) => (n === 3 ? 'NICE' : n === 6 ? 'GREAT' : n >= 10 && n % 5 === 0 ? 'INSANE' : null);
/**
 * Register one trick at time t. Pure: returns the next state.
 * @param {{n: number, last: number}} c
 */
export function comboAdd(c, t) {
  const n = t - c.last <= COMBO_WINDOW ? c.n + 1 : 1;
  return { n, last: t };
}
/** Chain length still alive at time t (0 once the window ran out). */
export const comboLive = (c, t) => (t - c.last <= COMBO_WINDOW ? c.n : 0);

// ---------- daily word ----------
export const WORDS = [
  'ROUTE', 'SPARK', 'BLOCK', 'DUSKY', 'STORM', 'FROST', 'LIGHT', 'SPEED', 'DRIFT', 'STAMP', 'CREWS', 'VOLTS', 'LANES',
  'ALLEY', 'PLAZA', 'RIDER', 'SWIFT', 'CARGO', 'BRAVE', 'QUICK', 'NIGHT', 'PULSE', 'HONKS', 'BOOST', 'TRAIL',
];
export const WORD_GEMS = 3; // v5: 5 -> 3, the word hunt was most of a casual player's Gems
/** The 5-letter word for a local day key; every player gets the same word that day. */
export function wordOfDay(day) {
  let h = 2166136261;
  for (const ch of day) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return WORDS[h % WORDS.length];
}

// ---------- achievements ----------
/** Lifetime stats the save tracks (all integers). */
export const STAT_KEYS = ['runs', 'meters', 'bestMeters', 'sparks', 'gems', 'jumps', 'rolls', 'bestCombo', 'escapes', 'caught', 'scooters', 'words', 'stage', 'near', 'shook', 'pieces', 'rivals', 'deliveries', 'perfect', 'abilities', 'pcombos'];
export const ACHIEVEMENTS = [
  { id: 'first', name: 'First Shift', desc: 'Finish a run', stat: 'runs', target: 1, gems: 1 },
  { id: 'regular', name: 'Night Owl', desc: 'Finish 25 runs', stat: 'runs', target: 25, gems: 3 },
  { id: 'longhaul', name: 'Long Haul', desc: 'Run 10,000 m in total', stat: 'meters', target: 10000, gems: 3 },
  { id: 'crosstown', name: 'Cross-Town', desc: 'Run 2,000 m in one go', stat: 'bestMeters', target: 2000, gems: 3 },
  { id: 'pockets', name: 'Deep Pockets', desc: 'Collect 5,000 Sparks', stat: 'sparks', target: 5000, gems: 3 },
  { id: 'hopper', name: 'Curb Hopper', desc: 'Jump 500 times', stat: 'jumps', target: 500, gems: 2 },
  { id: 'tuck', name: 'Tuck and Roll', desc: 'Roll 200 times', stat: 'rolls', target: 200, gems: 2 },
  { id: 'onfire', name: 'On Fire', desc: 'Chain a 10-trick combo', stat: 'bestCombo', target: 10, gems: 3 },
  { id: 'untouch', name: 'Untouchable', desc: 'Chain a 25-trick combo', stat: 'bestCombo', target: 25, gems: 5 },
  { id: 'shook', name: 'Shook Clank', desc: 'Lose Clank 10 times after he closes in', stat: 'escapes', target: 10, gems: 3 },
  { id: 'swept', name: 'Swept Up', desc: 'Get caught by Clank. It happens.', stat: 'caught', target: 1, gems: 1 },
  { id: 'kickit', name: 'Kick It', desc: 'Ride the Kick Scooter 5 times', stat: 'scooters', target: 5, gems: 2 },
  { id: 'words', name: 'Wordsmith', desc: 'Spell 3 daily words', stat: 'words', target: 3, gems: 5 },
  { id: 'skyway', name: 'Skyway Bound', desc: 'Reach the Cosmic Skyway', stat: 'stage', target: 5, gems: 5 },
  { id: 'crew', name: 'Full Crew', desc: 'Recruit six couriers', stat: 'crew', target: 6, gems: 10 },
  // v6
  { id: 'signed', name: 'Signed For', desc: 'Deliver your first parcel', stat: 'deliveries', target: 1, gems: 1 },
  { id: 'express', name: 'Express Courier', desc: 'Deliver 25 parcels', stat: 'deliveries', target: 25, gems: 4 },
  { id: 'scratch', name: 'Not a Scratch', desc: 'Make 10 perfect deliveries', stat: 'perfect', target: 10, gems: 4 },
  { id: 'showtime', name: 'Showtime', desc: 'Use your courier ability 40 times', stat: 'abilities', target: 40, gems: 3 },
  { id: 'couple', name: 'Power Couple', desc: 'Trigger 10 power-up combos', stat: 'pcombos', target: 10, gems: 3 },
];

// ---------- v5: Route Pass ----------
/** 30 tiers earned with XP from runs, jobs and weekly challenges. All rewards are free. */
export const PASS_TIERS = 30;
/** XP to go from tier t-1 to tier t. */
export const passXp = (t) => 500 + 40 * (t - 1);
/** Route Pass XP for one run: rewards how you ran (near-misses, Clank escapes, set pieces), not just grinding Sparks. */
export const passRunXp = (s) => 50 + Math.floor((s.meters || 0) / 40) + 6 * (s.near || 0) + 25 * (s.shook || 0) + 40 * (s.pieces || 0) + 30 * (s.deliveries || 0) + 4 * (s.abilities || 0);
/**
 * Reward on reaching each tier (index 0 = tier 1). Kinds: cells, gems, item, skin (scooter
 * skin index), outfit [courier id, outfit index], char (a courier joins the crew).
 */
export const PASS_REWARDS = [
  { cells: 300 }, { gems: 2 }, { cells: 400 }, { item: 'headstart' }, { gems: 3 },
  { skin: 1 }, { cells: 600 }, { outfit: ['rio', 1] }, { item: 'scooter' }, { gems: 4 },
  { cells: 800 }, { item: 'revive' }, { cells: 900 }, { skin: 2 }, { gems: 5 },
  { outfit: ['mina', 1] }, { cells: 1100 }, { item: 'booster' }, { cells: 1200 }, { gems: 6 },
  { item: 'mystery' }, { skin: 3 }, { cells: 1500 }, { outfit: ['tomas', 1] }, { gems: 8 },
  { item: 'headstart' }, { cells: 2000 }, { item: 'scooter' }, { cells: 2500 }, { char: 'juno', gems: 10 },
];
/** Tier reached with `xp` total pass XP, plus progress into the next tier. */
export function passTier(xp) {
  let t = 0;
  let left = xp;
  while (t < PASS_TIERS && left >= passXp(t + 1)) {
    left -= passXp(t + 1);
    t++;
  }
  return { tier: t, into: t < PASS_TIERS ? left : 0, need: t < PASS_TIERS ? passXp(t + 1) : 0 };
}

/** Kick Scooter skins (index 0 is the stock deck; 1-3 come from the Route Pass). */
export const SKINS = [
  { name: 'Dispatch Pink', deck: '#ff4f7b', trim: '#3ee6f0', grip: '#26122f' },
  { name: 'Sodium Lamp', deck: '#ffc46b', trim: '#ff4f7b', grip: '#2a1540' },
  { name: 'Frostbite', deck: '#9fe8ff', trim: '#fff1dc', grip: '#20344f' },
  { name: 'Foundry Ember', deck: '#ff5a2a', trim: '#ffd84a', grip: '#1c1430' },
];

// ---------- v5: weekly challenges ----------
/** Local week key: the Monday of the week (YYYY-MM-DD). */
export function weekKey(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dayKey(d);
}
/** per 'run' = best single run counts; otherwise progress adds up over the week. */
export const WEEKLY_TYPES = {
  near: { text: (n) => `Pull off ${n} near-misses`, lo: 20, hi: 40, per: 'total' },
  shook: { text: (n) => `Shake off ${n} Clank attacks`, lo: 6, hi: 12, per: 'total' },
  pieces: { text: (n) => `Clear ${n} set pieces`, lo: 4, hi: 9, per: 'total' },
  meters: { text: (n) => `Run ${n.toLocaleString('en-US')} m this week`, lo: 15000, hi: 30000, per: 'total' },
  cells: { text: (n) => `Collect ${n.toLocaleString('en-US')} Sparks this week`, lo: 2500, hi: 5000, per: 'total' },
  rivals: { text: (n) => `Beat Vex ${n} times`, lo: 2, hi: 4, per: 'total' },
  combo: { text: (n) => `Chain a ${n}-trick combo`, lo: 10, hi: 18, per: 'run' },
  stage: { text: (n) => `Reach stage ${n} in one run`, lo: 3, hi: 4, per: 'run' },
  // v6
  deliveries: { text: (n) => `Deliver ${n} parcels`, lo: 5, hi: 10, per: 'total' },
  abilities: { text: (n) => `Use your courier ability ${n} times`, lo: 8, hi: 15, per: 'total' },
  pcombos: { text: (n) => `Trigger ${n} power-up combos`, lo: 3, hi: 6, per: 'total' },
};
/** The 5 challenges of a week; everyone gets the same set for the same week. */
export function weeklySet(week) {
  let h = 2166136261;
  for (const ch of `wk${week}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const rnd = mulberry32(h);
  const keys = Object.keys(WEEKLY_TYPES);
  const picked = [];
  while (picked.length < 5) {
    const k = keys[Math.floor(rnd() * keys.length)];
    if (!picked.includes(k)) picked.push(k);
  }
  return picked.map((type, i) => {
    const w = WEEKLY_TYPES[type];
    const raw = w.lo + (w.hi - w.lo) * rnd();
    const target = type === 'stage' ? Math.round(raw) : roundNice(raw);
    const reward = i === 4 ? { gems: 3 } : { cells: 400 + 100 * Math.floor(rnd() * 5) };
    return { type, target, text: w.text(target), per: w.per, reward, xp: 350 };
  });
}
