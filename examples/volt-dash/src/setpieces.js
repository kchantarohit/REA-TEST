// v5 set pieces: hand-designed 15-25 s stretches authored as data (pattern lists) and
// compiled into ordinary track rows, so entities.js spawns them like any other row and the
// self-check validates them with the same passability rules. Pure (no DOM / three.js).
//
// A row is [lane0, lane1, lane2, gap] (+ optional {len}). Lane tokens:
//   .  empty            s  Spark line         S  dense Spark river    A  Spark jump arcs
//   b  barrier (+arc)   g  gate (+low line)   p  plain pod            P  ramped pod (+roof Sparks)
//   R  roof: a ramped pod chained 4 m after the previous one; an air-Spark arc spans the gap
//   L  laser, on when you reach it            l  laser, off when you reach it (+Spark line)
//   r  the rival's lane (kept clear)
// gap: seconds to the next row at the stage speed cap, 'c' = roof chain (4 m), or
// 'beat' = laser rows pitched on a multiple of half the laser period, so every gate in the
// alley toggles on the same beat.
import { BARRIER_D, CELL_Y, LASER_D, LASER_PERIOD, POD_H, POD_LEN, RAMP_LEN, podSurface, stageAt } from './track.js';

export const ROOF_GAP = 4;

/** @typedef {{id: string, title: string, sub: string, color: string, rows: any[][], rain?: boolean, rival?: number, slick?: boolean, beat?: boolean}} Piece */
/** @type {Record<string, Piece>} */
export const PIECES = {
  rooftop: {
    id: 'rooftop', title: 'Rooftop Run', sub: 'Up the ramp. Jump the gaps.', color: '#ffc46b',
    rows: [
      ['s', 'P', 's', 'c'],
      ['b', 'R', '.', 'c'],
      ['.', 'R', 'g', 'c'],
      ['s', 'R', 'R', 'c'],
      ['.', '.', 'R', 'c'],
      ['g', '.', 'R', 1.0],
      ['A', 's', '.', 0.8, { len: 22 }],
      ['P', 's', 'b', 'c'],
      ['R', '.', '.', 'c'],
      ['R', 'R', 'g', 'c'],
      ['.', 'R', '.', 'c'],
      ['b', 'R', 's', 1.0],
      ['s', 'A', 's', 0.8, { len: 22 }],
      ['s', 'P', '.', 'c'],
      ['.', 'R', 'b', 'c'],
      ['g', 'R', 'R', 'c'],
      ['.', '.', 'R', 'c'],
      ['s', 'R', 'R', 'c'],
      ['b', 'R', '.', 0.9],
      ['A', 'S', 'A', 1.0, { len: 26 }],
    ],
  },
  laser: {
    id: 'laser', title: 'Laser Alley', sub: 'Ride the beat. Green means go.', color: '#ff4f7b', beat: true,
    rows: [
      ['L', 'l', 'L', 'beat'],
      ['l', 'L', 'L', 'beat'],
      ['L', 'l', 'L', 'beat'],
      ['L', 'L', 'l', 'beat'],
      ['L', 'l', 'L', 'beat'],
      ['L', 'L', 'l', 'beat'],
      ['L', 'l', 'L', 'beat'],
      ['l', 'L', 'L', 'beat'],
      ['l', 'L', 'L', 'beat'],
      ['L', 'l', 'L', 'beat'],
      ['L', 'L', 'l', 'beat'],
      ['L', 'l', 'L', 1.0],
    ],
  },
  slick: {
    id: 'slick', title: 'Slick Street', sub: 'Wet road. Steer early.', color: '#3ee6f0', rain: true, slick: true,
    rows: [
      ['s', 'p', 's', 1.05],
      ['p', 's', 'b', 1.05],
      ['g', 'p', 's', 1.05],
      ['s', 'b', 'p', 1.05],
      ['p', 's', 'p', 1.05],
      ['b', 'p', 's', 1.05],
      ['s', 'p', 'g', 1.05],
      ['p', 'g', 's', 1.05],
      ['s', 'p', 'p', 1.05],
      ['g', 's', 'p', 1.05],
      ['p', 'b', 's', 1.05],
      ['s', 'S', 's', 0.9, { len: 20 }],
    ],
  },
  rival: {
    id: 'rival', title: 'Rival Dash', sub: 'Vex wants your drop. Chain Sparks to pass.', color: '#5be3a1', rival: 0,
    rows: [
      ['r', 'S', 's', 0.45, { len: 22 }],
      ['r', 'b', 'S', 0.45, { len: 22 }],
      ['r', 'S', 'g', 0.45, { len: 22 }],
      ['r', 'g', 'S', 0.45, { len: 22 }],
      ['r', 'S', 'b', 0.45, { len: 22 }],
      ['r', 'S', 's', 0.45, { len: 22 }],
      ['r', 'b', 'S', 0.45, { len: 22 }],
      ['r', 'S', 'g', 0.45, { len: 22 }],
      ['r', 'g', 'S', 0.45, { len: 22 }],
      ['r', 'S', 'b', 0.45, { len: 22 }],
      ['r', 'S', 'S', 0.45, { len: 22 }],
      ['r', 'b', 'S', 0.9, { len: 22 }],
    ],
  },
  rush: {
    id: 'rush', title: 'Spark Rush', sub: 'No traffic. Grab everything.', color: '#ffd84a',
    rows: [
      ['S', '.', 'S', 0.2, { len: 26 }],
      ['.', 'S', '.', 0.2, { len: 26 }],
      ['S', 'A', 'S', 0.2, { len: 26 }],
      ['A', 'S', 'A', 0.2, { len: 26 }],
      ['S', 'S', 'S', 0.2, { len: 26 }],
      ['.', 'A', '.', 0.2, { len: 26 }],
      ['S', '.', 'S', 0.2, { len: 26 }],
      ['A', 'S', 'A', 0.2, { len: 26 }],
      ['S', 'S', 'S', 0.2, { len: 26 }],
      ['.', 'S', '.', 0.2, { len: 26 }],
      ['S', 'A', 'S', 0.2, { len: 26 }],
      ['S', 'S', 'S', 0.2, { len: 26 }],
      ['A', 'S', 'A', 0.2, { len: 26 }],
      ['S', '.', 'S', 0.2, { len: 26 }],
      ['A', 'S', 'A', 0.2, { len: 26 }],
      ['.', 'S', '.', 0.2, { len: 26 }],
      ['S', 'S', 'S', 0.9, { len: 26 }],
    ],
  },
};

