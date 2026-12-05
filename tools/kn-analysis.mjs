// Why do the booklet's condition KN values differ from its cross-curve table?
// Tests two explanations against every printed condition and writes docs/KN-ANALYSIS.md:
//   1. free trim — the condition KN taken at another trim than the fixed-trim table;
//   2. actual free surface — the printed KN carries the real liquid shift of slack cargo tanks
//      at each heel instead of the uniform GGo·sin θ used with the table.
// Usage: node tools/kn-analysis.mjs [--md docs/KN-ANALYSIS.md]

import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { buildModel, nameKey } from '../src/engine/model.js';
import { knAt } from '../src/engine/stability.js';
import { DEG } from '../src/engine/units.js';

export const ANGLES = [10, 20, 30, 40, 50, 60, 70];

/** Clip polygon [(y, z)] to the half-plane nx·y + nz·z ≤ c. */
function clip(poly, nx, nz, c) {
  const out = [];
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = nx * a[0] + nz * a[1] - c;
    const db = nx * b[0] + nz * b[1] - c;
    if (da <= 0) out.push(a);
    if (da * db < 0) {
      const t = da / (da - db);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return out;
}

function areaCentroid(p) {
  let A = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < p.length; i += 1) {
    const [y0, z0] = p[i];
    const [y1, z1] = p[(i + 1) % p.length];
    const cr = y0 * z1 - y1 * z0;
    A += cr;
    cy += (y0 + y1) * cr;
    cz += (z0 + z1) * cr;
  }
  A /= 2;
  return A ? { A, y: cy / (6 * A), z: cz / (6 * A) } : { A: 0, y: 0, z: 0 };
}

/**
 * Equivalent box section of a tank: height from its sounding table, breadth from the maximum
 * free-surface inertia (i = l·b³/12) and centred on the full tank's TCG. An approximation of the
 * real shape, good enough for wide cargo tanks.
 */
export function boxSection(tank) {
  const t = tank.table;
  const l = tank.xFwd - tank.xAft;
  const b = Math.cbrt((12 * tank.maxInertia) / l);
  const yc = t.tcg[t.tcg.length - 1];
  return { y0: yc - b / 2, y1: yc + b / 2, z0: t.level[0], z1: t.level[t.level.length - 1] };
}

/** Liquid centroid (y, z) in a box section at heel θ (rad) for a filling fraction. */
export function liquidCentroid(box, fraction, theta) {
  const rect = [
    [box.y0, box.z0],
    [box.y1, box.z0],
    [box.y1, box.z1],
    [box.y0, box.z1],
  ];
  const target = fraction * (box.y1 - box.y0) * (box.z1 - box.z0);
  const nx = -Math.sin(theta);
  const nz = Math.cos(theta);
  let lo = -200;
  let hi = 200;
  for (let k = 0; k < 60; k += 1) {
    const c = (lo + hi) / 2;
    if (areaCentroid(clip(rect, nx, nz, c)).A < target) lo = c;
    else hi = c;
  }
  return areaCentroid(clip(rect, nx, nz, (lo + hi) / 2));
}

/**
 * Predicted (printed KN − table KN) for a booklet condition if the booklet used the actual liquid
 * shift of slack cargo tanks: Σ (FSM·sin θ − w·shift(θ)) / Δ per angle.
 */
export function liquidShiftDelta(model, record) {
  const W = record.result.disp;
  const out = Object.fromEntries(ANGLES.map((a) => [a, 0]));
  for (const it of record.items) {
    if (it.kind !== 'tank') continue;
    const tank = model.tankByKey.get(nameKey(it.name));
    if (!tank || tank.group !== 'cargo' || !tank.table) continue;
    if (!(it.weight > 0) || !(it.fsm > 0) || it.fill >= 99.9) continue;
    const box = boxSection(tank);
    const f = it.fill / 100;
    const c0 = liquidCentroid(box, f, 0);
    for (const a of ANGLES) {
      const th = a * DEG;
      const c = liquidCentroid(box, f, th);
      const shift = (c.y - c0.y) * Math.cos(th) + (c.z - c0.z) * Math.sin(th);
      out[a] += (it.fsm * Math.sin(th) - it.weight * shift) / W;
    }
  }
  return out;
}

const rms = (xs) => Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / xs.length);

