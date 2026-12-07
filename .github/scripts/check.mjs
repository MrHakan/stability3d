// Repository guard: syntax, forbidden identifiers (stored only as salted hashes), no third-party
// URLs in the shipped site, and the raw booklet never committed. Run by `npm run check` and CI.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const problems = [];
const fail = (msg) => problems.push(msg);

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const tracked = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean);
const files = tracked.filter((f) => existsSync(join(ROOT, f)));

// 1. Syntax of every JavaScript module.
for (const f of files.filter((p) => ['.js', '.mjs'].includes(extname(p)) && !p.startsWith('vendor/'))) {
  try {
    execFileSync(process.execPath, ['--check', join(ROOT, f)], { stdio: 'pipe' });
  } catch (err) {
    fail(`${f}: syntax error\n${err.stderr?.toString().trim()}`);
  }
}

// 2. JSON parses.
for (const f of files.filter((p) => extname(p) === '.json')) {
  try {
    JSON.parse(readFileSync(join(ROOT, f), 'utf8'));
  } catch (err) {
    fail(`${f}: invalid JSON (${err.message})`);
  }
}

// 3. Raw booklet material must never be tracked.
for (const f of files) {
  if (/^raw\//.test(f) || /\.pdf$/i.test(f) || /^\.venv\//.test(f)) fail(`${f}: raw source material must not be committed`);
}
if (!/^raw\/$/m.test(readFileSync(join(ROOT, '.gitignore'), 'utf8'))) fail('.gitignore must ignore raw/');

// 4. Forbidden identifiers (vessel, yard, owner, document codes). Only salted hashes are stored.
const guard = JSON.parse(readFileSync(join(ROOT, '.github/scripts/forbidden-hashes.json'), 'utf8'));
const hashes = new Set(guard.hashes.map((h) => h.hash));
const maxWords = Math.max(...guard.hashes.map((h) => h.words));
const sha = (s) => createHash('sha256').update(guard.salt + s).digest('hex');

export function findForbidden(text) {
  const words = text.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  const hits = new Set();
  const seen = new Set();
  for (let i = 0; i < words.length; i += 1) {
    for (let n = 1; n <= maxWords && i + n <= words.length; n += 1) {
      const gram = words.slice(i, i + n);
      for (const candidate of [gram.join(' '), gram.join('')]) {
        if (seen.has(candidate)) continue;
        seen.add(candidate);
        if (hashes.has(sha(candidate))) hits.add(`word ${i + 1}`);
      }
    }
  }
  return [...hits];
}

const scanned = files.filter((f) => !f.startsWith('vendor/') && !f.startsWith('node_modules/') && !/\.(png|ico)$/.test(f) && f !== 'package-lock.json');
for (const f of scanned) {
  const hits = findForbidden(readFileSync(join(ROOT, f), 'utf8'));
  if (hits.length) fail(`${f}: contains a forbidden identifier (${hits.slice(0, 3).join(', ')})`);
}
// File and directory names, including binary and vendored files.
for (const f of files) {
  if (findForbidden(f).length) fail(`${f}: path contains a forbidden identifier`);
}
// Commit messages on this branch (CI checks out enough history for the pull request range).
try {
  const range = process.env.GUARD_COMMIT_RANGE || '-50';
  const log = git('log', '--format=%H%n%B%n--END--', ...(range.startsWith('-') ? [range] : [range]));
  for (const block of log.split('--END--')) {
    const [sha1, ...body] = block.trim().split('\n');
    if (sha1 && findForbidden(body.join('\n')).length) fail(`commit ${sha1.slice(0, 7)}: message contains a forbidden identifier`);
  }
} catch (err) {
  // Locally a repository without commits has nothing to scan; in CI a failed history scan is an error.
  if (process.env.CI) fail(`commit-message scan failed: ${err.message.split('\n')[0]}`);
}

// 5. No absolute third-party URLs in the shipped site (everything must work offline).
// Links to the project's own repository documentation (About / Learn) are allowed.
const SHIPPED = files.filter((f) => /^(index\.html|styles\.css|sw\.js|manifest\.json|src\/.*\.js|assets\/.*\.svg)$/.test(f));
const ALLOWED_URL = /^(?:https?:\/\/www\.w3\.org\/|https:\/\/github\.com\/MrHakan\/stability3d(?:\/|$))/;
for (const f of SHIPPED) {
  const text = readFileSync(join(ROOT, f), 'utf8');
  for (const m of text.matchAll(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s'"`)<>]*/gi)) {
    if (!ALLOWED_URL.test(m[0])) fail(`${f}: absolute URL ${m[0]} (the site must be self-contained)`);
  }
}

if (problems.length) {
  console.error(`check: ${problems.length} problem(s)\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`check: ok (${files.length} files, ${scanned.length} scanned for identifiers, ${SHIPPED.length} shipped files URL-checked)`);
