// Assemble the deployable site from the service-worker precache list, so only runtime files are published.
// Usage: node tools/site.mjs <out-dir>
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function precacheList() {
  const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  const block = sw.match(/const PRECACHE = \[([\s\S]*?)\];/);
  if (!block) throw new Error('sw.js: PRECACHE list not found');
  return [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

export function siteFiles() {
  const files = precacheList()
    .map((p) => p.replace(/^\.\//, ''))
    .filter((p) => p && !p.endsWith('/'));
  return [...new Set(['index.html', 'sw.js', ...files])];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = resolve(process.argv[2] ?? '_site');
  const files = siteFiles();
  for (const f of files) {
    mkdirSync(dirname(join(out, f)), { recursive: true });
    copyFileSync(join(ROOT, f), join(out, f));
  }
  writeFileSync(join(out, '.nojekyll'), '');
  console.log(`site: ${files.length} files in ${out}`);
}
