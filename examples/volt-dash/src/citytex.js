// v4 painted textures for the city (all procedural canvas, no image files): facade atlas
// (+ its lit-window emissive twin), shopfronts with Volt Dash's own invented shop names,
// vertical blade signs, layered skyline silhouettes per stage, worn asphalt and paving.
// Painted greyscale-ish where the game tints per stage or per instance.
import { CanvasTexture, LinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import { mulberry32 } from './track.js';

const FONT = '"Bricolage", system-ui, sans-serif';
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}
function tex(c, { repeat = false, mips = true } = {}) {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  if (!mips) {
    t.generateMipmaps = false;
    t.minFilter = LinearFilter;
  }
  return t;
}
const rr = (g, x, y, w, h, r) => {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
};

/**
 * Two facade styles side by side (each tile = 12 m x 12 m: 4 bays x 4 floors).
 * Left: punched windows with sills. Right: ribbon office windows with mullions.
 * Returns { map, glow } (glow = lit windows only, for the emissive map).
 */
export function facadeAtlas() {
  const W = 1024;
  const H = 512;
  const [c, g] = canvas(W, H);
  const [e, ge] = canvas(W, H);
  const rnd = mulberry32(42);
  g.fillStyle = '#a49abb';
  g.fillRect(0, 0, W, H);
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, W, H);
  // subtle panel noise
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '40,20,60'},${rnd() * 0.05})`;
    g.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 6, 2 + rnd() * 3);
  }
  const lit = ['#ffd59a', '#ffe9c4', '#ffb86b', '#9ff4ff', '#ff9ad2', '#fff6dc'];
  const bay = 128;
  // style 0: punched windows
  for (let fy = 0; fy < 4; fy++) {
    for (let bx = 0; bx < 4; bx++) {
      const x = bx * bay;
      const y = fy * bay;
      g.fillStyle = 'rgba(40,20,60,.18)';
      g.fillRect(x, y + bay - 10, bay, 4); // floor line
      const wx = x + 26;
      const wy = y + 26;
      const ww = bay - 52;
      const wh = bay - 50;
      g.fillStyle = '#4a3d63';
      rr(g, wx - 5, wy - 5, ww + 10, wh + 10, 6);
      g.fill();
      g.fillStyle = '#2a2140';
      g.fillRect(wx, wy, ww, wh);
      g.fillStyle = '#e8e1f0';
      g.fillRect(wx - 8, wy + wh + 4, ww + 16, 7); // sill
      g.fillStyle = 'rgba(255,255,255,.12)';
      g.fillRect(wx + 4, wy + 4, ww * 0.35, wh - 8); // glass sheen
      if (rnd() < 0.58) {
        const col = lit[(rnd() * lit.length) | 0];
        ge.fillStyle = col;
        ge.globalAlpha = 0.55 + rnd() * 0.45;
        ge.fillRect(wx, wy, ww, wh);
        if (rnd() < 0.4) {
          ge.fillStyle = 'rgba(0,0,0,.55)'; // blinds
          for (let k = 0; k < wh; k += 9) ge.fillRect(wx, wy + k, ww, 3);
        } else if (rnd() < 0.4) {
          ge.fillStyle = 'rgba(0,0,0,.6)'; // a plant or a silhouette
          ge.beginPath();
          ge.arc(wx + ww * (0.3 + rnd() * 0.4), wy + wh, ww * 0.22, Math.PI, 0);
          ge.fill();
        }
        ge.globalAlpha = 1;
      }
    }
  }
  // style 1: ribbon windows
  for (let fy = 0; fy < 4; fy++) {
    const y = fy * bay;
    g.fillStyle = '#2b2442';
    g.fillRect(512, y + 30, 512, bay - 58);
    g.fillStyle = '#efe9f6';
    g.fillRect(512, y + bay - 26, 512, 8);
    for (let k = 0; k < 16; k++) {
      g.fillStyle = '#57497a';
      g.fillRect(512 + k * 32, y + 30, 5, bay - 58);
      if (rnd() < 0.5) {
        ge.fillStyle = lit[(rnd() * lit.length) | 0];
        ge.globalAlpha = 0.45 + rnd() * 0.5;
        ge.fillRect(512 + k * 32 + 5, y + 30, 27, bay - 58);
        ge.globalAlpha = 1;
      }
    }
  }
  return { map: tex(c, { mips: false }), glow: tex(e, { mips: false }) };
}

/** Volt Dash's own invented street-level shops (no real brands). */
export const SHOPS = [
  { name: 'LUMO NOODLES', sign: '#ff4f7b', ink: '#fff1dc', icon: 'bowl' },
  { name: "PIP'S REPAIRS", sign: '#3ee6f0', ink: '#22113a', icon: 'gear' },
  { name: 'OKRA BAKERY', sign: '#ffc46b', ink: '#22113a', icon: 'loaf' },
  { name: 'HALO LAUNDRY', sign: '#9fd8ff', ink: '#22113a', icon: 'drop' },
  { name: 'GINKGO BOOKS', sign: '#5be3a1', ink: '#22113a', icon: 'book' },
  { name: 'TANDEM CYCLES', sign: '#ff9a3c', ink: '#22113a', icon: 'wheel' },
  { name: 'NIGHT OWL DELI', sign: '#b58cff', ink: '#fff1dc', icon: 'moon' },
  { name: 'KITE PHARMACY', sign: '#7ff0b0', ink: '#22113a', icon: 'cross' },
];

/** 4x2 atlas of shopfronts (each cell 256x128 = 8 m x 3.4 m). Returns { map, glow }. */
export function shopAtlas() {
  const CW = 256;
  const CH = 128;
  const [c, g] = canvas(CW * 4, CH * 2);
  const [e, ge] = canvas(CW * 4, CH * 2);
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, CW * 4, CH * 2);
  SHOPS.forEach((s, i) => {
    const x = (i % 4) * CW;
    const y = Math.floor(i / 4) * CH;
    g.fillStyle = '#3a2d52';
    g.fillRect(x, y, CW, CH);
    // sign board
    g.fillStyle = '#22113a';
    g.fillRect(x + 6, y + 6, CW - 12, 30);
    g.fillStyle = s.sign;
    rr(g, x + 10, y + 9, CW - 20, 24, 5);
    g.fill();
    ge.fillStyle = s.sign;
    ge.globalAlpha = 0.85;
    rr(ge, x + 10, y + 9, CW - 20, 24, 5);
    ge.fill();
    ge.globalAlpha = 1;
    g.fillStyle = s.ink;
    ge.fillStyle = s.ink === '#fff1dc' ? '#fff1dc' : '#000';
    for (const ctx of [g, ge]) {
      ctx.font = `800 17px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.name, x + CW / 2 + 10, y + 22);
    }
    // a tiny drawn icon at the sign's left
    g.strokeStyle = s.ink;
    g.lineWidth = 2.5;
    g.lineCap = 'round';
    const ix = x + 26;
    const iy = y + 21;
    g.beginPath();
    if (s.icon === 'bowl') {
      g.arc(ix, iy - 1, 8, 0, Math.PI);
      g.moveTo(ix - 4, iy - 10);
      g.lineTo(ix + 2, iy - 2);
    } else if (s.icon === 'gear' || s.icon === 'wheel') {
      g.arc(ix, iy, 7, 0, Math.PI * 2);
      g.moveTo(ix - 7, iy);
      g.lineTo(ix + 7, iy);
      g.moveTo(ix, iy - 7);
      g.lineTo(ix, iy + 7);
    } else if (s.icon === 'loaf') g.ellipse(ix, iy, 9, 5, 0, 0, Math.PI * 2);
    else if (s.icon === 'drop') {
      g.moveTo(ix, iy - 9);
      g.quadraticCurveTo(ix + 8, iy + 2, ix, iy + 7);
      g.quadraticCurveTo(ix - 8, iy + 2, ix, iy - 9);
    } else if (s.icon === 'book') g.rect(ix - 7, iy - 7, 14, 14);
    else if (s.icon === 'moon') g.arc(ix, iy, 8, 0.6, Math.PI * 1.7);
    else {
      g.moveTo(ix - 7, iy);
      g.lineTo(ix + 7, iy);
      g.moveTo(ix, iy - 7);
      g.lineTo(ix, iy + 7);
    }
    g.stroke();
    // display windows + door
    const wy = y + 44;
    const wh = CH - 52;
    g.fillStyle = '#1d1430';
    g.fillRect(x + 10, wy, CW - 20, wh);
    ge.fillStyle = '#ffd9a6';
    ge.globalAlpha = 0.5;
    ge.fillRect(x + 14, wy + 4, 86, wh - 8);
    ge.fillRect(x + CW - 100, wy + 4, 86, wh - 8);
    ge.globalAlpha = 1;
    g.fillStyle = '#5a4a78';
    g.fillRect(x + 104, wy, 48, wh); // door frame
    g.fillStyle = '#2a2140';
    g.fillRect(x + 110, wy + 6, 36, wh - 6);
    ge.fillStyle = '#ffe9c4';
    ge.globalAlpha = 0.35;
    ge.fillRect(x + 110, wy + 6, 36, wh - 30);
    ge.globalAlpha = 1;
    // window goods: little shapes
    g.fillStyle = s.sign;
    for (let k = 0; k < 4; k++) {
      g.fillRect(x + 20 + k * 20, wy + wh - 18, 12, 12);
      g.fillRect(x + CW - 94 + k * 20, wy + wh - 18 - (k % 2) * 8, 12, 12 + (k % 2) * 8);
    }
    g.fillStyle = 'rgba(255,255,255,.14)';
    g.fillRect(x + 14, wy + 4, 20, wh - 8);
    g.fillRect(x + CW - 100, wy + 4, 20, wh - 8);
  });
  return { map: tex(c, { mips: false }), glow: tex(e, { mips: false }) };
}

