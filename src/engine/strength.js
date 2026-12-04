// Longitudinal strength: weight, buoyancy and load curves; shear force and bending moment.
// Booklet sign convention: bending moment positive = hogging. Shear force sign follows the booklet's
// condition printouts (calibrated against the light ship condition in tests/engine).

import { cumtrapz, lerp, spline, trapz } from './interp.js';

export const GRID_STEP = 0.25; // m

/** Longitudinal grid from the aft end to the forward end. */
export function grid(model, step = GRID_STEP) {
  const { aft, fwd } = model.ends;
  const n = Math.round((fwd - aft) / step) + 1;
  const xs = new Float64Array(n);
  for (let i = 0; i < n; i += 1) xs[i] = aft + ((fwd - aft) * i) / (n - 1);
  return xs;
}

/**
 * Spread a weight over [xa, xf] so that its centroid is at lcg.
 * Trapezoid when the centroid is within the middle third, otherwise a uniform block centred on lcg.
 */
export function addWeight(xs, w, xa, xf, weight, lcg) {
  if (!(weight > 0)) return;
  let a = xa;
  let b = xf;
  let L = b - a;
  let m = (a + b) / 2;
  let e = lcg - m;
  if (L <= 0) {
    a = lcg - 0.5;
    b = lcg + 0.5;
    L = 1;
    m = lcg;
    e = 0;
  } else if (Math.abs(e) > L / 6) {
    const half = Math.max(0.25, Math.min(lcg - xa, xf - lcg));
    a = lcg - half;
    b = lcg + half;
    L = b - a;
    m = lcg;
    e = 0;
  }
  const base = weight / L;
  const slope = (12 * weight * e) / (L * L * L);
  // Integrate exactly per grid cell so narrow items keep their full weight.
  const step = xs[1] - xs[0];
  const x0 = xs[0];
  const i0 = Math.max(0, Math.floor((a - x0) / step));
  const i1 = Math.min(xs.length - 1, Math.ceil((b - x0) / step));
  for (let i = i0; i <= i1; i += 1) {
    const lo = Math.max(a, xs[i] - step / 2);
    const hi = Math.min(b, xs[i] + step / 2);
    if (hi <= lo) continue;
    const c = (lo + hi) / 2;
    w[i] += ((base + slope * (c - m)) * (hi - lo)) / step;
  }
}

/**
 * Two uniform blocks split at a bulkhead frame, sized so that the item keeps its LCG.
 * Used for tanks that run through the engine-room forward bulkhead, where the tank section
 * changes abruptly. Returns false when no non-negative split exists.
 */
export function addSplit(xs, w, xa, xf, xs0, weight, lcg) {
  const c1 = (xa + xs0) / 2;
  const c2 = (xs0 + xf) / 2;
  const f = (lcg - c1) / (c2 - c1);
  if (!(f >= 0 && f <= 1)) return false;
  addWeight(xs, w, xa, xs0, weight * (1 - f), c1);
  addWeight(xs, w, xs0, xf, weight * f, c2);
  return true;
}

/** Weight curve w(x) in t/m for the lightship plus loaded items. */
export function weightCurve(model, xs, loaded) {
  const w = new Float64Array(xs.length);
  for (const it of model.lightship.items) addWeight(xs, w, it.xAft, it.xFwd, it.weight, it.lcg);
  const splits = model.splitX ?? [];
  for (const it of loaded.items) {
    const cut = it.kind === 'tank' ? splits.find((x) => x > it.xAft + 0.5 && x < it.xFwd - 0.5) : undefined;
    if (cut !== undefined && addSplit(xs, w, it.xAft, it.xFwd, cut, it.weight, it.lcg)) continue;
    addWeight(xs, w, it.xAft, it.xFwd, it.weight, it.lcg);
  }
  return w;
}

/** Bonjean section area (m², moulded) at station s for a local draft h above base. */
function stationArea(s, h) {
  if (h <= 0) return 0;
  if (h >= s.h[s.h.length - 1]) return s.area[s.area.length - 1];
  return lerp(s.h, s.area, h);
}

/**
 * Raw buoyancy curve b(x) in t/m for a waterline given as a function waterline(x) → local draft.
 * Stations span AP–FP; outside them the section area is taken as zero.
 */
