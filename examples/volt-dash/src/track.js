// Pure track rules for Volt Dash: lane geometry, stages and their speed caps, the
// seeded row generator, and the time/distance behaviour of moving obstacles. No DOM
// or three.js here, so node can self-check it (scripts/selfcheck.mjs).
// v5: faster start and a smoother ramp, longer stages that open with a set piece
// (setpieces.js), quiet stretches the Clank attacks ask for, and the scripted first run.
import { OPENING, PIECES, compilePiece, pieceLength, stagePieces } from './setpieces.js';

export const LANES = 3;
export const LANE_W = 2.2;
export const LANE_TIME = 0.1; // seconds for one lane-change tween (default; the Feel panel can change it)
export const POD_H = 2.5;
export const POD_LEN = 8;
export const RAMP_LEN = 6;
export const BARRIER_H = 0.8;
export const BARRIER_D = 0.4;
export const GATE_BOTTOM = 1.15; // underside of the overhead gate bar
export const GATE_D = 0.4;
export const CELL_Y = 0.75;
export const START_S = 55; // first row, measured from where the run starts
export const MIN_GAP_TIME = 0.6; // guaranteed seconds between rows at the stage speed cap
export const POWER_KINDS = ['magnet', 'spring', 'shield', 'x2', 'hyper', 'zip', 'kite', 'stomp', 'drone', 'parcel'];
/** v6 road spawn weights ('parcel' = the road Mystery Parcel; 'zip' = a hook at a cable anchor). */
export const POWER_WEIGHTS = { magnet: 3, spring: 1.6, shield: 2.6, x2: 2.6, hyper: 1.8, zip: 3.6, kite: 2, stomp: 1.8, drone: 2, parcel: 2.8 };
export const POWER_FIRST = 150; // first power-up slot, metres into a run (v5: 240)
export const POWER_EVERY = [150, 120]; // then every 150-270 m of road outside set pieces (v5: 380-700)
// v6 zipline: the hook sits at the cable anchor; the rider hangs with their feet at ZIP_Y.
export const ZIP_Y = 3.0;
export const CABLE_Y = 4.75;
export const ZIP_SECS = 5;
/** Road kept empty after a cable ends, so the drop always lands on clear asphalt. */
export const zipLanding = (s1, cap) => [s1 - 6, s1 + 1.3 * cap + 12];
// v6 glide / zip landings and the ability path look this far ahead (seconds at speed).
export const LAND_SECS = 0.9;
export const LETTER_FIRST = 260; // first daily-word letter slot, metres into a run
export const LETTER_EVERY = 360; // then one about every 360-560 m

// Hero physics shared with main.js so the self-check can prove gaps are jumpable.
// (defaults; feel.js shapes the arc: fast rise, short hang at the apex, faster fall)
export const GRAVITY = 66;
export const JUMP_H = 1.6;
export const HALF_D = 0.35; // hero half depth along the track

// Stages: every STAGE_LEN metres the theme changes, the speed cap rises and a new
// obstacle joins the mix. After the 5th theme it loops with the difficulty still rising.
export const STAGE_LEN = 1300;
export const THEMES = 5;
export const STAGE_NAMES = ['Neon City', 'Sunset Canyon', 'Frost Line', 'Storm Foundry', 'Cosmic Skyway'];
export const STAGE_COLORS = ['#45f3ff', '#ff9a3c', '#9fe8ff', '#ff3b30', '#c058ff'];
export const SPEED_MIN = 19; // v4 started at 14: the first 10 s felt slow
export const SPEED_MAX = 46;
export const ACCEL = 0.32; // u/s^2 while below the stage cap
export const BREATHER = 50; // empty metres after each stage boundary (banner + camera sweep)
// Clank's barrier smash throws a crate into a lane ahead: jump it or dodge it.
export const CRATE_H = 1.0;
export const CRATE_LEN = 1.3;