/** Vertical neon blade signs: 6 cells of 64x256, generic words only. */
export function bladeAtlas() {
  const words = ['RAMEN', 'HOTEL', 'OPEN', '24 H', 'DINER', 'VOLT'];
  const cols = ['#ff4f7b', '#3ee6f0', '#ffc46b', '#5be3a1', '#b58cff', '#ff9a3c'];
  const [c, g] = canvas(64 * 6, 256);
  words.forEach((w, i) => {
    const x = i * 64;
    g.fillStyle = '#1d1430';
    g.fillRect(x, 0, 64, 256);
    g.strokeStyle = cols[i];
    g.lineWidth = 5;
    rr(g, x + 6, 6, 52, 244, 10);
    g.stroke();
    g.fillStyle = cols[i];
    g.font = `800 34px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const letters = w.split('');
    letters.forEach((ch, k) => g.fillText(ch, x + 32, 30 + (k + 0.5) * (200 / letters.length)));
  });
  return tex(c, { mips: false });
}

/** Skyline silhouette band (alpha), kinds: city | mesa | peaks | spires. 2048x256, tiles twice around. */
export function skylineTexture(kind, seed = 1) {
  const W = 2048;
  const H = 256;
  const [c, g] = canvas(W, H);
  const rnd = mulberry32(seed * 977 + kind.length);
  g.clearRect(0, 0, W, H);
  const body = 'rgba(140,140,150,1)';
  g.fillStyle = body;
  if (kind === 'city' || kind === 'spires') {
    let x = 0;
    while (x < W) {
      const w = kind === 'spires' ? 18 + rnd() * 40 : 40 + rnd() * 110;
      const h = kind === 'spires' ? 60 + rnd() * 190 : 40 + rnd() * 170;
      g.fillStyle = body;
      g.fillRect(x, H - h, w, h);
      if (kind === 'city') {
        if (rnd() < 0.4) g.fillRect(x + w * 0.2, H - h - 18, w * 0.6, 18); // setback
        if (rnd() < 0.35) g.fillRect(x + w * 0.5, H - h - 46, 3, 46); // antenna
        if (rnd() < 0.3) {
          g.fillRect(x + w * 0.15, H - h - 14, 14, 10); // water tank
          g.fillRect(x + w * 0.15 + 2, H - h - 4, 2, 4);
          g.fillRect(x + w * 0.15 + 10, H - h - 4, 2, 4);
        }
        // windows: brighter dots
        g.fillStyle = 'rgba(255,255,255,1)';
        for (let yy = H - h + 10; yy < H - 6; yy += 9) {
          for (let xx = x + 5; xx < x + w - 5; xx += 8) if (rnd() < 0.22) g.fillRect(xx, yy, 3, 3);
        }
      } else {
        g.beginPath(); // spire tip
        g.moveTo(x, H - h);
        g.lineTo(x + w / 2, H - h - 40 - rnd() * 40);
        g.lineTo(x + w, H - h);
        g.fill();
        if (rnd() < 0.5) {
          g.beginPath(); // a floating rock
          g.ellipse(x + w * 2, H - h - 60 - rnd() * 60, 16 + rnd() * 14, 8, 0, 0, Math.PI * 2);
          g.fill();
        }
      }
      x += w + (kind === 'spires' ? 20 + rnd() * 50 : rnd() * 10);
    }
  } else {
    g.beginPath();
    g.moveTo(0, H);
    let x = 0;
    let y = H - 80;
    while (x <= W) {
      if (kind === 'mesa') {
        const w = 60 + rnd() * 200;
        const top = H - 40 - rnd() * 150;
        g.lineTo(x + 12, top);
        g.lineTo(x + w - 12, top);
        g.lineTo(x + w, H - 30 - rnd() * 30);
        x += w + rnd() * 60;
        g.lineTo(x, H - 20 - rnd() * 30);
      } else {
        x += 30 + rnd() * 80;
        y = H - 40 - rnd() * 190;
        g.lineTo(x, y);
      }
    }
    g.lineTo(W, H);
    g.closePath();
    g.fill();
    if (kind === 'peaks') {
      // snow caps: lighter where the band is high
      g.globalCompositeOperation = 'source-atop';
      const grd = g.createLinearGradient(0, 40, 0, 140);
      grd.addColorStop(0, 'rgba(255,255,255,1)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, W, 140);
      g.globalCompositeOperation = 'source-over';
    } else {
      // strata lines
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgba(255,255,255,.25)';
      for (let yy = 60; yy < H; yy += 22) g.fillRect(0, yy, W, 3);
      g.globalCompositeOperation = 'source-over';
    }
  }
  const t = tex(c);
  t.wrapS = RepeatWrapping;
  return t;
}

/** Worn asphalt: grain, tyre tracks per lane, patches, cracks and the odd manhole. One tile = 16 m. */
export function asphaltTexture() {
  const W = 256;
  const H = 512;
  const [c, g] = canvas(W, H);
  const rnd = mulberry32(5);
  g.fillStyle = '#3a3448';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 5000; i++) {
    const v = rnd();
    g.fillStyle = v < 0.5 ? `rgba(255,255,255,${rnd() * 0.07})` : `rgba(10,5,20,${rnd() * 0.12})`;
    g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  for (const lx of [W / 6, W / 2, (5 * W) / 6]) {
    for (const off of [-18, 18]) {
      const grd = g.createLinearGradient(lx + off - 10, 0, lx + off + 10, 0);
      grd.addColorStop(0, 'rgba(0,0,0,0)');
      grd.addColorStop(0.5, 'rgba(10,5,20,.16)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.fillRect(lx + off - 10, 0, 20, H);
    }
  }
  for (let i = 0; i < 3; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '20,12,30,.22' : '255,255,255,.06'})`;
    g.fillRect(rnd() * (W - 60), rnd() * (H - 80), 30 + rnd() * 50, 40 + rnd() * 70);
  }
  g.strokeStyle = 'rgba(10,5,20,.45)';
  g.lineWidth = 1.5;
  for (let i = 0; i < 5; i++) {
    let x = rnd() * W;
    let y = rnd() * H;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      x += (rnd() - 0.5) * 30;
      y += 8 + rnd() * 18;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // manhole
  const mx = W / 6 + 18;
  const my = 380;
  g.fillStyle = 'rgba(20,12,30,.35)';
  g.beginPath();
  g.arc(mx, my, 12, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,.07)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(mx, my, 9, 0, Math.PI * 2);
  g.stroke();
  // a faded painted chevron pair in the middle lane
  g.strokeStyle = 'rgba(255,255,255,.1)';
  g.lineWidth = 6;
  for (const yy of [120, 150]) {
    g.beginPath();
    g.moveTo(W / 2 - 20, yy + 14);
    g.lineTo(W / 2, yy);
    g.lineTo(W / 2 + 20, yy + 14);
    g.stroke();
  }
  return tex(c, { repeat: true });
}

/** Paving slabs for the sidewalks (one tile = 2 m x 2 m). */
export function pavingTexture() {
  const [c, g] = canvas(128, 128);
  const rnd = mulberry32(9);
  g.fillStyle = '#5a5070';
  g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 2; x++) {
      const v = 0.85 + rnd() * 0.25;
      g.fillStyle = `rgb(${200 * v},${194 * v},${214 * v})`;
      g.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
      for (let i = 0; i < 40; i++) {
        g.fillStyle = `rgba(40,20,60,${rnd() * 0.08})`;
        g.fillRect(x * 64 + 2 + rnd() * 58, y * 64 + 2 + rnd() * 58, 2, 2);
      }
    }
  }
  return tex(c, { repeat: true });
}

