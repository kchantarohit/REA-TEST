// v5 Chase 2.0: Clank's telegraphed attacks (pure rules, no DOM / three.js, so node can
// self-check that every attack is survivable).
//   sweep  his gutter brushes sweep one or two lanes at your heels: be in another lane (or in
//          the air) when they hit
//   smash  he rams a debris pile and a crate tumbles into your lane ahead: jump it or dodge
//   surge  he floors it for SURGE_TIME s: one stumble in that window and he catches you
// Every attack has a WARN s telegraph (siren, red lane highlight, rumble). Attacks are planned
// by track distance well ahead, so the generator can keep their stretch free of obstacles.
import { LANES, LANE_W, stageAt, stageCap } from './track.js';

export const ATTACK = {
  WARN: 1.5, // telegraph before the hit (s)
  MIN_WARN: 1.2, // never less, at any speed or frame rate (self-checked)
  SURGE_TIME: 4,
  CRATE_LEAD: 1.6, // the crate lands this many seconds of running ahead of you
  REACT: 0.35, // human reaction time the survivability check allows for
  CARRY: 0.72, // v6: interval scale while carrying a delivery
  BONUS: (stage) => 30 + 10 * Math.min(stage, 10), // "Shook Clank!" Sparks
};
/** @typedef {'sweep'|'smash'|'surge'} AttackKind */
/**
 * @typedef {{kind: AttackKind, sHit: number, quiet: [number, number]|null, two: boolean, gentle: boolean}} AttackPlan
 *   quiet: the stretch the generator keeps free of obstacles (sweep and smash only).
 */

/** Seconds between attacks: ~40-45 s in stage 1 down to ~25-30 s from stage 5 on. */
export const attackInterval = (stage, r) => {
  const k = Math.min(1, (stage - 1) / 4);
  return 40 - 15 * k + 5 * r;
};

/** Which attacks a stage can throw (surge needs a feel for the stumble rule first). */
export const attackKinds = (stage) => (stage <= 1 ? ['sweep', 'smash'] : ['sweep', 'smash', 'surge']);

/**
 * Plan the next attack so its hit lands at least `minAhead` metres down the road (the
 * generator works ~165 m ahead, so the quiet stretch is requested before those rows exist).
 * @param {{d: number, stage: number, rnd: () => number, speedMul?: number, avoid?: {from: number, to: number}[],
 *   kind?: AttackKind, sHit?: number, gentle?: boolean, minAhead?: number, often?: boolean}} o
 * @returns {AttackPlan}
 */
export function planAttack(o) {
  const { d, stage, rnd, speedMul = 1, avoid = [], gentle = false, minAhead = 320, often = false } = o;
  const cap = stageCap(stage) * speedMul;
  // v6: while a parcel is on your back he attacks a bit more often (CARRY x the interval)
  let sHit = o.sHit ?? Math.max(d + minAhead, d + attackInterval(stage, rnd()) * (often ? ATTACK.CARRY : 1) * cap * 0.85);
  // never inside a set piece: slide past it
  for (let i = 0; i < 4; i++) {
    const hit = avoid.find((w) => sHit > w.from - 2 * cap && sHit < w.to + cap);
    if (!hit) break;
    sHit = hit.to + cap * (2 + rnd() * 2);
  }
  const kinds = attackKinds(stageAt(sHit));
  const kind = o.kind ?? kinds[Math.floor(rnd() * kinds.length)];
  const two = !gentle && kind === 'sweep' && stageAt(sHit) >= 2 && rnd() < 0.5;
  return { kind, sHit, quiet: quietZone(kind, sHit, stageAt(sHit), speedMul), two, gentle };
}

/** Road stretch an attack needs clear, measured at the stage cap so it covers any slower speed. */
export function quietZone(kind, sHit, stage, speedMul = 1) {
  const cap = stageCap(stage) * speedMul;
  if (kind === 'sweep') return [sHit - ATTACK.WARN * cap * 1.1 - 20, sHit + 25];
  if (kind === 'smash') return [sHit - ATTACK.WARN * cap * 1.1 - 20, sHit + ATTACK.CRATE_LEAD * cap * 1.2 + 30];
  return null; // a surge runs over the normal (always passable) rows
}

/** Has the telegraph started? (distance based, so slow-mo or frame rate never shortens it) */
export const warnStarts = (plan, d, speed) => plan.sHit - d <= ATTACK.WARN * speed;

/**
 * Lanes a sweep hits, decided when the telegraph starts: always the runner's lane, plus a
 * neighbour on a "two lane" sweep. At least one lane always stays safe.
 */
export function sweepLanes(playerLane, two, r) {
  if (!two) return [playerLane];
  const n = playerLane === 0 ? 1 : playerLane === LANES - 1 ? LANES - 2 : r < 0.5 ? playerLane - 1 : playerLane + 1;
  return [playerLane, n].sort();
}
/** Lanes a sweep leaves safe. */
export const safeLanes = (hit) => [0, 1, 2].filter((l) => !hit.includes(l));

/** Lane changes needed to reach the nearest safe lane. */
export const stepsToSafety = (playerLane, hit) => Math.min(...safeLanes(hit).map((l) => Math.abs(l - playerLane)));

/** Is a runner at lateral x (and height y) inside a sweep that covers `lanes`? */
export function sweptAt(lanes, x, y) {
  if (y > 1.0) return false; // jumped clear over the brushes
  return lanes.some((l) => Math.abs(x - (l - 1) * LANE_W) < LANE_W / 2 - 0.15);
}

/**
 * Survivability for the self-check: with `warn` seconds of telegraph and lane changes of
 * `laneTime`, can a runner who reacts after ATTACK.REACT reach safety?
 */
export function survivable(kind, { warn, laneTime, playerLane = 1, lanes = [playerLane], crateLead = ATTACK.CRATE_LEAD, jumpAir = 0.5 }) {
  if (warn < ATTACK.MIN_WARN) return false;
  if (kind === 'sweep') {
    if (safeLanes(lanes).length < 1) return false;
    return ATTACK.REACT + stepsToSafety(playerLane, lanes) * laneTime <= warn;
  }
  if (kind === 'smash') {
    // the crate's lane is known for warn + crateLead seconds; one lane change or one jump clears it
    return ATTACK.REACT + Math.min(laneTime, jumpAir * 0.5) <= warn + crateLead;
  }
  return true; // surge: rows are always passable; it only punishes a stumble
}