// Stage 2: boulder that rolls towards the hero and reaches its row exactly when the hero does.
export const ROLLER_LEN = 2.1;
export const ROLLER_H = 2.1;
export const ROLLER_RATIO = 0.35; // extra closing speed as a fraction of the hero's
export const ROLLER_SHOW = 120; // appears this far ahead of its row
// Stage 3: sliding pod that drifts one lane sideways, telegraphed by a flashing arrow.
export const SLIDER_LEN = 4.5;
export const SLIDER_H = 2.3;
export const TELEGRAPH = 75; // arrow starts flashing this far ahead
export const DRIFT_START = 36;
export const DRIFT_END = 24; // fully in its new lane while still this far ahead
// Stage 4: laser gate that toggles on a distance rhythm (steady speed => steady beat).
export const LASER_D = 0.3;
export const LASER_PERIOD = 36;
// Stage 5: missing road segment that has to be jumped.
export const GAP_LEN = 3.2;

/**
 * @typedef {'barrier'|'gate'|'pod'|'roller'|'slider'|'laser'|'gap'|'crate'} ObstacleKind
 * @typedef {{kind: ObstacleKind, lane: number, s: number, len: number, ramp: boolean, to?: number, phase?: number}} Obstacle
 *   s/len are the track interval it occupies when the hero reaches it (for a ramped pod
 *   that includes the ramp). Sliders start in `lane` and end in `to`; lasers use `phase`.
 * @typedef {{lane: number, s: number, y: number}} CellSpec
 * @typedef {'magnet'|'spring'|'shield'|'x2'|'hyper'} PowerKind
 * @typedef {{kind: PowerKind, lane: number, s: number, y: number}} PowerSpec
 * @typedef {{s: number, end: number, nextS: number, stage: number, safeLane: number, slots: string[],
 *   obstacles: Obstacle[], cells: CellSpec[], power: PowerSpec|null, gem: CellSpec|null, letter: CellSpec|null,
 *   piece?: {id: string, index: number, count: number, chained: boolean}, events?: {type: string, s: number, id?: string}[], quiet?: boolean,
 *   zip?: {lane: number, s0: number, s1: number}, parcel?: CellSpec, drop?: {lane: number, s: number}}} Row
 *   v6: zip = an overhead cable (its hook is row.power), parcel = a delivery parcel, drop = the drop-off door.
 *   `letter` is a slot for a daily-word token; entities only fill it while today's word still needs letters.
 */

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (t) => t * t * (3 - 2 * t);

export const laneX = (lane) => (lane - 1) * LANE_W;
export const stageAt = (s) => Math.max(1, Math.floor(s / STAGE_LEN) + 1);
export const stageStart = (stage) => (stage - 1) * STAGE_LEN;
export const themeOf = (stage) => (stage - 1) % THEMES;
export const stageName = (stage) => STAGE_NAMES[themeOf(stage)];
export const stageCap = (stage) => (stage <= 5 ? 24 + 3.5 * (stage - 1) : Math.min(SPEED_MAX, 38 + 1.5 * (stage - 5)));
export const accelerate = (speed, dt, stage) => Math.min(stageCap(stage), Math.max(SPEED_MIN, speed + ACCEL * dt));
/** Speed to start a run at when it begins in `stage` (debug ?stage=N). */
export const entrySpeed = (stage) => (stage <= 1 ? SPEED_MIN : stageCap(stage - 1));

/** Small deterministic PRNG so a seed reproduces a whole run. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Track position where a pod's solid body starts (after its ramp, if any). */
export const podFront = (ob) => (ob.ramp ? ob.s + RAMP_LEN : ob.s);

/** Height of a pod's ramp/top at track position p, or -Infinity if p is not over it. */
export function podSurface(ob, p) {
  if (ob.kind !== 'pod') return -Infinity;
  const front = podFront(ob);
  if (p >= front && p <= ob.s + ob.len) return POD_H;
  if (ob.ramp && p >= ob.s && p < front) return (POD_H * (p - ob.s)) / RAMP_LEN;
  return -Infinity;
}

