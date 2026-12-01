// Structural check of an Android App Bundle, for builds where `bundletool validate` is not available.
// Ports the zip/file rules of bundletool's BundleZipValidator, BundleFilesValidator and
// MandatoryFilesPresenceValidator (github.com/google/bundletool, src/main/java/.../validation/).
// Usage: node scripts/check-aab.mjs <app.aab>   (needs `unzip` on PATH)
import { execFileSync } from 'node:child_process';

const aab = process.argv[2];
if (!aab) throw new Error('usage: check-aab.mjs <app.aab>');
const entries = execFileSync('unzip', ['-Z1', aab], { encoding: 'utf8' }).split('\n').filter(Boolean);
const errors = [];
const has = (p) => entries.includes(p);

const MODULE_FILES = new Set(['resources.pb', 'assets.pb', 'native.pb', 'apex.pb']);
const RESERVED_ROOT = new Set(['lib', 'res', 'AndroidManifest.xml', 'resources.arsc', 'resources.pb']);
const modules = new Set();
for (const e of entries) {
  if (e.endsWith('/')) errors.push(`directory zip entry '${e}' is not allowed`);
  if (e.startsWith('/')) errors.push(`entry '${e}' starts with /`);
  const [top, ...rest] = e.split('/');
  if (e === 'BundleConfig.pb' || top === 'META-INF' || top === 'BUNDLE-METADATA' || e.endsWith('/')) continue;
  if (!rest.length) {
    errors.push(`unexpected file at the bundle root: '${e}'`);
    continue;
  }
  modules.add(top);
  const [dir, ...sub] = rest;
  const name = rest[rest.length - 1];
  if (!sub.length) {
    if (!MODULE_FILES.has(dir)) errors.push(`'${e}': module files can be only in pre-defined directories`);
  } else if (dir === 'dex') {
    if (sub.length !== 1 || !/^classes[0-9]*\.dex$/.test(name)) errors.push(`'${e}': dex files must be dex/classes[0-9]*.dex`);
  } else if (dir === 'manifest') {
    if (sub.length !== 1 || name !== 'AndroidManifest.xml') errors.push(`'${e}': only AndroidManifest.xml is allowed under manifest/`);
  } else if (dir === 'lib') {
    if (sub.length !== 2 || !(name.endsWith('.so') || name === 'wrap.sh')) errors.push(`'${e}': native libs must be lib/<abi>/<file>.so`);
  } else if (dir === 'root') {
    if (RESERVED_ROOT.has(sub[0]) || /^classes[0-9]*\.dex$/.test(sub[0])) errors.push(`'${e}': reserved name under root/`);
  } else if (dir !== 'assets' && dir !== 'res') {
    errors.push(`'${e}': module files can be only in pre-defined directories`);
  }
}

if (!has('BundleConfig.pb')) errors.push('missing BundleConfig.pb (not an App Bundle)');
if (!modules.has('base')) errors.push('missing the base module');
for (const m of modules) {
  if (!has(`${m}/manifest/AndroidManifest.xml`)) errors.push(`module '${m}' is missing manifest/AndroidManifest.xml`);
  if (entries.some((e) => e.startsWith(`${m}/res/`)) && !has(`${m}/resources.pb`)) errors.push(`module '${m}' has res/ but no resources.pb`);
}
if (!entries.some((e) => /^META-INF\/[^/]+\.SF$/.test(e)) || !entries.some((e) => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/.test(e))) {
  errors.push('the bundle is not jar-signed (no META-INF/*.SF + signature block)');
}

// BundleConfig { bundletool (1) { version (2): string } }
const cfg = execFileSync('unzip', ['-p', aab, 'BundleConfig.pb']);
const version = cfg[0] === 0x0a && cfg[2] === 0x12 ? cfg.subarray(4, 4 + cfg[3]).toString() : '';
if (!/^\d+\.\d+\.\d+$/.test(version)) errors.push('BundleConfig.pb has no bundletool version');

if (errors.length) {
  console.error(`${aab}: INVALID\n  - ${errors.join('\n  - ')}`);
  process.exit(1);
}
console.log(`${aab}: OK (${entries.length} entries, modules: ${[...modules].join(', ')}, bundle format ${version})`);