export function buoyancyCurve(model, xs, waterline) {
  const st = model.stations;
  const sx = st.map((s) => s.x);
  // Section areas at each station's local draft, then a cubic spline along the length.
  const areas = st.map((s) => stationArea(s, waterline(s.x)));
  const f = spline(sx, areas);
  const b = new Float64Array(xs.length);
  const x0 = sx[0];
  const x1 = sx[sx.length - 1];
  for (let i = 0; i < xs.length; i += 1) {
    const x = xs[i];
    if (x < x0 || x > x1) continue;
    b[i] = Math.max(0, f(x)) * model.rho;
  }
  return b;
}

/**
 * The Bonjean table covers AP–FP only. Displacement outside it (stern overhang, bulbous bow)
 * is restored as two uniform end blocks sized so that total buoyancy = W and its centroid = LCG.
 * aft = [xa0, xa1], fwd = [xf0, xf1] in metres from midship.
 */
export function endCorrection(xs, b, W, lcg, aftRange, fwdRange) {
  const lo = xs[0];
  const hi = xs[xs.length - 1];
  const aft = [Math.max(lo, aftRange[0]), Math.min(hi, aftRange[1])];
  const fwd = [Math.max(lo, fwdRange[0]), Math.min(hi, fwdRange[1])];
  const B = trapz(xs, b);
  const M = trapz(xs, Float64Array.from(xs, (x, i) => x * b[i]));
  const dB = W - B;
  const dM = W * lcg - M;
  const xa = (aft[0] + aft[1]) / 2;
  const xf = (fwd[0] + fwd[1]) / 2;
  let f = (dM - dB * xa) / (xf - xa);
  let a = dB - f;
  if (dB <= 0) return b;
  if (a < 0) {
    a = 0;
    f = dB;
  } else if (f < 0) {
    f = 0;
    a = dB;
  }
  const out = Float64Array.from(b);
  const step = xs[1] - xs[0];
  const put = (lo, hi, total) => {
    if (!(total > 0)) return;
    const per = total / (hi - lo);
    for (let i = 0; i < xs.length; i += 1) {
      const c0 = Math.max(lo, xs[i] - step / 2);
      const c1 = Math.min(hi, xs[i] + step / 2);
      if (c1 > c0) out[i] += (per * (c1 - c0)) / step;
    }
  };
  put(aft[0], aft[1], a);
  put(fwd[0], fwd[1], f);
  return out;
}

/**
 * Shear force and bending moment from weight and buoyancy curves.
 * Buoyancy is first scaled to the displacement; residual end values are removed by a linear
 * correction and reported as closure errors. `balance` reports the buoyancy centroid against `lcg`
 * before that correction, so an unbalanced curve cannot be hidden by it.
 */
export function shearAndMoment(xs, w, b, W, ends = null, lcg = ends?.lcg ?? null) {
  const n = xs.length;
  let bb = b;
  if (ends) bb = endCorrection(xs, b, W, ends.lcg, ends.aft, ends.fwd);
  const B = trapz(xs, bb);
  const scale = B > 0 ? W / B : 1;
  const q = new Float64Array(n);
  for (let i = 0; i < n; i += 1) q[i] = w[i] - bb[i] * scale;
  const sfRaw = cumtrapz(xs, q);
  const x0 = xs[0];
  const span = xs[n - 1] - x0;
  const sfEnd = sfRaw[n - 1];
  const sf = new Float64Array(n);
  for (let i = 0; i < n; i += 1) sf[i] = sfRaw[i] - (sfEnd * (xs[i] - x0)) / span;
  const bmRaw = cumtrapz(xs, sf);
  const bmEnd = bmRaw[n - 1];
  const bm = new Float64Array(n);
  // q = w − b integrated from aft gives hogging positive, matching the booklet.
  for (let i = 0; i < n; i += 1) bm[i] = bmRaw[i] - (bmEnd * (xs[i] - x0)) / span;
  const buoyancy = new Float64Array(n);
  for (let i = 0; i < n; i += 1) buoyancy[i] = bb[i] * scale;
  const lcb = B > 0 ? trapz(xs, Float64Array.from(xs, (x, i) => x * bb[i])) / B : 0;
  const balance = { lcb, lcbError: lcg == null ? 0 : lcb - lcg };
  return { sf, bm, buoyancy, load: q, scale, closure: { sf: sfEnd, bm: bmEnd }, balance };
}

function extremes(xs, ys) {
  let maxV = -Infinity;
  let minV = Infinity;
  let maxX = 0;
  let minX = 0;
  for (let i = 0; i < xs.length; i += 1) {
    if (ys[i] > maxV) {
      maxV = ys[i];
      maxX = xs[i];
    }
    if (ys[i] < minV) {
      minV = ys[i];
      minX = xs[i];
    }
  }
  return { max: maxV, maxX, min: minV, minX };
}

