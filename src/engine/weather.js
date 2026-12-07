// Severe wind and rolling criterion (weather criterion), IMO 2008 IS Code part A 2.3.
// The booklet carries no windage profile, so the lateral area and its lever are inputs; the
// default is a stated teaching estimate, not ship data.

import { lerp, lerpClamped } from './interp.js';
import { deckEdgeAngle } from './stability.js';
import { DEG, GRAVITY } from './units.js';

/** Wind pressure (N/m²) of the IS Code: 504 Pa, about 26 m/s. */
export const WIND_PRESSURE = 504;

// IS Code 2.3.4 tables (linear interpolation between entries).
const X1 = { x: [2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 3.0, 3.1, 3.2, 3.4, 3.5], y: [1.0, 0.98, 0.96, 0.95, 0.93, 0.91, 0.9, 0.88, 0.86, 0.82, 0.8] };
const X2 = { x: [0.45, 0.5, 0.55, 0.6, 0.65, 0.7], y: [0.75, 0.82, 0.89, 0.95, 0.97, 1.0] };
const K = { x: [0, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0], y: [1.0, 0.98, 0.95, 0.88, 0.79, 0.74, 0.72, 0.7] };
const S = { x: [6, 7, 8, 12, 14, 16, 18, 20], y: [0.1, 0.098, 0.093, 0.065, 0.053, 0.044, 0.038, 0.035] };

export const factorX1 = (bOverD) => lerpClamped(X1.x, X1.y, bOverD);
export const factorX2 = (cb) => lerpClamped(X2.x, X2.y, cb);
export const factorK = (akRatio) => lerpClamped(K.x, K.y, akRatio);
export const factorS = (period) => lerpClamped(S.x, S.y, period);

/** Default teaching windage: superstructure, funnel and deck gear above the upper deck. */
export const DEFAULT_WINDAGE = { superArea: 650, superHeight: 9, bilgeKeelArea: 0 };

/** Plausible input bounds for the weather-criterion tool on this reference tanker. */
export const WEATHER_LIMITS = {
  superArea: [0, 10000], // m² lateral superstructure area above upper deck (LOA 274.5 m)
  superHeight: [0, 50], // m centroid height above upper deck
  bilgeKeelArea: [0, 1000], // m² total bilge-keel area Ak
};

/** Input problems as short messages ([] when the input can be worked). */
export function weatherInputProblems({ superArea, superHeight, bilgeKeelArea }) {
  const out = [];
  const fin = (v) => typeof v === 'number' && Number.isFinite(v);
  const [minA, maxA] = WEATHER_LIMITS.superArea;
  const [minH, maxH] = WEATHER_LIMITS.superHeight;
  const [minAk, maxAk] = WEATHER_LIMITS.bilgeKeelArea;
  if (!fin(superArea) || superArea < minA) out.push('superstructure area missing or negative');
  else if (superArea > maxA) out.push(`superstructure area above ${maxA.toLocaleString('en-GB')} m²`);
  if (!fin(superHeight) || superHeight < minH) out.push('centroid height missing or negative');
  else if (superHeight > maxH) out.push(`centroid height above ${maxH} m`);
  if (!fin(bilgeKeelArea) || bilgeKeelArea < minAk) out.push('bilge-keel area missing or negative');
  else if (bilgeKeelArea > maxAk) out.push(`bilge-keel area above ${maxAk.toLocaleString('en-GB')} m²`);
  return out;
}

/**
 * Lateral windage area A (m²) and its centroid height above the baseline for a moulded draft:
 * the hull side between the waterline and the upper deck over the overall length, plus an
 * assumed superstructure area whose centroid stands superHeight above the deck.
 */
export function estimateWindage(model, draft, { superArea = DEFAULT_WINDAGE.superArea, superHeight = DEFAULT_WINDAGE.superHeight } = {}) {
  const D = model.depth;
  const hullArea = Math.max(0, model.ship.loa * (D - draft));
  const hullZ = draft + (D - draft) / 2;
  const area = hullArea + superArea;
  const z = area > 0 ? (hullArea * hullZ + superArea * (D + superHeight)) / area : draft;
  return { area, z, hullArea, superArea };
}

/** Simpson integral of f(φ in degrees) over [a, b], result in m·rad. */
function integrate(f, a, b, n = 200) {
  if (!(b > a)) return 0;
  const h = (b - a) / n;
  let s = f(a) + f(b);
  for (let i = 1; i < n; i += 1) s += f(a + i * h) * (i % 2 ? 4 : 2);
  return ((s * h) / 3) * DEG;
}