/**
 * The scripted first run: within ~30 s a new courier dodges a pod (the tutorial's lane swipe,
 * where a late dodge is a near-miss), hops a barrier wall, slides a gate wall, gets a gentle
 * one-lane Clank sweep on an empty stretch, then a short Rooftop Run.
 */
export const OPENING = {
  id: 'opening', title: 'First shift', sub: '', color: '#ff4f7b',
  rows: [
    ['s', 'p', 's', 1.35],
    ['b', 'b', 'b', 1.35],
    ['g', 'g', 'g', 1.5],
    ['s', 's', 's', 0.25, { len: 46, sweep: 30 }],
    ['s', '.', 's', 0.9, { len: 24 }],
    ['s', 'P', 's', 'c', { title: 'rooftop' }],
    ['.', 'R', '.', 'c'],
    ['b', 'R', '.', 'c'],
    ['.', 'R', 's', 'c'],
    ['s', 'R', 'g', 0.9],
    ['S', 'S', 'S', 1.1, { len: 24 }],
  ],
};

/** Which set pieces a stage holds: an opener after the stage banner, and a mid-stage Spark Rush on odd stages. */
export function stagePieces(stage) {
  const OPENERS = ['rival', 'slick', 'laser', 'rooftop'];
  if (stage === 1) return [{ id: 'rooftop', into: 560 }];
  const list = [{ id: OPENERS[(stage - 2) % OPENERS.length], into: 55 }];
  if (stage % 2 === 1) list.push({ id: 'rush', into: 700 });
  return list;
}

/** Rough length in metres of a piece at speed cap `cap` (for scheduling around it). */
export function pieceLength(piece, cap) {
  let m = 0;
  for (const r of piece.rows) {
    const opt = r[4] || {};
    const len = opt.len ?? (r.slice(0, 3).some((k) => 'pPR'.includes(k)) ? RAMP_LEN + POD_LEN : RAMP_LEN + 1);
    const gap = r[3] === 'c' ? ROOF_GAP : r[3] === 'beat' ? LASER_PERIOD : r[3] * cap;
    m += len + gap;
  }
  return m;
}

/**
 * Compile a piece into rows starting at track position s0.
 * @param {Piece} piece @param {number} s0 @param {number} stage @param {number} cap speed cap (m/s)
 * @param {number} minGap minimum seconds between non-chained rows
 * @returns {import('./track.js').Row[]}
 */