const pct = (value, pos, neg) => {
  const lim = value >= 0 ? pos : neg;
  return lim ? (Math.abs(value) / Math.abs(lim)) * 100 : null;
};

/**
 * SF and BM at the booklet check frames with their permissible values.
 * With `rule` (a ruleWave() result) the permissible values become still-water permissible + rule wave
 * load at the same position — the design envelope a wave case is judged against. UR S11 shear signs are
 * mapped onto the booklet's (positive wave shear Fw added to the positive limit, negative to the negative one).
 */
export function checkPoints(model, xs, sf, bm, rule = null) {
  const sfBy = new Map(model.limits.sf.map((r) => [r.frame, r]));
  return model.limits.bm.map((r) => {
    const s = sfBy.get(r.frame);
    const sfv = lerp(xs, sf, r.x);
    const bmv = lerp(xs, bm, r.x);
    const wHog = rule ? lerp(xs, rule.hog, r.x) : 0;
    const wSag = rule ? lerp(xs, rule.sag, r.x) : 0;
    const wPos = rule ? Math.abs(lerp(xs, rule.sfPos, r.x)) : 0;
    const wNeg = rule ? -Math.abs(lerp(xs, rule.sfNeg, r.x)) : 0;
    // Harbour limits are still-water values: a wave case is judged only against the seagoing envelope.
    const allow = {
      bmSea: [r.seaHog + wHog, -r.seaSag + wSag],
      bmPort: rule ? null : [r.portHog, -r.portSag],
      sfSea: s ? [s.seaPos + wPos, -s.seaNeg + wNeg] : null,
      sfPort: s && !rule ? [s.portPos, -s.portNeg] : null,
    };
    return {
      frame: r.frame,
      x: r.x,
      sf: sfv,
      bm: bmv,
      bmPctSea: pct(bmv, ...allow.bmSea),
      bmPctPort: allow.bmPort ? pct(bmv, ...allow.bmPort) : null,
      sfPctSea: s ? pct(sfv, ...allow.sfSea) : null,
      sfPctPort: allow.sfPort ? pct(sfv, ...allow.sfPort) : null,
      allow,
    };
  });
}

/**
 * Length (m) of the two end blocks, measured inwards from the hull ends, that restore the
 * buoyancy the Bonjean stations miss (stern overhang, bulb) and close the moment balance.
 * Calibrated once against all booklet loading conditions (see docs/VALIDATION.md); not a booklet value.
 */
/** Buoyancy centroid allowed to miss LCG (m) before a strength result is flagged as unbalanced. */
export const BALANCE_TOLERANCE = 0.1;

export const END_BLOCK_LENGTH = 20;

/** End blocks at the aft and forward ends of the hull. */
export function endBlocks(model, lcg) {
  const { aft, fwd } = model.ends;
  return { lcg, aft: [aft, aft + END_BLOCK_LENGTH], fwd: [fwd - END_BLOCK_LENGTH, fwd] };
}

/** Full still-water strength result for a floating position (booklet hydrostatic waterline). */
export function strength(model, loaded, float, xs = grid(model)) {
  const w = weightCurve(model, xs, loaded);
  const W = loaded.displacement;
  const b = buoyancyCurve(model, xs, (x) => float.draftMoulded + (float.trim * x) / model.lbp);
  const res = shearAndMoment(xs, w, b, W, endBlocks(model, loaded.lcg));
  const points = checkPoints(model, xs, res.sf, res.bm);
  const worst = (key) => points.reduce((m, p) => Math.max(m, p[key] ?? 0), 0);
  return {
    x: xs,
    weight: w,
    buoyancy: res.buoyancy,
    load: res.load,
    sf: res.sf,
    bm: res.bm,
    buoyancyScale: res.scale,
    balance: res.balance,
    closure: {
      sf: res.closure.sf,
      bm: res.closure.bm,
      sfPct: (Math.abs(res.closure.sf) / loaded.displacement) * 100,
    },
    sfExt: extremes(xs, res.sf),
    bmExt: extremes(xs, res.bm),
    points,
    worst: {
      bmSea: worst('bmPctSea'),
      sfSea: worst('sfPctSea'),
      bmPort: worst('bmPctPort'),
      sfPort: worst('sfPctPort'),
    },
  };
}
