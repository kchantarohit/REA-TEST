// One versioned save object in localStorage. Everything read back is validated, so a
// corrupt or hand-edited save degrades to defaults instead of breaking the game.
// v1 kept separate keys (voltdash.best / voltdash.cells / voltdash.muted); v2 kept one
// object under voltdash.save.v2 with robot character ids; v3 used voltdash.save.v3. Each
// migrates once into v4 and is left in place (an older APK reinstalled still finds its own
// save). v4 only adds the three graphics tiers: a v2/v3 "high" was the old default, not a
// choice, so it is re-detected for the new heavier High; an explicit "low" is kept.
// v5 (voltdash.save.v5) adds the Route Pass, weekly challenges and scooter skins; a v4 save
// migrates as-is (its graphics tier is a real choice). Feel settings live in their own key
// (feel.js), so tuning the controls never touches progress.
// v6 (voltdash.save.v6) adds ability training per courier, first-time tips and the delivery /
// ability / combo stats; a v5 save migrates as-is (new power-ups start at level 1).
import { normQuality } from './quality.js';
import {
  ABILITIES, ABILITY_LEVELS, ACHIEVEMENTS, CHARACTERS, CHAR_MAP, ITEMS, MAX_CHAR_LEVEL, MAX_TIER, MAX_UPGRADE, OUTFIT_PRICE, PASS_TIERS, SKINS, STARTER, STAT_KEYS, UPGRADES,
} from './catalog.js';

export const SAVE_KEY = 'voltdash.save.v6';
export const V5_KEY = 'voltdash.save.v5';
export const V4_KEY = 'voltdash.save.v4';
export const V3_KEY = 'voltdash.save.v3';
export const V2_KEY = 'voltdash.save.v2';
export const SAVE_VERSION = 6;
const V1 = { best: 'voltdash.best', cells: 'voltdash.cells', muted: 'voltdash.muted' };

/** @typedef {ReturnType<typeof defaults>} Save */
export function defaults() {
  return {
    v: SAVE_VERSION,
    best: 0,
    cells: 0, // shown as "Sparks"; the key stays for save compatibility
    gems: 0,
    level: 1,
    xp: 0,
    /** quality: 'low' | 'medium' | 'high', or '' until the first boot auto-detects it */
    /** v6: sfxVol / musicVol are the Settings sliders, 0..100 (80 by default and for migrated saves). */
    settings: { sound: true, music: true, vibe: true, quality: '', sfxVol: 80, musicVol: 80 },
    upgrades: Object.fromEntries(Object.keys(UPGRADES).map((k) => [k, 1])),
    items: Object.fromEntries(Object.keys(ITEMS).map((k) => [k, 0])),
    /** character id -> level (owned when present) */
    chars: { [STARTER]: 1 },
    selected: STARTER,
    /** character id -> {own: owned outfit indices, sel: worn index} */
    outfits: Object.fromEntries(CHARACTERS.map((c) => [c.id, { own: [0], sel: 0 }])),
    loadout: { headstart: true, revive: true, booster: true, scooter: true },
    missions: { tier: 1, progress: [0, 0, 0], claimed: [false, false, false] },
    daily: { last: '', streak: 0 },
    /** Daily word hunt: letters found today, and whether today's reward was claimed. */
    word: { day: '', got: [false, false, false, false, false], claimed: false },
    stats: Object.fromEntries(STAT_KEYS.map((k) => [k, 0])),
    /** unlocked achievement ids */
    ach: /** @type {string[]} */ ([]),
    tutorialDone: false,
    runs: 0,
    /** v5 Route Pass: total pass XP and the highest tier already paid out. */
    pass: { xp: 0, paid: 0 },
    /** v5 weekly challenges: week key (Monday), progress and claims for its five challenges. */
    weekly: { week: '', progress: [0, 0, 0, 0, 0], claimed: [false, false, false, false, false] },
    /** v5 scooter skins: owned indices and the one on the deck. */
    skins: { own: [0], sel: 0 },
    /** v6: ability training per courier (duration and charge-rate levels 1..5). */
    abil: Object.fromEntries(Object.keys(ABILITIES).map((id) => [id, { dur: 1, rate: 1 }])),
    /** v6: one-time tips already shown. */
    tips: { ability: false },
  };
}

const int = (v, min, max, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.floor(v))) : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const BIG = 1e9;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** v2 robot ids become courier ids; v3 ids pass through. */
const mapId = (id) => (typeof id === 'string' ? CHAR_MAP[id] || id : '');