/** Striped canvas for awnings (tinted per instance). */
export function awningTexture() {
  const [c, g] = canvas(64, 32);
  for (let x = 0; x < 64; x += 16) {
    g.fillStyle = '#ffffff';
    g.fillRect(x, 0, 8, 32);
    g.fillStyle = '#d8d0e6';
    g.fillRect(x + 8, 0, 8, 32);
  }
  g.fillStyle = 'rgba(0,0,0,.25)';
  g.fillRect(0, 26, 64, 6);
  return tex(c, { repeat: true });
}

/** Front panel of the vending machines: lit drinks grid + coin slot. */
export function vendingTexture() {
  const [c, g] = canvas(64, 128);
  g.fillStyle = '#1d1430';
  g.fillRect(0, 0, 64, 128);
  g.fillStyle = '#fff1dc';
  g.fillRect(4, 4, 40, 84);
  const cols = ['#ff4f7b', '#3ee6f0', '#ffc46b', '#5be3a1'];
  for (let y = 0; y < 5; y++) for (let x = 0; x < 4; x++) {
    g.fillStyle = cols[(x + y) % 4];
    g.fillRect(7 + x * 9, 8 + y * 16, 6, 12);
  }
  g.fillStyle = '#ffc46b';
  g.fillRect(48, 20, 10, 6);
  g.fillStyle = '#3ee6f0';
  g.fillRect(48, 32, 10, 20);
  g.fillStyle = '#2a2140';
  g.fillRect(6, 96, 52, 18);
  return tex(c);
}

/** Soft dark ellipse used for baked contact shadows / AO under props. */
export function aoTexture() {
  const [c, g] = canvas(64, 64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.62)');
  grd.addColorStop(0.55, 'rgba(0,0,0,0.3)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return tex(c);
}