/** First angle in [from, to] where g changes sign from negative to ≥ 0 (0.1° scan + bisection), or null. */
function crossing(g, from, to) {
  let a = from;
  let ga = g(a);
  if (ga >= 0) return from;
  for (let b = from + 0.1; b <= to + 1e-9; b += 0.1) {
    const gb = g(b);
    if (gb >= 0) {
      let lo = a;
      let hi = b;
      for (let i = 0; i < 40; i += 1) {
        const mid = (lo + hi) / 2;
        if (g(mid) >= 0) hi = mid;
        else lo = mid;
      }
      return (lo + hi) / 2;
    }
    a = b;
    ga = gb;
  }
  return null;
}

/**
 * GZ (m) at any heel in −70…70° from an engine stability result. Positive angles heel towards
 * the low side (the side the wind pushes the ship to); the curve is mirrored for the other side.
 */
export function gzFunction(stab) {
  const angles = stab.curve.map((p) => p.angle);
  const off = Math.abs(stab.tcg ?? 0);
  const upright = stab.curve.map((p) => p.gz + off * Math.cos(p.angle * DEG));
  return (phi) => Math.sign(phi) * lerp(angles, upright, Math.abs(phi)) - off * Math.cos(phi * DEG);
}

/**
 * Weather criterion for a computed condition.
 * windage: { area (m²), z (m above baseline) } or omitted for the teaching estimate;
 * bilgeKeelArea: total bilge-keel area Ak (m²), 0 = none (k = 1.0).
 */
export function weatherCriterion(model, result, { windage, bilgeKeelArea = DEFAULT_WINDAGE.bilgeKeelArea, superArea, superHeight } = {}) {
  const fl = result.float;
  const st = result.stability;
  const W = fl.displacement;
  const d = fl.draftMoulded;
  const B = model.breadth;
  const L = model.lbp; // waterline length taken as LBP
  const wind = windage ?? estimateWindage(model, d, { superArea, superHeight });
  const Z = wind.z - d / 2; // lever to half the mean draft
  const lw1 = (WIND_PRESSURE * wind.area * Z) / (1000 * GRAVITY * W);
  const lw2 = 1.5 * lw1;

  const gom = st.gom; // roll period: GM corrected for free surface (IS Code 2.3.4)
  const kg = st.kg; // OG = KG − d with the solid KG (IS Code 2.3.4)
  const cb = lerp(model.hydro.draft, model.hydro.cb, d);
  const bOverD = B / d;
  const OG = kg - d;
  const r = 0.73 + (0.6 * OG) / d;
  const C = 0.373 + 0.023 * bOverD - 0.043 * (L / 100);
  const period = gom > 0 ? (2 * C * B) / Math.sqrt(gom) : Infinity;
  const akRatio = (bilgeKeelArea * 100) / (L * B);
  const x1 = factorX1(bOverD);
  const x2 = factorX2(cb);
  const k = factorK(akRatio);
  const s = factorS(period);
  const phi1 = 109 * k * x1 * x2 * Math.sqrt(Math.max(0, r * s));

  const gz = gzFunction(st);
  const thetaF = st.floodAngle;
  // The table rows are keyed by moulded draft (its 16.000 m row prints 18.01° at the matching displacement).
  const deckEdge = deckEdgeAngle(model, fl.draftMoulded, fl.trim);
  const phi0 = crossing((p) => gz(p) - lw1, -10, 70);
  const phiLimit = Math.min(16, 0.8 * deckEdge);
  const rise = crossing((p) => gz(p) - lw2, -10, 70); // first intercept of lw2
  let phiC = null;
  if (rise !== null) {
    const fall = crossing((p) => lw2 - gz(p), rise + 0.2, 70);
    phiC = fall;
  }
  const phi2 = Math.min(50, thetaF, phiC ?? 90);
  const start = phi0 === null ? null : phi0 - phi1;
  const areaA = rise === null || start === null ? null : integrate((p) => lw2 - gz(p), start, rise);
  const areaB = rise === null ? 0 : integrate((p) => gz(p) - lw2, rise, phi2);
  const warnings = [];
  if (!(bOverD < 3.5)) warnings.push('B/d ≥ 3.5');
  if (kg / d - 1 < -0.3 || kg / d - 1 > 0.5) warnings.push('KG/d − 1 outside −0.3…0.5');
  if (!(period < 20)) warnings.push('roll period 20 s or more');
  if (!(gom > 0)) warnings.push('GoM not positive');
  // No finite roll period without positive GoM: the criterion cannot be passed.
  const passHeel = gom > 0 && phi0 !== null && phi0 <= phiLimit;
  const passArea = gom > 0 && areaA !== null && areaB >= areaA;
  return {
    wind: { ...wind, Z, pressure: WIND_PRESSURE },
    lw1,
    lw2,
    phi0,
    phiLimit,
    phi1,
    phi2,
    phiC,
    rise,
    thetaF,
    deckEdge,
    areaA,
    areaB,
    factors: { x1, x2, k, s, r, OG, cb, bOverD, C, period, akRatio },
    passHeel,
    passArea,
    pass: passHeel && passArea,
    warnings,
  };
}