/** Coerce anything (a v2, v3, v4 or v5 object) into a valid v5 Save. */
export function sanitize(raw) {
  const r = obj(raw);
  const d = defaults();
  const st = obj(r.settings);
  const s = {
    ...d,
    best: int(r.best, 0, BIG, 0),
    cells: int(r.cells, 0, BIG, 0),
    gems: int(r.gems, 0, BIG, 0),
    level: int(r.level, 1, 99, 1),
    xp: int(r.xp, 0, BIG, 0),
    settings: {
      sound: bool(st.sound, true),
      music: bool(st.music, true),
      vibe: bool(st.vibe, true),
      quality: normQuality(st.quality),
      sfxVol: int(st.sfxVol, 0, 100, 80),
      musicVol: int(st.musicVol, 0, 100, 80),
    },
    tutorialDone: bool(r.tutorialDone, false),
    runs: int(r.runs, 0, BIG, 0),
  };
  const up = obj(r.upgrades);
  for (const k in s.upgrades) s.upgrades[k] = int(up[k], 1, MAX_UPGRADE, 1);
  const it = obj(r.items);
  for (const k in s.items) s.items[k] = int(it[k], 0, 999, 0);

  const ch = obj(r.chars);
  s.chars = {};
  for (const [k, v] of Object.entries(ch)) {
    const id = mapId(k);
    if (!CHARACTERS.some((c) => c.id === id)) continue;
    const l = int(v, 0, MAX_CHAR_LEVEL, 0);
    if (l > 0) s.chars[id] = Math.max(s.chars[id] || 0, l);
  }
  s.chars[STARTER] = s.chars[STARTER] || 1; // the starter can never be lost
  const sel = mapId(r.selected);
  s.selected = s.chars[sel] ? sel : STARTER;

  const of = obj(r.outfits);
  for (const c of CHARACTERS) {
    const o = obj(of[c.id]);
    const own = Array.isArray(o.own) ? [...new Set(o.own.filter((i) => Number.isInteger(i) && i >= 0 && i < OUTFIT_PRICE.length))] : [];
    if (!own.includes(0)) own.unshift(0);
    own.sort((a, b) => a - b);
    const worn = Number.isInteger(o.sel) ? o.sel : 0;
    s.outfits[c.id] = { own, sel: own.includes(worn) ? worn : 0 };
  }

  const lo = obj(r.loadout);
  for (const k in s.loadout) s.loadout[k] = bool(lo[k], true);
  const m = obj(r.missions);
  const arr = (a, n, f) => Array.from({ length: n }, (_, i) => f(Array.isArray(a) ? a[i] : undefined));
  s.missions = {
    tier: int(m.tier, 1, MAX_TIER, 1),
    progress: arr(m.progress, 3, (v) => int(v, 0, BIG, 0)),
    claimed: arr(m.claimed, 3, (v) => bool(v, false)),
  };
  const dl = obj(r.daily);
  s.daily = { last: typeof dl.last === 'string' && DAY.test(dl.last) ? dl.last : '', streak: int(dl.streak, 0, 7, 0) };
  const w = obj(r.word);
  s.word = {
    day: typeof w.day === 'string' && DAY.test(w.day) ? w.day : '',
    got: arr(w.got, 5, (v) => bool(v, false)),
    claimed: bool(w.claimed, false),
  };
  const sx = obj(r.stats);
  for (const k of STAT_KEYS) s.stats[k] = int(sx[k], 0, BIG, 0);
  s.stats.runs = Math.max(s.stats.runs, s.runs); // v2 saves only had the run counter
  s.ach = Array.isArray(r.ach) ? [...new Set(r.ach.filter((id) => ACHIEVEMENTS.some((a) => a.id === id)))] : [];
  const ps = obj(r.pass);
  s.pass = { xp: int(ps.xp, 0, BIG, 0), paid: int(ps.paid, 0, PASS_TIERS, 0) };
  const wk = obj(r.weekly);
  s.weekly = {
    week: typeof wk.week === 'string' && DAY.test(wk.week) ? wk.week : '',
    progress: arr(wk.progress, 5, (v) => int(v, 0, BIG, 0)),
    claimed: arr(wk.claimed, 5, (v) => bool(v, false)),
  };
  const sk = obj(r.skins);
  const own = Array.isArray(sk.own) ? [...new Set(sk.own.filter((i) => Number.isInteger(i) && i >= 0 && i < SKINS.length))] : [];
  if (!own.includes(0)) own.unshift(0);
  own.sort((a, b) => a - b);
  s.skins = { own, sel: own.includes(sk.sel) ? sk.sel : 0 };
  const ab = obj(r.abil);
  for (const id in s.abil) {
    const a = obj(ab[id]);
    s.abil[id] = { dur: int(a.dur, 1, ABILITY_LEVELS, 1), rate: int(a.rate, 1, ABILITY_LEVELS, 1) };
  }
  s.tips = { ability: bool(obj(r.tips).ability, false) };
  return s;
}

