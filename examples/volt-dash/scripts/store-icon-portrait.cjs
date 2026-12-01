// Store icon, step 1: node scripts/store-icon-portrait.cjs <abs path to test-build index.html> <out dir> -> rio.png (transparent).
const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
  const g = await b.newPage({ viewport: { width: 390, height: 844 } });
  await g.goto('file://' + process.argv[2] + '?debug=1');
  await g.waitForFunction(() => typeof window.__voltPortrait === 'function', null, { timeout: 30000 });
  for (const id of ['rio']) { const u = await g.evaluate((id) => window.__voltPortrait(id, 1024), id); fs.writeFileSync(process.argv[3] + '/' + id + '.png', Buffer.from(u.split(',')[1], 'base64')); }
  await b.close();
})();
