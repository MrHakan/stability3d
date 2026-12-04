// Offline shell and release consistency: every shipped file is precached, every import and
// reference resolves, versions agree, and the README carries the educational-use statement.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const problems = [];
const fail = (msg) => problems.push(msg);
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

function walk(dir, out = []) {
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = posix.join(dir, name);
    if (statSync(join(ROOT, p)).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// Precache list from sw.js.
const sw = read('sw.js');
const precache = new Set([...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter((p) => p !== ''));
const swVersion = sw.match(/const VERSION = 'stability3d-v([\d.]+)'/)?.[1];

// 1. Everything the app ships is precached, and everything precached exists.
const shipped = [
  'index.html',
  'styles.css',
  'manifest.json',
  ...walk('src').filter((p) => p.endsWith('.js')),
  ...walk('data').filter((p) => p.endsWith('.json')),
  ...walk('assets/icons'),
];
for (const p of shipped) if (!precache.has(p)) fail(`sw.js PRECACHE is missing ./${p}`);
for (const p of precache) if (!existsSync(join(ROOT, p))) fail(`sw.js PRECACHE lists ./${p}, which does not exist`);

// 2. Every relative import resolves to a precached file; bare imports go through the import map.
const importMap = JSON.parse(read('index.html').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
function resolveBare(spec) {
  if (importMap[spec]) return importMap[spec].replace(/^\.\//, '');
  const prefix = Object.keys(importMap).find((k) => k.endsWith('/') && spec.startsWith(k));
  return prefix ? importMap[prefix].replace(/^\.\//, '') + spec.slice(prefix.length) : null;
}
const queue = ['src/app/main.js'];
const seen = new Set();
while (queue.length) {
  const file = queue.pop();
  if (seen.has(file)) continue;
  seen.add(file);
  if (!existsSync(join(ROOT, file))) {
    fail(`import target ${file} does not exist`);
    continue;
  }
  const text = read(file);
  for (const m of text.matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const spec = m[1] ?? m[2];
    let target;
    if (spec.startsWith('.')) target = relative(ROOT, resolve(join(ROOT, dirname(file)), spec)).split('\\').join('/');
    else target = resolveBare(spec);
    if (!target) {
      fail(`${file}: bare import "${spec}" is not in the import map`);
      continue;
    }
    if (!precache.has(target)) fail(`${file}: imports ${target}, which is not precached`);
    // Vendored minified modules are listed explicitly in PRECACHE and not parsed here.
    if (!target.startsWith('vendor/')) queue.push(target);
  }
}

// 3. Data files fetched at start-up are precached.
const dataList = read('src/app/data.js').match(/DATA_FILES = \[([\s\S]*?)\]/)[1];
for (const m of dataList.matchAll(/'([\w-]+)'/g)) if (!precache.has(`data/${m[1]}.json`)) fail(`data/${m[1]}.json is loaded but not precached`);

// 4. index.html and manifest references exist.
const html = read('index.html');
for (const m of html.matchAll(/(?:href|src)="\.\/([^"#?]+)"/g)) if (!existsSync(join(ROOT, m[1]))) fail(`index.html references missing ./${m[1]}`);
const manifest = JSON.parse(read('manifest.json'));
for (const icon of manifest.icons) if (!existsSync(join(ROOT, icon.src))) fail(`manifest icon ${icon.src} missing`);
if (manifest.start_url !== './' || manifest.scope !== './') fail('manifest start_url and scope must be ./ (relative, works under any Pages path)');

// 5. Versions agree.
const pkg = JSON.parse(read('package.json'));
const appVersion = read('src/app/main.js').match(/export const VERSION = '([\d.]+)'/)?.[1];
if (swVersion !== pkg.version) fail(`sw.js VERSION ${swVersion} ≠ package.json ${pkg.version}`);
if (appVersion !== pkg.version) fail(`src/app/main.js VERSION ${appVersion} ≠ package.json ${pkg.version}`);

// 6. Required documents and statements.
const readme = existsSync(join(ROOT, 'README.md')) ? read('README.md') : '';
if (!/educational/i.test(readme) || !/not an operational decision tool/i.test(readme)) fail('README.md must state that the simulator is educational only and not an operational decision tool');
if (!/not an operational decision tool/i.test(html)) fail('index.html About dialog must carry the educational-use statement');
for (const doc of ['PLAN.md', 'docs/VALIDATION.md']) if (!existsSync(join(ROOT, doc))) fail(`${doc} is missing`);
if (!existsSync(join(ROOT, '.nojekyll'))) fail('.nojekyll is missing (GitHub Pages would hide files)');

if (problems.length) {
  console.error(`verify: ${problems.length} problem(s)\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`verify: ok (${precache.size} precached, ${seen.size} modules reachable from main.js, version ${pkg.version})`);