/** Roller front edge when the hero is at d: it closes in faster than the road and meets the hero at its row. */
export const rollerS = (ob, d) => ob.s + ROLLER_RATIO * (ob.s - d);
/** 0 -> still in its start lane, 1 -> fully in `to`. */
export const sliderProgress = (ob, d) => clamp01((DRIFT_START - (ob.s - d)) / (DRIFT_START - DRIFT_END));
export const sliderX = (ob, d) => laneX(ob.lane) + (laneX(ob.to ?? ob.lane) - laneX(ob.lane)) * smooth(sliderProgress(ob, d));
/** Laser state when the hero is at d. phase 0.25 = on when reached, 0.75 = off when reached. */
export function laserOn(ob, d) {
  const u = ((((ob.s - d) / LASER_PERIOD + (ob.phase ?? 0.25)) % 1) + 1) % 1;
  return u < 0.5;
}
/** Lane an obstacle occupies at the moment the hero reaches its row. */
export const meetLane = (ob) => (ob.kind === 'slider' ? ob.to ?? ob.lane : ob.lane);
/** Does this obstacle make its meet lane impassable (no jump/roll/ramp gets past it)? */
export const blocksAtMeet = (ob) =>
  (ob.kind === 'pod' && !ob.ramp) || ob.kind === 'roller' || ob.kind === 'slider' || (ob.kind === 'laser' && laserOn(ob, ob.s));
/** Lanes the hero can get through when it reaches the row. */
export const passableLanes = (obstacles) => [0, 1, 2].filter((l) => !obstacles.some((o) => meetLane(o) === l && blocksAtMeet(o)));

// ---------- v6: landing and path helpers (pure) ----------
/** Track interval an obstacle occupies when the hero is at d (rollers move). */
export const obstacleSpan = (o, d) => (o.kind === 'roller' ? [rollerS(o, d), rollerS(o, d) + o.len] : [o.s, o.s + o.len]);
/** Is `lane` free of anything you could hit over [from, to] (track positions), with the hero at d? */
export function laneClear(obstacles, lane, from, to, d = from) {
  return !obstacles.some((o) => {
    if (o.kind === 'slider' ? o.lane !== lane && o.to !== lane : o.lane !== lane) return false;
    const [a, b] = obstacleSpan(o, d);
    return b > from && a < to;
  });
}
/**
 * Lane to drop into after a glide or a zipline: the current lane when it is clear for the next
 * `ahead` metres, else the nearest clear lane, else -1 (the caller keeps the rider up a moment longer).
 */
export function landingLane(obstacles, d, lane, ahead) {
  const order = [lane, lane - 1, lane + 1, lane - 2, lane + 2].filter((l) => l >= 0 && l < LANES);
  for (const l of order) if (laneClear(obstacles, l, d - 1, d + ahead, d)) return l;
  return -1;
}
/**
 * Mina's Shortcut: the lane to be in at each upcoming row (track position of its first obstacle).
 * Prefers staying put, then the nearest passable lane, and never needs more than one lane change
 * per row (passable lanes can always be reached lane by lane).
 * @returns {{s: number, lane: number}[]}
 */
export function safePath(obstacles, d, fromLane, horizon) {
  const rows = new Map();
  for (const o of obstacles) {
    if (o.s < d + 2 || o.s > d + horizon) continue;
    const key = Math.round(o.s);
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push(o);
  }
  const out = [];
  let lane = fromLane;
  for (const key of [...rows.keys()].sort((a, b) => a - b)) {
    const open = passableLanes(rows.get(key));
    const clean = open.filter((l) => !rows.get(key).some((o) => meetLane(o) === l));
    const pick = (list) => list.sort((a, b) => Math.abs(a - lane) - Math.abs(b - lane))[0];
    lane = clean.includes(lane) ? lane : clean.length ? pick(clean) : open.includes(lane) ? lane : pick(open);
    out.push({ s: key, lane });
  }
  return out;
}

function weighted(rnd, table) {
  let total = 0;
  for (const k in table) total += table[k];
  let r = rnd() * total;
  for (const k in table) {
    if (table[k] <= 0) continue;
    r -= table[k];
    if (r < 0) return k;
  }
  return Object.keys(table).find((k) => table[k] > 0);
}