export function compilePiece(piece, s0, stage, cap, minGap) {
  const rows = [];
  let s = s0;
  let prevPods = [null, null, null];
  const halfP = LASER_PERIOD / 2;
  piece.rows.forEach((def, ri) => {
    const [k0, k1, k2, gapTok] = def;
    const opt = def[4] || {};
    const slots = [k0, k1, k2];
    const hasPod = slots.some((k) => 'pPR'.includes(k));
    const front = s + RAMP_LEN;
    const obstacles = [];
    const cells = [];
    const add = (kind, lane, at, len, extra = {}) => obstacles.push({ kind, lane, s: at, len, ramp: false, ...extra });
    const line = (lane, from, to, y, step = 2.4, skip = null) => {
      for (let p = from; p <= to + 1e-6; p += step) {
        if (skip && p > skip[0] && p < skip[1]) continue;
        cells.push({ lane, s: p, y });
      }
    };
    const arc = (lane, mid, base = CELL_Y, up = 1.35) => {
      for (let i = -2; i <= 2; i++) cells.push({ lane, s: mid + i * 2.2, y: base + up * (1 - (i / 2) ** 2) });
    };
    const len = opt.len ?? (hasPod ? RAMP_LEN + POD_LEN : RAMP_LEN + 1);
    const end = s + len;
    const pods = [null, null, null];
    slots.forEach((k, lane) => {
      if (k === 'b') {
        add('barrier', lane, front, BARRIER_D);
        arc(lane, front + BARRIER_D / 2);
      } else if (k === 'g') {
        add('gate', lane, front, 0.4);
        line(lane, front - 4.8, front + 4.8, 0.55);
      } else if (k === 'p') {
        add('pod', lane, front, POD_LEN);
      } else if (k === 'P' || k === 'R') {
        add('pod', lane, s, RAMP_LEN + POD_LEN, { ramp: true });
        pods[lane] = obstacles[obstacles.length - 1];
        for (let p = s + 1.2; p <= s + RAMP_LEN + POD_LEN - 0.6; p += 2.4) cells.push({ lane, s: p, y: podSurface(pods[lane], p) + CELL_Y });
        // a roof chained after another roof in this lane: Sparks arc through the air over the gap
        if (k === 'R' && prevPods[lane]) arc(lane, s - ROOF_GAP / 2, POD_H + CELL_Y, 1.25);
      } else if (k === 'L' || k === 'l') {
        add('laser', lane, front, LASER_D, { phase: k === 'L' ? 0.25 : 0.75 });
        if (k === 'l') line(lane, front - 5, front + 6, CELL_Y, 2.4, [front - 1.2, front + LASER_D + 1.2]);
      } else if (k === 's') {
        line(lane, s + 1, end - 1, CELL_Y);
      } else if (k === 'S') {
        // v6: a two-row river (staggered left/right), so it reads as a river, not a thin line
        for (let p = s + 0.8, i = 0; p <= end - 0.8 + 1e-6; p += 1.7, i++) cells.push({ lane, s: p, y: CELL_Y + (i % 2) * 0.25, dx: i % 2 ? 0.42 : -0.42 });
      } else if (k === 'A') {
        for (let mid = s + 5; mid <= end - 5; mid += 11) arc(lane, mid, CELL_Y, 1.5);
      }
    });
    let gap;
    if (gapTok === 'c') gap = ROOF_GAP;
    else if (gapTok === 'beat') {
      // next row starts on a multiple of half a laser period, so every gate toggles together
      const pitch = Math.ceil((len + minGap * cap * 1.25) / halfP) * halfP;
      gap = s + pitch - end;
    } else gap = (obstacles.length || piece.rows[ri + 1]?.slice(0, 3).some((k) => 'bgpPRLl'.includes(k)) ? Math.max(minGap, gapTok) : gapTok) * cap; // no reaction gap needed between Spark-only rows
    const row = {
      s, end, nextS: end + gap, stage: stageAt(s), safeLane: slots.findIndex((k) => !'pL'.includes(k)), slots,
      obstacles, cells, power: null, gem: null, letter: null,
      piece: { id: piece.id, index: ri, count: piece.rows.length, chained: gapTok === 'c' },
    };
    if (opt.sweep != null) row.events = [{ type: 'sweep', s: s + opt.sweep }];
    if (opt.title) row.events = [...(row.events || []), { type: 'title', id: opt.title, s }];
    rows.push(row);
    prevPods = pods;
    s = row.nextS;
  });
  return rows;
}

/** Is a laser alley locked to the beat? (all gates share s modulo half a period). */
export const beatLocked = (rows) => {
  const lasers = rows.flatMap((r) => r.obstacles.filter((o) => o.kind === 'laser'));
  if (!lasers.length) return true;
  const half = LASER_PERIOD / 2;
  const ref = ((lasers[0].s % half) + half) % half;
  return lasers.every((o) => Math.abs((((o.s % half) + half) % half) - ref) < 1e-6);
};

