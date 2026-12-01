// Render the original Volt Dash launcher icon (courier Rio Vance on the dusk highway) to PNGs
// with headless Chromium. Needs a built android/assets/index.html (run build.sh first). Legacy icons go to mipmap-*dpi; the adaptive icon layers
// (Android 8+) go to mipmap-xxxhdpi and are referenced from mipmap-anydpi-v26.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright'); // preinstalled globally (NODE_PATH)
const res = resolve(dirname(fileURLToPath(import.meta.url)), '../android/res');

const defs = `
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#140a22"/><stop offset=".55" stop-color="#43235f"/><stop offset="1" stop-color="#ff7a5a"/>
  </linearGradient>`;

// Dusk highway behind the courier: our signature palette, no glow filters.
const background = `
  <rect width="512" height="512" fill="url(#sky)"/>
  <circle cx="256" cy="360" r="150" fill="#ffc46b" opacity=".55"/>
  <rect x="0" y="360" width="512" height="152" fill="#22113a"/>
  <g stroke-linecap="round">
    <path d="M256 360 L70 512 M256 360 L442 512" stroke="#3ee6f0" stroke-width="8"/>
    <path d="M256 360 L-60 512 M256 360 L572 512" stroke="#ff4f7b" stroke-width="10"/>
  </g>`;

// Rio Vance, rendered from his v4 model inside the built game (debug-only portrait hook),
// so the icon always matches the courier players run with.
const built = resolve(dirname(fileURLToPath(import.meta.url)), '../android/assets/index.html');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const game = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
await game.goto(`file://${built}?debug=1`);
await game.waitForFunction(() => typeof window.__voltPortrait === 'function', null, { timeout: 30000 });
const rio = await game.evaluate(() => window.__voltPortrait('rio', 512));
if (!rio || !rio.startsWith('data:image/png')) throw new Error('portrait render failed: build the game first (bash build.sh)');
await game.close();
const face = `<image href="${rio}" x="30" y="66" width="452" height="452"/>`;

const svg = (body, size) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}"><defs>${defs}` +
  `<clipPath id="round"><rect width="512" height="512" rx="104"/></clipPath></defs>${body}</svg>`;

// `--store`: only the Google Play listing icon (512px, full-bleed square: Play applies its own mask).
const storeIcon = { file: '../../store/icon-512.png', size: 512, body: `${background}${face}` };
const targets = process.argv.includes('--store') ? [storeIcon] : [
  // Legacy launcher icon: rounded square, full art.
  ...[['mdpi', 48], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]].map(([dpi, size]) => ({
    file: `mipmap-${dpi}/ic_launcher.png`,
    size,
    body: `<g clip-path="url(#round)">${background}${face}</g>`,
  })),
  // Adaptive layers (432px = 108dp at xxxhdpi); the face is scaled into the 72dp safe zone.
  { file: 'mipmap-xxxhdpi/ic_launcher_bg.png', size: 432, body: background },
  { file: 'mipmap-xxxhdpi/ic_launcher_fg.png', size: 432, body: `<g transform="translate(256 262) scale(.66) translate(-256 -256)">${face}</g>` },
];

const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const t of targets) {
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(t.body, t.size)}</body></html>`);
  const out = resolve(res, t.file);
  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: t.size, height: t.size } });
  console.log(`icon ${t.file} (${t.size}px)`);
}
await browser.close();
