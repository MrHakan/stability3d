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
  const f = model.flood;
  const byTrim = f.tables.map((t) => lerpClamped(t.drafts, t.fan, draft));
  const lo = bracket(f.trims, trim);
  if (trim <= f.trims[0]) return byTrim[0];
  if (trim >= f.trims[f.trims.length - 1]) return byTrim[byTrim.length - 1];
  const a = byTrim[lo];
  const b = byTrim[lo + 1];
  return a + ((trim - f.trims[lo]) / (f.trims[lo + 1] - f.trims[lo])) * (b - a);
}

/** Booklet minimum GoM and maximum KG at (draft, trim); clamped to the table range. */
export function gmRequirement(model, draft, trim) {
  const g = model.gm;
  const clampT = Math.max(g.trims[0], Math.min(g.trims[g.trims.length - 1], trim));
  const pick = (key) => {
    const byTrim = g.tables.map((t) => lerpClamped(t.drafts, t[key], draft));
    return lerp(g.trims, byTrim, clampT);
  };
  return { minGM: pick('minGM'), maxKG: pick('maxKG') };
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

/**
 * GZ curve and criteria.
 * float: equilibrium result; kgo: KG corrected for free surface (KG + ΣFSM/W).
 */
export function stability(model, float, kg, ggo) {
  const kgo = kg + ggo;
  const gom = float.kmt - kgo;
  // Cross curves are indexed by moulded draft.
  const draft = float.draftMoulded;
  const trim = float.trim;
  const angles = [0, ...model.kn.angles.filter((a) => a >= 5)];
  const kn = angles.map((a) => (a === 0 ? 0 : knAt(model, draft, trim, a)));
  const gz = angles.map((a, i) => kn[i] - kgo * Math.sin(a * DEG));
  // Initial slope equals GoM; add a 2° point from it so the spline starts on the tangent.
  const sx = [0, 2, ...angles.slice(1)];
  const sy = [0, gom * Math.sin(2 * DEG), ...gz.slice(1)];
  const f = spline(sx, sy);
  const fr = (rad) => f(rad / DEG);
  const thetaF = floodAngle(model, float.draftMid, trim);
  const lim40 = Math.min(40, thetaF);
  const area30 = simpson(fr, 0, 30 * DEG);
  const area40 = simpson(fr, 0, lim40 * DEG);
  const area3040 = lim40 > 30 ? simpson(fr, 30 * DEG, lim40 * DEG) : 0;
  let maxGz = -Infinity;
  let maxGzAngle = 0;
  const curve = [];
  for (let a = 0; a <= 70.0001; a += 0.5) {
    const v = f(a);
    curve.push({ angle: a, gz: v });
    if (v > maxGz) {
      maxGz = v;
      maxGzAngle = a;
    }
  }
  // Refine the peak with a parabola through its neighbours.
  const k = Math.round(maxGzAngle / 0.5);
  if (k > 0 && k < curve.length - 1) {
    const y0 = curve[k - 1].gz;
    const y1 = curve[k].gz;
    const y2 = curve[k + 1].gz;
    const den = y0 - 2 * y1 + y2;
    if (den < 0) {
      const off = (0.5 * (y0 - y2)) / den;
      maxGzAngle += off * 0.5;
      maxGz = y1 - 0.25 * (y0 - y2) * off;
    }
  }
  let gz30 = -Infinity; // largest GZ at an angle ≥ 30°
  for (const p of curve) if (p.angle >= 30 && p.gz > gz30) gz30 = p.gz;
  const values = { area30, area40, area3040, gz30, maxGzAngle, gom };
  const criteria = IMO_CRITERIA.map((c) => ({ ...c, value: values[c.id], pass: values[c.id] >= c.min }));
  const req = gmRequirement(model, float.draftMid, trim);
  return {
    kg,
    ggo,
    kgo,
    gom,
    points: angles.map((a, i) => ({ angle: a, kn: kn[i], gz: gz[i] })),
    curve,
    maxGz,
    maxGzAngle,
    floodAngle: thetaF,
    criteria,
    allPass: criteria.every((c) => c.pass) && gom >= req.minGM,
    minGM: req.minGM,
    maxKG: req.maxKG,
  };
}

/** Heel angle (deg) from a transverse centre of gravity offset, small-angle with GoM. */
export function listAngle(tcg, gom) {
  if (!(gom > 0)) return Math.sign(tcg) * 90;
  return Math.atan(tcg / gom) / DEG;
}
