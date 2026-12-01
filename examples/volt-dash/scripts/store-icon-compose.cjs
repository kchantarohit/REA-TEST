// Store icon, step 2: node scripts/store-icon-compose.cjs <dir with rio.png> -> icon-A.png / icon-B.png (B = store/icon-512.png).
const { chromium } = require('playwright'); const fs = require('fs');
const rio = 'data:image/png;base64,' + fs.readFileSync(process.argv[2] + '/rio.png').toString('base64');
const out = process.argv[2];
// Sticker treatment: thick dark ink outline + thin cream edge around the transparent portrait.
const defs = `
<filter id="sticker" x="-20%" y="-20%" width="140%" height="140%">
  <feMorphology in="SourceAlpha" operator="dilate" radius="7" result="d1"/>
  <feFlood flood-color="#fff1dc"/><feComposite in2="d1" operator="in" result="cream"/>
  <feMorphology in="SourceAlpha" operator="dilate" radius="15" result="d2"/>
  <feFlood flood-color="#1a0b26"/><feComposite in2="d2" operator="in" result="ink"/>
  <feGaussianBlur in="d2" stdDeviation="10" result="sb"/><feOffset in="sb" dy="10" result="so"/>
  <feFlood flood-color="#000" flood-opacity=".45"/><feComposite in2="so" operator="in" result="shadow"/>
  <feMerge><feMergeNode in="shadow"/><feMergeNode in="ink"/><feMergeNode in="cream"/><feMergeNode in="SourceGraphic"/></feMerge>
</filter>
<linearGradient id="dusk" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="#2a0f4a"/><stop offset=".55" stop-color="#8a1f6b"/><stop offset="1" stop-color="#ff7a45"/></linearGradient>
<radialGradient id="sun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffe08a"/><stop offset=".7" stop-color="#ffb347"/><stop offset="1" stop-color="#ff6a3d"/></radialGradient>
<linearGradient id="bolt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3a6"/><stop offset=".5" stop-color="#ffd23f"/><stop offset="1" stop-color="#ff9f1c"/></linearGradient>`;
const boltPath = 'M300 20 L150 270 L245 270 L190 500 L380 205 L280 205 L345 20 Z';
const streaks = (c1, c2) => `<g stroke-linecap="round" opacity=".9">
  <path d="M512 150 L380 150" stroke="${c1}" stroke-width="14"/><path d="M512 190 L420 190" stroke="${c2}" stroke-width="9"/>
  <path d="M512 400 L400 400" stroke="${c2}" stroke-width="12"/><path d="M512 440 L450 440" stroke="${c1}" stroke-width="8"/>
  <path d="M0 330 L95 330" stroke="${c1}" stroke-width="11"/><path d="M0 365 L60 365" stroke="${c2}" stroke-width="7"/></g>`;
const A = `<rect width="512" height="512" fill="url(#dusk)"/>
  <path d="M0 512 L512 260 L512 512 Z" fill="#ff4f7b" opacity=".35"/>
  ${streaks('#3ee6f0', '#ffd23f')}
  <g transform="translate(250 8) scale(.62) rotate(12 256 256)"><path d="${boltPath}" fill="url(#bolt)" stroke="#1a0b26" stroke-width="22" stroke-linejoin="round"/></g>
  <g filter="url(#sticker)" transform="rotate(-5 256 300)"><image href="${rio}" x="18" y="62" width="452" height="452"/></g>`;
const B = `<rect width="512" height="512" fill="#1d0b33"/>
  <circle cx="256" cy="250" r="210" fill="url(#sun)"/>
  <g fill="#1d0b33"><rect y="300" width="512" height="10"/><rect y="335" width="512" height="14"/><rect y="375" width="512" height="18"/><rect y="420" width="512" height="92"/></g>
  <g stroke-linecap="round"><path d="M256 420 L60 512 M256 420 L452 512" stroke="#3ee6f0" stroke-width="10"/><path d="M256 420 L-80 512 M256 420 L592 512" stroke="#ff4f7b" stroke-width="12"/></g>
  <g transform="translate(330 30) scale(.5) rotate(12 256 256)"><path d="${boltPath}" fill="url(#bolt)" stroke="#1a0b26" stroke-width="22" stroke-linejoin="round"/></g>
  <g filter="url(#sticker)"><image href="${rio}" x="30" y="66" width="452" height="452"/></g>`;
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><defs>${defs}</defs>${body}</svg>`;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 512, height: 512 } });
  for (const [n, body] of [['A', A], ['B', B]]) { await p.setContent(`<style>body{margin:0}</style>${svg(body)}`); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/icon-${n}.png` }); }
  // preview sheet: each at 512, 96 and 48 on dark + light, with round mask like a launcher
  await p.setViewportSize({ width: 900, height: 600 });
  const img = (n, s, r) => `<img src="data:image/png;base64,${fs.readFileSync(`${out}/icon-${n}.png`).toString('base64')}" style="width:${s}px;height:${s}px;border-radius:${r}">`;
  const row = (n) => `<div style="display:flex;gap:24px;align-items:center;margin:10px">${img(n,256,'22%')}${img(n,96,'50%')}${img(n,48,'50%')}<span style="font:bold 40px sans-serif;color:#fff">${n}</span></div>`;
  await p.setContent(`<body style="margin:0;background:#303030">${row('A')}${row('B')}</body>`); await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}/icon-sheet.png` }); await b.close();
})();
