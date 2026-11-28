// Swipe + keyboard input. Swipes are decided on touchmove once the finger passes the swipe
// distance (the Feel panel can change it), so the action fires mid-gesture instead of on
// release. v5: after a swipe fires, the same finger can fire a second one by travelling the
// distance again (a fast double lane change), and a quick short flick still counts on release.

/** @typedef {'left'|'right'|'up'|'down'|'pause'|'confirm'} Action */

const SWIPE_PX = 22;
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
      if (!t || fired >= 2) return;
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;
      // the second swipe of one gesture needs a little more travel, so a wobble never double-fires
      const px = threshold() * (fired ? 1.4 : 1);
      if (Math.abs(dx) < px && Math.abs(dy) < px) return;
      fired++;
      sx = t.clientX; // re-arm from here
      sy = t.clientY;
      onAction(dirOf(dx, dy));
    },
    { passive: false },
  );
  const end = (e) => {
    const t = find(e.changedTouches);
    if (!t) return;
    // a short, fast flick that ended before reaching the distance still counts
    const dx = t.clientX - sx;
    const dy = t.clientY - sy;
    if (!fired && e.type === 'touchend' && e.timeStamp - t0 < 220 && Math.max(Math.abs(dx), Math.abs(dy)) >= threshold() * 0.55) onAction(dirOf(dx, dy));
    id = null;
  };
  surface.addEventListener('touchend', end);
  surface.addEventListener('touchcancel', end);

  window.addEventListener('keydown', (e) => {
    const a = KEYS[e.code];
    if (!a || e.repeat) return;
    const onButton = e.target instanceof Element && e.target.closest('button');
    if (onButton && (e.code === 'Enter' || e.code === 'Space')) return; // let focused buttons activate
    e.preventDefault();
    onAction(a);
  });
}