/** Residuals of every hypothesis over all booklet conditions with a printed GZ table. */
export function analyse(model, conditions) {
  const keel = model.hydro.keel;
  const rows = [];
  const res = { table: [], level: [], liquid: [] };
  for (const rec of conditions) {
    const r = rec.result;
    if (!r?.gz) continue;
    const d = r.draftM - keel;
    const delta = liquidShiftDelta(model, rec);
    const per = {};
    for (const a of ANGLES) {
      const p = r.gz.find((g) => g.angle === a);
      if (!p) continue;
      const diff = p.kn - knAt(model, d, r.trim, a);
      res.table.push(diff);
      res.level.push(p.kn - knAt(model, d, 0, a));
      res.liquid.push(diff - delta[a]);
      per[a] = { diff, predicted: delta[a] };
    }
    rows.push({ id: rec.id, title: rec.title, ggo: r.ggo, per });
  }
  return { rows, rms: { table: rms(res.table), level: rms(res.level), liquid: rms(res.liquid) }, n: res.table.length };
}

function markdown(a) {
  const f = (v, d = 3) => v.toFixed(d);
  const pick = a.rows.filter((r) => ['typical-39', 'typical-16', 'typical-21', 'typical-06', 'typical-37'].includes(r.id));
  return `# Booklet KN vs cross-curve table

Generated by \`node tools/kn-analysis.mjs --md docs/KN-ANALYSIS.md\` from every booklet condition
with a printed GZ table (${a.rows.length} conditions, ${a.n} angle values from 10° to 70°).

The printed KN of a loading condition often differs from the cross-curve table (booklet 6.2) read
at the same draft and trim. The simulator reads the table and applies free surface as GGo·sin θ,
so its GZ differs from the printed one by the same amount.

| Explanation tested | RMS of printed − predicted KN (m) |
|---|---|
| Table at the printed draft and trim (the simulator) | ${f(a.rms.table)} |
| Free trim: table at the printed draft, level trim | ${f(a.rms.level)} |
| Actual liquid shift of slack cargo tanks | ${f(a.rms.liquid)} |

**Free trim does not explain it**: the table read at level trim fits slightly worse, and the large
differences appear only in conditions with slack cargo tanks, whatever their trim.

**Actual free surface does.** The printed KN of a condition with slack cargo tanks is the table KN
plus GGo·sin θ minus the real heeling moment of the moving liquid, Σ w·shift(θ)/Δ. The booklet
computes the true liquid shift at each heel; the IS Code's uniform correction GGo·sin θ
over-estimates it at large angles in wide tanks, so the printed curve stands higher. The tanks are
modelled as boxes (height from the sounding table, breadth from the maximum free-surface inertia),
which leaves a residual of a few centimetres.

| Condition | GGo (m) | 10° | 20° | 30° | 40° | 50° | 60° | 70° |
|---|---|---|---|---|---|---|---|---|
${pick
  .map((r) => `| ${r.id} | ${f(r.ggo)} | ${ANGLES.map((x) => (r.per[x] ? `${f(r.per[x].diff, 2)} / ${f(r.per[x].predicted, 2)}` : '—')).join(' | ')} |`)
  .join('\n')}

Cells: printed − table KN / predicted by the liquid-shift model (m).

Conditions without slack cargo (typical-06, typical-37) keep a small negative residual of up to
0.25 m that neither explanation covers. Modelling their slack ballast and bunker tanks as boxes
makes the fit worse, so that remainder is left open.

**Consequence for the simulator.** With slack cargo tanks the simulator's GZ is lower than the
booklet's at large angles — on the safe side. This is why the liquid-transfer condition
(typical-39, all cargo tanks slack, GGo 3.77 m) shows its maximum GZ at 23° instead of the printed
27° and is listed among the known differences in \`docs/VALIDATION.md\`.
`;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { loadConditions, loadData } = await import('../tests/engine/load-data.mjs');
  const model = buildModel(loadData());
  const a = analyse(model, loadConditions());
  console.log(`RMS printed − predicted KN (m): table ${a.rms.table.toFixed(3)}, level trim ${a.rms.level.toFixed(3)}, liquid shift ${a.rms.liquid.toFixed(3)} (${a.n} values)`);
  const i = process.argv.indexOf('--md');
  if (i > 0) {
    writeFileSync(process.argv[i + 1], markdown(a));
    console.log(`wrote ${process.argv[i + 1]}`);
  }
}
