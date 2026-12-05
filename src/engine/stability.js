// Transverse stability: GoM, GZ curve from cross curves, IMO 2008 IS Code part A 2.2 criteria.

import { bilinear, bracket, lerp, lerpClamped, spline } from './interp.js';
import { DEG } from './units.js';

/** KN at (draft, trim, angle) from the booklet cross curves (fixed initial trim). */
export function knAt(model, draft, trim, angle) {
  const k = model.kn;
  const j = k.angles.indexOf(angle);
  const byTrim = k.tables.map((t) => lerp(t.drafts, t.columns[j], draft));
  return lerp(k.trims, byTrim, trim);
}

/** Pump-room fan (downflooding) angle in degrees; 90 when it does not immerse. */
export function floodAngle(model, draft, trim) {
  return floodTable(model, 'fan', draft, trim);
}

/** Deck-edge immersion angle in degrees (booklet 6.3); 90 when it does not immerse. */
export function deckEdgeAngle(model, draft, trim) {
  return floodTable(model, 'deckEdge', draft, trim);
}

function floodTable(model, key, draft, trim) {
  const f = model.flood;
  const byTrim = f.tables.map((t) => lerpClamped(t[key].drafts, t[key].values, draft));
  const lo = bracket(f.trims, trim);
  if (trim <= f.trims[0]) return byTrim[0];
  if (trim >= f.trims[f.trims.length - 1]) return byTrim[byTrim.length - 1];
  const a = byTrim[lo];
  const b = byTrim[lo + 1];
  return a + ((trim - f.trims[lo]) / (f.trims[lo + 1] - f.trims[lo])) * (b - a);
}

/**
 * Booklet minimum GoM and maximum KG at (draft, trim). Outside the table the nearest values are used
 * and `outside` says so — the requirement is then not a booklet value.
 */
export function gmRequirement(model, draft, trim) {
  const g = model.gm;
  const t0 = g.trims[0];
  const t1 = g.trims[g.trims.length - 1];
  const d0 = Math.max(...g.tables.map((t) => t.drafts[0]));
  const d1 = Math.min(...g.tables.map((t) => t.drafts[t.drafts.length - 1]));
  const clampT = Math.max(t0, Math.min(t1, trim));
  const pick = (key) => {
    const byTrim = g.tables.map((t) => lerpClamped(t.drafts, t[key], draft));
    return lerp(g.trims, byTrim, clampT);
  };
  const outside = trim < t0 - 1e-9 || trim > t1 + 1e-9 || draft < d0 - 1e-9 || draft > d1 + 1e-9;
  return { minGM: pick('minGM'), maxKG: pick('maxKG'), outside };
}

/** Simpson integral of f on [a, b] with n (even) intervals, f in metres, result m·rad. */
function simpson(f, a, b, n = 40) {
  if (b <= a) return 0;
  const h = (b - a) / n;
  let s = f(a) + f(b);
  for (let i = 1; i < n; i += 1) s += f(a + i * h) * (i % 2 ? 4 : 2);
  return (s * h) / 3;
}

export const IMO_CRITERIA = [
  { id: 'area30', label: 'Area 0–30°', unit: 'm·rad', min: 0.055 },
  { id: 'area40', label: 'Area 0–40° (or θf)', unit: 'm·rad', min: 0.09 },
  { id: 'area3040', label: 'Area 30–40° (or θf)', unit: 'm·rad', min: 0.03 },
  { id: 'gz30', label: 'GZ at ≥ 30°', unit: 'm', min: 0.2 },
  { id: 'maxGzAngle', label: 'Angle of max GZ', unit: '°', min: 25 },
  { id: 'gom', label: 'Initial GoM', unit: 'm', min: 0.15 },
];

/** Range of the cross-curve tables: drafts and trims they cover. */
function knRange(model) {
  const k = model.kn;
  return {
    d0: Math.max(...k.tables.map((t) => t.drafts[0])),
    d1: Math.min(...k.tables.map((t) => t.drafts[t.drafts.length - 1])),
    t0: k.trims[0],
    t1: k.trims[k.trims.length - 1],
  };
}

/** First angle in [from, to] where f crosses zero going upwards (bisection on a 0.25° scan), or null. */
function firstRise(f, from, to) {
  let a = from;
  let fa = f(a);
  if (fa >= 0) return from;
  for (let b = from + 0.25; b <= to + 1e-9; b += 0.25) {
    const fb = f(b);
    if (fb >= 0) {
      let lo = a;
      let hi = b;
      for (let i = 0; i < 40; i += 1) {
        const mid = (lo + hi) / 2;
        if (f(mid) >= 0) hi = mid;
        else lo = mid;
      }
      return (lo + hi) / 2;
    }
    a = b;
    fa = fb;
  }
  return null;
}

