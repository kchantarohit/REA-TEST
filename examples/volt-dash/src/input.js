// Swipe + keyboard input. Swipes are decided on touchmove once the finger passes the swipe
// distance (the Feel panel can change it), so the action fires mid-gesture instead of on
// release. One gesture fires one action (one swipe = one lane); a quick short flick still counts on release.

// v6: a two-finger tap (both fingers down within TWO_TAP s, the first one not yet swiping)
// fires 'ability' and swallows both fingers, so it never turns into a swipe.

/** @typedef {'left'|'right'|'up'|'down'|'pause'|'confirm'|'ability'} Action */

const SWIPE_PX = 22;
export const TWO_TAP = 0.25;
/** @type {Record<string, Action>} */
const KEYS = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'up',
  KeyW: 'up',
  Space: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  Escape: 'pause',
  KeyP: 'pause',
  Enter: 'confirm',
  KeyE: 'ability',
  KeyQ: 'ability',
};

/**
 * @param {HTMLElement} surface element that receives swipes (the game canvas)
 * @param {(a: Action) => void} onAction
 * @param {() => number} [threshold] swipe distance in CSS px
 */
export function createInput(surface, onAction, threshold = () => SWIPE_PX) {
  let id = null;
  let sx = 0;
  let sy = 0;
  let t0 = 0;
  let fired = 0;
  let firstMoved = 0; // how far the first finger travelled (a resting thumb, not a swipe)
  const dirOf = (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
  const find = (list) => {
    for (const t of list) if (t.identifier === id) return t;
    return null;
  };

  surface.addEventListener(
    'touchstart',
    (e) => {
      e.preventDefault();
      const t = e.changedTouches[0]; // newest finger wins, so alternating thumbs work
      if (e.touches.length === 2 && id !== null && !fired && firstMoved < 12 && (e.timeStamp - t0) / 1000 <= TWO_TAP) {
        fired = 1; // swallow both fingers: no swipe from this gesture
        id = t.identifier;
        sx = t.clientX;
        sy = t.clientY;
        onAction('ability');
        fired = 99;
        return;
      }
      firstMoved = 0;
      id = t.identifier;
      sx = t.clientX;
      sy = t.clientY;
      t0 = e.timeStamp;
      fired = 0;
    },
    { passive: false },
  );
  surface.addEventListener(
    'touchmove',
    (e) => {
      e.preventDefault();
      const t = find(e.changedTouches);
      if (!t || fired) return;
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;
      firstMoved = Math.max(firstMoved, Math.abs(dx), Math.abs(dy));
      const px = threshold();
      if (Math.abs(dx) < px && Math.abs(dy) < px) return;
      fired++;
      onAction(dirOf(dx, dy));
    },
    { passive: false },
  );
  const end = (e) => {
    const t = find(e.changedTouches);
    if (!t) {
      if (fired === 99 && e.touches.length === 0) id = null;
      return;
    }
    // a short, fast flick that ended before reaching the distance still counts
    const dx = t.clientX - sx;
    const dy = t.clientY - sy;
    if (!fired && e.type === 'touchend' && e.timeStamp - t0 < 220 && Math.max(Math.abs(dx), Math.abs(dy)) >= threshold() * 0.55) onAction(dirOf(dx, dy));
    id = null;
  };
  surface.addEventListener('touchend', end);
  surface.addEventListener('touchcancel', end);

  if (typeof window === 'undefined') return; // node self-check drives a fake surface
  window.addEventListener('keydown', (e) => {
    const a = KEYS[e.code];
    if (!a || e.repeat) return;
    const onButton = e.target instanceof Element && e.target.closest('button');
    if (onButton && (e.code === 'Enter' || e.code === 'Space')) return; // let focused buttons activate
    e.preventDefault();
    onAction(a);
  });
}
