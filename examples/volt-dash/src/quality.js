// Graphics tiers (pure, no DOM, so node can self-check them).
//   low     pixel ratio 1, no post-processing, no ink outlines, ~25% particles, no far skyline
//   medium  pixel ratio <= 1.5, outlines on, ~70% particles, no post-processing (60 fps target on mid-range)
//   high    pixel ratio <= 2, outlines, all particles, bloom + per-stage colour grade
export const TIERS = {
  low: { ratio: 1, post: false, ink: false, fx: 0.25 },
  medium: { ratio: 1.5, post: false, ink: true, fx: 0.7 },
  high: { ratio: 2, post: true, ink: true, fx: 1 },
};
export const QUALITY_IDS = /** @type {const} */ (['low', 'medium', 'high']);

/** Normalise a saved value; '' means "not chosen yet" (auto-detect on boot). */
export const normQuality = (q) => (QUALITY_IDS.includes(q) ? q : '');

const WEAK_GPU = /mali-4|mali-t[3-7]|adreno \(tm\) [2-4]\d\d|adreno [2-4]\d\d|powervr sgx|powervr rogue g6|videocore|swiftshader|llvmpipe|software/i;
const STRONG_GPU = /adreno \(tm\) (6[4-9]\d|7\d\d|8\d\d)|adreno (6[4-9]\d|7\d\d|8\d\d)|mali-g(7[1-9]|7\d\d|9\d\d)|immortalis|apple|nvidia|geforce|radeon|intel\(r\) (iris|arc)/i;

/**
 * Pick a default tier from what the WebView tells us. Conservative: unknown phones get Medium.
 * @param {{gpu?: string, dpr?: number, cores?: number, memory?: number, maxTexture?: number}} info
 * @returns {'low'|'medium'|'high'}
 */
export function detectQuality(info) {
  const gpu = info.gpu || '';
  const cores = info.cores || 4;
  const mem = info.memory || 4; // navigator.deviceMemory (GB), often missing
  const maxTex = info.maxTexture || 4096;
  if (WEAK_GPU.test(gpu) || maxTex < 4096 || mem <= 2 || cores <= 2) return 'low';
  if (STRONG_GPU.test(gpu) && cores >= 6 && mem >= 4) return 'high';
  return 'medium';
}

/** Device pixel ratio actually used for a tier. */
export const pixelRatio = (tier, dpr) => Math.max(1, Math.min(dpr || 1, (TIERS[tier] || TIERS.medium).ratio));