/**
 * GZ curve, list and IMO criteria.
 * float: equilibrium result; kg: solid KG; ggo: free-surface rise ΣFSM/W; tcg: transverse centre of
 * gravity (m, starboard positive).
 *
 * Free surface is applied as GGo at every angle (GZ = KN − KGo·sin θ), the uniform correction of the
 * IS Code. With an off-centre G the curve is the one for heel towards the low side,
 * GZ = KN − KGo·sin θ − |TCG|·cos θ; the ship floats at the first angle where it reaches zero (the
 * list, or the angle of loll when GoM is negative) and the areas are measured from that angle.
 * Peaks and the ≥ 30° lever are searched only up to the downflooding angle.
 */
export function stability(model, float, kg, ggo, tcg = 0) {
  const kgo = kg + ggo;
  const gom = float.kmt - kgo;
  // Cross curves are indexed by moulded draft.
  const draft = float.draftMoulded;
  const trim = float.trim;
  const angles = [0, ...model.kn.angles.filter((a) => a >= 5)];
  const kn = angles.map((a) => (a === 0 ? 0 : knAt(model, draft, trim, a)));
  const upright = angles.map((a, i) => kn[i] - kgo * Math.sin(a * DEG));
  // Initial slope equals GoM; add a 2° point from it so the spline starts on the tangent.
  const f0 = spline([0, 2, ...angles.slice(1)], [0, gom * Math.sin(2 * DEG), ...upright.slice(1)]);
  const off = Math.abs(tcg);
  const f = (a) => f0(a) - off * Math.cos(a * DEG);
  const fr = (rad) => f(rad / DEG);
  const thetaF = floodAngle(model, float.draftMid, trim);
  const maxAngle = Math.min(70, thetaF);

  // Equilibrium heel: list towards the low side, or the angle of loll.
  let heel = 0;
  if (off > 1e-6 || gom <= 0) {
    const start = off > 1e-6 ? 0 : 0.25;
    heel = firstRise(f, start, 70);
  }
  const capsize = heel === null;
  const list = capsize ? null : (tcg < 0 ? -1 : 1) * heel;

  const from = capsize ? 0 : heel;
  const lim40 = Math.min(40, thetaF);
  const area = (a, b) => (b > a ? simpson(fr, a * DEG, b * DEG) : 0);
  const area30 = area(from, 30);
  const area40 = area(from, lim40);
  const area3040 = area(Math.max(30, from), lim40);

  const curve = [];
  for (let a = 0; a <= 70.0001; a += 0.5) curve.push({ angle: a, gz: f(a) });
  let maxGz = -Infinity;
  let maxGzAngle = 0;
  let gz30 = -Infinity; // largest GZ at an angle ≥ 30°, up to downflooding
  const probe = (a) => {
    const v = f(a);
    if (v > maxGz) {
      maxGz = v;
      maxGzAngle = a;
    }
    if (a >= 30 && v > gz30) gz30 = v;
  };
  for (let a = 0; a <= maxAngle + 1e-9; a += 0.5) probe(a);
  probe(maxAngle); // include the downflooding angle itself
  // Refine an interior peak with a parabola through its neighbours.
  if (maxGzAngle > 0.5 && maxGzAngle < maxAngle - 0.5) {
    const y0 = f(maxGzAngle - 0.5);
    const y1 = f(maxGzAngle);
    const y2 = f(maxGzAngle + 0.5);
    const den = y0 - 2 * y1 + y2;
    if (den < 0) {
      const shift = (0.5 * (y0 - y2)) / den;
      maxGzAngle += shift * 0.5;
      maxGz = y1 - 0.25 * (y0 - y2) * shift;
    }
  }
  if (capsize) {
    maxGz = Math.max(...curve.map((p) => p.gz));
    gz30 = -Infinity;
  }

  const values = { area30, area40, area3040, gz30, maxGzAngle, gom };
  const criteria = IMO_CRITERIA.map((c) => ({ ...c, value: values[c.id], pass: !capsize && values[c.id] >= c.min }));
  const req = gmRequirement(model, float.draftMid, trim);
  const r = knRange(model);
  const warnings = [];
  if (float.trimOutsideTables || float.draftOutsideTables) warnings.push('hydrostatics');
  if (draft < r.d0 || draft > r.d1 || trim < r.t0 || trim > r.t1) warnings.push('cross-curves');
  if (req.outside) warnings.push('gm-table');
  if (capsize) warnings.push('capsize');
  return {
    kg,
    ggo,
    kgo,
    gom,
    tcg,
    list,
    heel: capsize ? null : heel,
    capsize,
    points: angles.map((a, i) => ({ angle: a, kn: kn[i], gz: upright[i] - off * Math.cos(a * DEG) })),
    curve,
    maxGz,
    maxGzAngle,
    floodAngle: thetaF,
    criteria,
    allPass: !capsize && criteria.every((c) => c.pass) && gom >= req.minGM,
    minGM: req.minGM,
    maxKG: req.maxKG,
    // Verdicts rest on extrapolated tables when this is non-empty; the UI must say so.
    warnings,
    qualified: warnings.length === 0,
  };
}
