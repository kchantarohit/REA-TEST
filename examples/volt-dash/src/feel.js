// v5 game-feel rules (pure, no DOM, so node can self-check them):
//  - the tunable "Feel" values and their ranges (saved in their own localStorage key),
//  - the jump arc: fast rise, a short hang near the apex, a faster fall,
//  - coyote time (jump a moment after running off a ledge or pod top),
//  - a small fixed-size input buffer, so a swipe made just before landing still fires.

export const FEEL_KEY = 'voltdash.feel.v1';

/** Defaults and slider ranges. `speed` scales every run speed (and row spacing with it). */
export const FEEL = {
  speed: { def: 1, min: 0.85, max: 1.2, step: 0.01, label: 'Run speed', unit: 'x' },
  gravity: { def: 66, min: 40, max: 95, step: 1, label: 'Gravity', unit: '' },
  jump: { def: 1.6, min: 1.2, max: 2.1, step: 0.05, label: 'Jump height', unit: 'm' },
  lane: { def: 0.1, min: 0.07, max: 0.16, step: 0.005, label: 'Lane change', unit: 's' },
  swipe: { def: 22, min: 12, max: 48, step: 1, label: 'Swipe distance', unit: 'px' },
  cam: { def: 3.55, min: 2.6, max: 5, step: 0.05, label: 'Camera height', unit: 'm' },
};
export const feelDefaults = () => Object.fromEntries(Object.entries(FEEL).map(([k, f]) => [k, f.def]));

/** Clamp anything read back into a valid feel object. */
export function sanitizeFeel(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = feelDefaults();
  for (const [k, f] of Object.entries(FEEL)) {
    const v = r[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(f.min, Math.min(f.max, v));
  }
  return out;
}

/** @param {Pick<Storage,'getItem'|'setItem'>|null} storage */
export function openFeel(storage) {
  let data = feelDefaults();
  try {
    const raw = storage?.getItem(FEEL_KEY);
    if (raw) data = sanitizeFeel(JSON.parse(raw));
  } catch {
    /* corrupt or blocked: defaults */
  }
  return {
    get data() {
      return data;
    },
    set(k, v) {
      if (!(k in FEEL)) return;
      data = sanitizeFeel({ ...data, [k]: Number(v) });
      this.persist();
    },
    reset() {
      data = feelDefaults();
      this.persist();
    },
    persist() {
      try {
        storage?.setItem(FEEL_KEY, JSON.stringify(data));
      } catch {
        /* not saved */
      }
    },
  };
}

// ---------- jump arc ----------
export const HANG_V = 3.2; // |vy| below this counts as the apex
export const HANG_G = 0.5; // gravity scale while hanging at the apex
export const FALL_G = 1.5; // gravity scale while falling
export const SLAM_V = -40; // swipe down in the air: slam straight down
export const COYOTE = 0.08;
export const BUFFER = 0.12;

/** Effective gravity for the current vertical speed. */
export const gravityAt = (vy, g) => (vy > HANG_V ? g : vy > -HANG_V ? g * HANG_G : g * FALL_G);

/** Simulate a jump from the ground: apex height and air time (fixed 1/240 s steps). */
export function jumpArc(v0, g) {
  let y = 0;
  let vy = v0;
  let t = 0;
  let apex = 0;
  const h = 1 / 240;
  do {
    vy -= gravityAt(vy, g) * h;
    y += vy * h;
    t += h;
    apex = Math.max(apex, y);
  } while (y > 0 && t < 5);
  return { apex, air: t };
}

/** Launch speed that peaks at `height` with this gravity curve (bisection, a few dozen sims). */
export function launchSpeed(height, g) {
  let lo = 1;
  let hi = 40;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (jumpArc(mid, g).apex < height) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Jump allowed now? Grounded, or within the coyote window after leaving a surface without jumping. */
export const canJump = (grounded, sinceGround, jumpedSince) => grounded || (!jumpedSince && sinceGround <= COYOTE);

// ---------- input buffer ----------
/**
 * A fixed-size buffer of recent actions (no allocation per push). Each sim step main.js calls
 * `drain(t, tryFn)`: entries older than `windowSec` expire; tryFn(action) returns true when it
 * could act, which consumes the entry. Unconsumed entries wait for the next step.
 */
export function createActionBuffer(windowSec = BUFFER, size = 4) {
  const act = new Array(size).fill('');
  const at = new Float64Array(size);
  let n = 0;
  return {
    get size() {
      return n;
    },
    push(a, t) {
      if (n === size) {
        for (let i = 1; i < size; i++) {
          act[i - 1] = act[i];
          at[i - 1] = at[i];
        }
        n--;
      }
      act[n] = a;
      at[n] = t;
      n++;
    },
    /** @param {number} t @param {(a: string) => boolean} tryFn */
    drain(t, tryFn) {
      let w = 0;
      for (let i = 0; i < n; i++) {
        const a = act[i];
        if (t - at[i] > windowSec) continue; // expired
        if (tryFn(a)) continue; // consumed
        act[w] = a;
        at[w] = at[i];
        w++;
      }
      n = w;
    },
    clear() {
      n = 0;
    },
  };
}