/** Nominal set-piece windows [from, to] for a stage (attacks are scheduled around them). */
export function pieceWindows(stage, speedMul = 1) {
  const cap = stageCap(stage) * speedMul;
  return stagePieces(stage).map((p) => {
    const from = stageStart(stage) + p.into;
    return { id: p.id, from, to: from + pieceLength(PIECES[p.id], cap) + 90 };
  });
}

/**
 * @param {number} seed
 * @param {{speedMul?: number, opening?: boolean, pieces?: boolean, first?: string}} [opts]
 *   first: debug/screens only, start the run with this set piece.
 *   speedMul scales the speed caps the spacing is measured at (the Feel panel's run speed);
 *   opening = the scripted first run; pieces = false turns set pieces off (v4-style stream).
 */
export function createGenerator(seed, opts = {}) {
  const { speedMul = 1, opening = false, pieces = true, first = '' } = opts;
  const cap = (stage) => stageCap(stage) * speedMul;
  const rnd = mulberry32(seed);
  /** @type {Row[]} */
  const queue = []; // compiled set-piece rows waiting to be emitted
  const done = new Set(); // set pieces already emitted ("stage:id")
  /** @type {[number, number][]} */
  const quiet = []; // stretches Clank's attacks keep free of obstacles
  let openingLeft = opening;
  let firstLeft = !!first;
  let index = 0;
  const { zipSecs = ZIP_SECS } = opts;
  let powerIn = POWER_FIRST; // track distance until a power-up may appear
  let powerS = 0;
  let zipEnd = -Infinity; // landing end of the last cable (no zip, parcel or drop-off before it)
  let parcelAt = Infinity; // v6 delivery requests from main.js: place in the first plain row past these
  let dropAt = Infinity;
  let dropBusy = false; // a drop-off is requested or still ahead: no new cable until it is placed
  let letterIn = LETTER_FIRST; // track distance until a daily-word letter slot
  const reserved = [-Infinity, -Infinity, -Infinity]; // lane stays empty until s passes this (roller path)

  function slotFor(stage, level, safe) {
    const has = (n) => stage >= n;
    const intro = (n) => (stage === n ? 1.7 : 1); // a stage's new obstacle shows up more in that stage
    if (safe) {
      if (rnd() < Math.max(0.18, 0.6 - 0.08 * level)) return 'none';
      return weighted(rnd, {
        barrier: 3, gate: 3, podRamp: 2,
        gap: has(5) ? 3 * intro(5) : 0,
        laserOpen: has(4) ? 1.5 * intro(4) : 0,
      });
    }
    if (rnd() < Math.max(0.12, 0.5 - 0.07 * level)) return 'none';
    return weighted(rnd, {
      pod: 4, barrier: 2, gate: 2, podRamp: 1,
      roller: has(2) ? 2.2 * intro(2) : 0,
      slider: has(3) ? 2 * intro(3) : 0,
      laser: has(4) ? 2.2 * intro(4) : 0,
      gap: has(5) ? 2 * intro(5) : 0,
    });
  }

  const api = {
    /**
     * Build the row starting at track position s; the stage comes from s itself.
     * @param {number} s
     * @returns {Row}
     */
    next(s) {
      if (openingLeft) {
        openingLeft = false;
        queue.push(...compilePiece(OPENING, s, 1, cap(1), MIN_GAP_TIME + 0.15));
      }
      if (firstLeft) {
        firstLeft = false;
        if (PIECES[first]) queue.push(...compilePiece(PIECES[first], s, stageAt(s), cap(stageAt(s)), MIN_GAP_TIME + 0.15));
      }
      if (!queue.length && pieces) {
        const st = stageAt(s);
        for (const p of stagePieces(st)) {
          const key = `${st}:${p.id}`;
          if (done.has(key) || s < stageStart(st) + p.into) continue;
          done.add(key);
          if (opening && st === 1) continue; // the first run already had its Rooftop Run
          queue.push(...compilePiece(PIECES[p.id], s, st, cap(st), MIN_GAP_TIME + 0.15));
          break;
        }
      }
      if (queue.length) {
        const row = queue.shift();
        index++;
        // v6: set pieces carry power-ups too, in a lane the piece leaves empty (never the rival's lane)
        powerIn -= row.s - powerS;
        powerS = row.s;
        const pc = PIECES[row.piece?.id];
        if (powerIn <= 0 && pc && pc.rival == null && !pc.beat && row.s >= zipEnd) {
          const lanes = [0, 1, 2].filter((l) => row.slots[l] === '.' && !row.obstacles.some((o) => o.lane === l) && !row.cells.some((c) => c.lane === l));
          if (lanes.length) {
            const kind = weighted(rnd, { ...POWER_WEIGHTS, zip: 0 });
            row.power = { kind, lane: lanes[Math.floor(rnd() * lanes.length)], s: row.s + RAMP_LEN + 2, y: 1.0 };
            powerIn = POWER_EVERY[0] + rnd() * POWER_EVERY[1];
          }
        }
        return row;
      }
      const row = randomRow(s);
      if (quiet.some(([a, b]) => row.s < b && row.end > a)) {
        // keep the Sparks on the road, drop everything you could hit
        row.obstacles = [];
        row.slots = ['none', 'none', 'none'];
        row.cells = row.cells.filter((c) => c.y < 1.2);
        row.quiet = true;
      }
      return row;
    },
    /** v6: put a delivery parcel in the first plain row at or after s. */
    parcel(s) {
      parcelAt = s;
    },
    /** v6: put the drop-off door in the first plain row at or after s (never under a cable). */
    dropoff(s) {
      dropAt = s;
      dropBusy = true;
    },
    /** v6: cancel a pending parcel / drop-off request. */
    cancelDelivery() {
      parcelAt = Infinity;
      dropAt = Infinity;
      dropBusy = false;
    },
    /** Keep [from, to] free of obstacles (rows not generated yet). */
    quiet(from, to) {
      quiet.push([from, to]);
      while (quiet.length > 8) quiet.shift();
    },
  };
  return api;

  /** @param {number} s @returns {Row} */
  function randomRow(s) {
    {
      const stage = stageAt(s);
      const into = s - stageStart(stage);
      const level = stage - 1 + 0.8 * clamp01(into / STAGE_LEN);
      // v6: the drop-off door gets a clean row of its own (and never sits under a cable)
      const drop = s >= dropAt && s >= zipEnd;
      const breather = (stage > 1 && into < BREATHER) || drop;
      // The safe lane is chosen first and only ever gets a passable slot.
      const safeLane = Math.floor(rnd() * LANES);
      /** @type {string[]} */
      let slots;
      if (breather) {
        slots = ['none', 'none', 'none'];
      } else if (index > 1 && rnd() < Math.min(0.13, 0.04 + 0.015 * level)) {
        const k = stage >= 5 ? weighted(rnd, { barrier: 1, gate: 1, gap: 1 }) : rnd() < 0.5 ? 'barrier' : 'gate';
        slots = [k, k, k]; // full-width wall: everyone jumps or rolls
      } else {
        slots = [0, 1, 2].map((l) => slotFor(stage, level, l === safeLane));
        if (index < 2) {
          // Warm-up rows: at most one simple obstacle, never in the safe lane.
          let kept = false;
          slots = slots.map((k, l) => {
            if (l === safeLane || kept || !['pod', 'podRamp', 'barrier', 'gate'].includes(k)) return 'none';
            kept = true;
            return k === 'pod' ? 'podRamp' : k;
          });
        }
      }
      for (let l = 0; l < LANES; l++) if (reserved[l] > s) slots[l] = 'none';

      // A slider needs an empty, non-safe neighbour lane to drift into.
      /** @type {(number|undefined)[]} */
      const slideTo = [];
      slots.forEach((k, a) => {
        if (k !== 'slider') return;
        // Clearing a non-safe neighbour only ever removes obstacles, so passability is unaffected.
        const options = [a - 1, a + 1].filter((b) => b >= 0 && b < LANES && b !== safeLane && reserved[b] <= s && slots[b] !== 'slider' && slots[b] !== 'slideTarget');
        if (!options.length) {
          slots[a] = 'pod';
          return;
        }
        const b = options[Math.floor(rnd() * options.length)];
        slideTo[a] = b;
        slots[b] = 'slideTarget';
      });

      const front = s + RAMP_LEN; // every body/bar front in a row lines up here
      /** @type {Obstacle[]} */
      const obstacles = [];
      const add = (kind, lane, at, len, extra = {}) => obstacles.push({ kind, lane, s: at, len, ramp: false, ...extra });
      slots.forEach((k, lane) => {
        if (k === 'barrier') add('barrier', lane, front, BARRIER_D);
        else if (k === 'gate') add('gate', lane, front, GATE_D);
        else if (k === 'pod') add('pod', lane, front, POD_LEN);
        else if (k === 'podRamp') add('pod', lane, s, RAMP_LEN + POD_LEN, { ramp: true });
        else if (k === 'roller') {
          add('roller', lane, front, ROLLER_LEN);
          reserved[lane] = front + ROLLER_RATIO * ROLLER_SHOW + ROLLER_LEN + 2;
        } else if (k === 'slider') add('slider', lane, front, SLIDER_LEN, { to: slideTo[lane] });
        else if (k === 'laser') add('laser', lane, front, LASER_D, { phase: rnd() < 0.3 ? 0.75 : 0.25 });
        else if (k === 'laserOpen') add('laser', lane, front, LASER_D, { phase: 0.75 });
        else if (k === 'gap') add('gap', lane, front, GAP_LEN);
      });
      const end = Math.max(front + 1, ...obstacles.map((o) => o.s + o.len));

      /** @type {CellSpec[]} */
      const cells = [];
      const cellLanes = new Set();
      const line = (lane, from, to, y, skip = null) => {
        for (let p = from; p <= to + 1e-6; p += 2.4) {
          if (skip && p > skip[0] && p < skip[1]) continue;
          cells.push({ lane, s: p, y });
        }
        cellLanes.add(lane);
      };
      const arc = (lane, mid) => {
        for (let i = -2; i <= 2; i++) cells.push({ lane, s: mid + i * 2.2, y: CELL_Y + 1.35 * (1 - (i / 2) ** 2) });
        cellLanes.add(lane);
      };
      if (rnd() < 0.8) {
        const k = slots[safeLane];
        if (k === 'none') line(safeLane, front - 5, front + 7, CELL_Y);
        else if (k === 'gate') line(safeLane, front - 4.8, front + 4.8, 0.55);
        else if (k === 'barrier') arc(safeLane, front + BARRIER_D / 2);
        else if (k === 'gap') arc(safeLane, front + GAP_LEN / 2);
        else if (k === 'laserOpen') line(safeLane, front - 5, front + 7, CELL_Y, [front - 1.2, front + LASER_D + 1.2]);
        else {
          const ramp = obstacles.find((o) => o.lane === safeLane);
          for (let p = s + 1.2; p <= front + POD_LEN - 0.6; p += 2.4) {
            cells.push({ lane: safeLane, s: p, y: podSurface(ramp, p) + CELL_Y });
          }
          cellLanes.add(safeLane);
        }
      }
      slots.forEach((k, lane) => {
        if (lane === safeLane || cellLanes.has(lane)) return;
        if (k === 'none' && rnd() < 0.25) line(lane, front - 2, front + 8, CELL_Y);
        else if (k === 'pod' && rnd() < 0.2) line(lane, front + 1, front + POD_LEN - 1, POD_H + CELL_Y); // spring-boots bonus
      });

      // Free = no obstacle in this row, no pickups, and no roller from an earlier row rolling down it.
      const free = () => [0, 1, 2].filter((l) => slots[l] === 'none' && !cellLanes.has(l) && reserved[l] <= s);
      // v6: a power-up or parcel that is due may take an empty lane's Spark line (v5 waited for a lane with none, so
      // power-ups were rare); a letter or gem lane, the drop-off lane and roller paths stay untouched
      const held = new Set(); // lanes a parcel / letter already owns in this row
      const roomy = () => {
        const f = free();
        if (f.length) return f;
        const open = [0, 1, 2].filter((l) => slots[l] === 'none' && reserved[l] <= s && !held.has(l) && !(drop && l === safeLane));
        if (!open.length) return [];
        const l = open[Math.floor(rnd() * open.length)];
        for (let i = cells.length - 1; i >= 0; i--) if (cells[i].lane === l) cells.splice(i, 1);
        cellLanes.delete(l);
        return [l];
      };
      /** @type {{lane: number, s: number}|undefined} */
      let dropSpec;
      if (drop) {
        const lane = safeLane;
        dropSpec = { lane, s: front };
        line(lane, front - 12, front - 2, CELL_Y); // a Spark line leads into the door
        dropAt = Infinity;
        dropBusy = false;
      }
      /** @type {CellSpec|undefined} */
      let parcel;
      if (s >= parcelAt && s >= zipEnd && !drop && roomy().length) {
        const lanes = free();
        parcel = { lane: lanes[Math.floor(rnd() * lanes.length)], s: front + 2, y: 1.05 };
        cellLanes.add(parcel.lane);
        held.add(parcel.lane);
        parcelAt = Infinity;
      }
      /** @type {PowerSpec|null} */
      let power = null;
      /** @type {{lane: number, s0: number, s1: number}|undefined} */
      let zip;
      powerIn -= s - powerS; // v6: road distance, set pieces included (v5 skipped them, so power-ups were rare)
      powerS = s;
      if (powerIn <= 0 && s >= zipEnd && !drop && !(stage > 1 && into < BREATHER) && roomy().length) {
        const lanes = free();
        let kind = /** @type {PowerKind} */ (weighted(rnd, POWER_WEIGHTS));
        const lane = lanes[Math.floor(rnd() * lanes.length)];
        if (kind === 'zip') {
          // a cable from this row's anchor, ~zipSecs at the stage cap, landing on a quiet stretch
          const s0 = front + 2;
          const s1 = s0 + zipSecs * cap(stage);
          const land = zipLanding(s1, cap(stage));
          const near = (st) => pieceWindows(st, speedMul).some((w) => land[1] > w.from - 40 && s0 < w.to);
          if (dropBusy || parcel || parcelAt < land[1] || stageAt(land[1]) > stage + 1 || near(stage) || near(stage + 1) || (opening && s < 900)) kind = 'magnet';
          else {
            zip = { lane, s0, s1 };
            zipEnd = land[1];
            quiet.push(land);
            while (quiet.length > 8) quiet.shift();
            for (let p = s0 + 8; p <= s1 - 4; p += 2.4) cells.push({ lane, s: p, y: ZIP_Y + 0.8 }); // the Spark river along the cable
          }
        }
        power = { kind, lane, s: front + 2, y: kind === 'zip' ? 1.25 : 1.0 };
        cellLanes.add(power.lane);
        powerIn = POWER_EVERY[0] + rnd() * POWER_EVERY[1];
      }
      /** @type {CellSpec|null} */
      let gem = null;
      if (index > 3 && rnd() < 0.006 && free().length) {
        const lanes = free();
        gem = { lane: lanes[Math.floor(rnd() * lanes.length)], s: front + 3, y: 1.0 };
        cellLanes.add(gem.lane);
      }
      /** @type {CellSpec|null} */
      let letter = null;
      letterIn -= end - s;
      if (letterIn <= 0 && !breather && free().length) {
        const lanes = free();
        letter = { lane: lanes[Math.floor(rnd() * lanes.length)], s: front + 1, y: 1.1 };
        letterIn = LETTER_EVERY + rnd() * 200;
      }

      // Gap in seconds shrinks as the stage level rises; measured at the stage's speed cap
      // so it never drops under MIN_GAP_TIME at any speed the hero can actually run.
      const gapSec = Math.max(0.72, 1.45 - 0.12 * level) * (0.9 + 0.25 * rnd());
      const gap = cap(stage) * gapSec;
      letterIn -= gap;
      index++;
      const out = { s, end, nextS: end + gap, stage, safeLane, slots, obstacles, cells, power, gem, letter };
      if (zip) out.zip = zip;
      if (parcel) out.parcel = parcel;
      if (dropSpec) out.drop = dropSpec;
      return out;
    }
  }
}