/** Build a v5 save from v1's separate keys, or null when there is no v1 data. */
export function migrateV1(getItem) {
  const read = (k) => {
    try {
      const v = getItem(k);
      return v == null ? undefined : JSON.parse(v);
    } catch {
      return undefined;
    }
  };
  const best = read(V1.best);
  const cells = read(V1.cells);
  const muted = read(V1.muted);
  if (best === undefined && cells === undefined && muted === undefined) return null;
  const s = defaults();
  s.best = int(Number(best), 0, BIG, 0);
  s.cells = int(Number(cells), 0, BIG, 0);
  s.settings.sound = muted !== true;
  s.tutorialDone = s.best > 0; // they already know the controls
  return sanitize(s);
}

/** v2/v3 -> v4: their "high" was the default for everyone, so let v4 auto-detect instead. */
export function migrateLegacy(save) {
  if (save.settings.quality === 'high') save.settings.quality = '';
  return save;
}

/**
 * @param {Pick<Storage, 'getItem'|'setItem'>|null} storage
 * @returns {{data: Save, migrated: ''|'v1'|'v2'|'v3'|'v4'|'v5', persist: () => boolean, reset: () => void}}
 */
export function openSave(storage) {
  const get = (k) => {
    try {
      return storage ? storage.getItem(k) : null;
    } catch {
      return null;
    }
  };
  const parse = (raw) => {
    try {
      return sanitize(JSON.parse(raw));
    } catch {
      return null; // corrupt JSON: fall through rather than crash
    }
  };
  /** @type {Save|null} */
  let data = null;
  /** @type {''|'v1'|'v2'|'v3'|'v4'|'v5'} */
  let migrated = '';
  const raw6 = get(SAVE_KEY);
  const raw5 = raw6 == null ? get(V5_KEY) : null;
  const raw4 = raw6 == null && raw5 == null ? get(V4_KEY) : null;
  const raw3 = raw6 == null && raw5 == null && raw4 == null ? get(V3_KEY) : null;
  const raw2 = raw6 == null && raw5 == null && raw4 == null && raw3 == null ? get(V2_KEY) : null;
  const v5 = raw5 != null ? parse(raw5) : null;
  const v4 = raw4 != null ? parse(raw4) : null;
  const v3 = raw3 != null ? parse(raw3) : null;
  const v2 = raw2 != null ? parse(raw2) : null;
  if (raw6 != null) data = parse(raw6) || defaults();
  else if (v5) {
    data = v5; // v5 -> v6 adds fields only: everything carries
    migrated = 'v5';
  } else if (raw5 != null) {
    data = defaults(); // a corrupt v5 save: start fresh, leave the older saves untouched
  } else if (v4) {
    data = v4; // v4 tiers are the same three: keep the player's choice
    migrated = 'v4';
  } else if (raw4 != null) {
    data = defaults(); // a corrupt v4 save: start fresh, leave the older saves untouched
  } else if (v3) {
    data = migrateLegacy(v3);
    migrated = 'v3';
  } else if (raw3 != null) {
    data = defaults(); // a corrupt v3 save: start fresh but leave it (and any v2) untouched
  } else {
    if (v2) {
      data = migrateLegacy(v2);
      migrated = 'v2';
    } else {
      const v1 = migrateV1(get);
      if (v1) {
        data = v1;
        migrated = 'v1';
      }
    }
  }
  const api = {
    data: data || defaults(),
    migrated,
    persist() {
      try {
        storage?.setItem(SAVE_KEY, JSON.stringify(api.data));
        return true;
      } catch {
        return false; // storage blocked or full: progress just isn't saved
      }
    },
    reset() {
      const q = api.data.settings.quality; // a device property, not progress
      api.data = defaults();
      api.data.settings.quality = q;
      api.data.tutorialDone = true;
      api.persist();
    },
  };
  if (migrated) api.persist();
  return api;
}
