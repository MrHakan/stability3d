// Wave bending: (1) educational trochoidal wave balance, (2) IACS UR S11 rule wave loads.

import { trapz } from './interp.js';
import { kNmToTm, kNToT } from './units.js';
import { buoyancyCurve, checkPoints, shearAndMoment } from './strength.js';

/** Trochoidal wave elevation (m) relative to the orbit centre line, crest at x = crestX. */
export function trochoid(length, height, crestX = 0) {
  const R = length / (2 * Math.PI);
  const r = height / 2;
  const k = r / R;
  return (x) => {
    let u = (x - crestX) / length;
    u -= Math.round(u); // fold to one wavelength around the crest
    const target = (u * length) / R; // θ − k sin θ = target
    let th = target;
    for (let i = 0; i < 20; i += 1) {
      const f = th - k * Math.sin(th) - target;
      th -= f / (1 - k * Math.cos(th));
      if (Math.abs(f) < 1e-10) break;
    }
    // Shift so that the mean level of the profile is zero.
    return r * Math.cos(th) + (r * r) / (2 * R);
  };
}

/**
 * Balance the ship statically on a trochoidal wave (crest amidships for hog, trough for sag),
 * keeping displacement and LCG, then integrate shear force and bending moment.
 * The wave changes the still-water buoyancy curve by the Bonjean difference between the wave
 * profile and the still waterline, so still-water and wave results share the same corrections.
 */
export function waveBalance(model, loaded, float, still, opts = {}) {
  const xs = still.x;
  const L = model.lbp;
  const length = opts.length ?? L;
  const height = opts.height ?? L / 20;
  const crest = opts.mode === 'sag' ? (opts.crestX ?? 0) + length / 2 : (opts.crestX ?? 0);
  const eta = trochoid(length, height, crest);
  const W = loaded.displacement;
  const wl0 = (x) => float.draftMoulded + (float.trim * x) / L;
  const b0 = buoyancyCurve(model, xs, wl0);
  const momentOf = (b) => trapz(xs, Float64Array.from(xs, (x, i) => x * b[i]));
  const B0 = trapz(xs, b0);
  const M0 = momentOf(b0);
  const evalAt = (dd, dt) => {
    const b = buoyancyCurve(model, xs, (x) => wl0(x) + dd + (dt * x) / L + eta(x));
    return { b, B: trapz(xs, b) - B0, M: momentOf(b) - M0 };
  };
  let dd = 0;
  let dt = 0;
  let s = evalAt(dd, dt);
  let iterations = 0;
  for (; iterations < 30; iterations += 1) {
    if (Math.abs(s.B) < W * 1e-7 && Math.abs(s.M) < W * 1e-5) break;
    const e = 1e-3;
    const sd = evalAt(dd + e, dt);
    const st = evalAt(dd, dt + e);
    const a11 = (sd.B - s.B) / e;
    const a12 = (st.B - s.B) / e;
    const a21 = (sd.M - s.M) / e;
    const a22 = (st.M - s.M) / e;
    const det = a11 * a22 - a12 * a21;
    if (!det) break;
    dd -= (s.B * a22 - s.M * a12) / det;
    dt -= (a11 * s.M - a21 * s.B) / det;
    s = evalAt(dd, dt);
  }
  const b = Float64Array.from(xs, (_, i) => still.buoyancy[i] + s.b[i] - b0[i]);
  const res = shearAndMoment(xs, still.weight, b, W, null, loaded.lcg);
  const B = trapz(xs, b);
  return {
    mode: opts.mode,
    length,
    height,
    crestX: crest,
    eta: Float64Array.from(xs, (x) => eta(x)),
    draftMoulded: float.draftMoulded + dd,
    trim: float.trim + dt,
    iterations,
    // Residuals of the balanced wave buoyancy before scaling: tonnes, and metres of LCB − LCG.
    conservation: {
      displacement: B - W,
      lcg: momentOf(b) / B - loaded.lcg,
    },
    balance: res.balance,
    x: xs,
    buoyancy: res.buoyancy,
    load: res.load,
    sf: res.sf,
    bm: res.bm,
    closure: res.closure,
    // Judged against still-water permissible + rule wave load when the rule result is supplied.
    points: checkPoints(model, xs, res.sf, res.bm, opts.rule ?? null),
  };
}

// ── IACS UR S11 ────────────────────────────────────────────────────────────
// Wave bending moment and shear force for ships with 90 m ≤ L ≤ 500 m (formulas in kN·m / kN).

export function waveCoefficient(L) {
  if (L < 90) throw new Error('UR S11 wave coefficient applies for L ≥ 90 m');
  if (L <= 300) return 10.75 - ((300 - L) / 100) ** 1.5;
  if (L <= 350) return 10.75;
  return 10.75 - ((L - 350) / 150) ** 1.5;
}

/** Piecewise-linear distribution through (position/L, value) points, zero outside [0, 1]. */
function piecewise(points) {
  return (s) => {
    if (s <= 0 || s >= 1) return 0;
    for (let i = 1; i < points.length; i += 1) {
      const [x0, y0] = points[i - 1];
      const [x1, y1] = points[i];
      if (s <= x1) return y0 + ((s - x0) / (x1 - x0)) * (y1 - y0);
    }
    return 0;
  };
}

export function ruleWave(model, xs) {
  const L = model.lbp; // rule length taken as LBP for this educational model
  const B = model.breadth;
  const h = model.hydro;
  const T = model.ship.scantlingDraft;
  const cbRaw = h.cb ? h.cb[h.draft.findIndex((d) => d >= T)] : 0.83;
  const Cb = Math.max(0.6, cbRaw);
  const C = waveCoefficient(L);
  const M = piecewise([
    [0, 0],
    [0.4, 1],
    [0.65, 1],
    [1, 0],
  ]);
  const m = (190 * Cb) / (110 * (Cb + 0.7));
  const F1 = piecewise([
    [0, 0],
    [0.2, 0.92 * m],
    [0.3, 0.92 * m],
    [0.4, 0.7],
    [0.6, 0.7],
    [0.7, 1.0],
    [0.85, 1.0],
    [1, 0],
  ]);
  const F2 = piecewise([
    [0, 0],
    [0.2, 0.92],
    [0.3, 0.92],
    [0.4, 0.7],
    [0.6, 0.7],
    [0.7, m],
    [0.85, m],
    [1, 0],
  ]);
  const n = xs.length;
  const hog = new Float64Array(n);
  const sag = new Float64Array(n);
  const qPos = new Float64Array(n);
  const qNeg = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const s = (xs[i] + model.mid) / L; // from AP
    hog[i] = kNmToTm(190 * M(s) * C * L * L * B * Cb * 1e-3);
    sag[i] = kNmToTm(-110 * M(s) * C * L * L * B * (Cb + 0.7) * 1e-3);
    qPos[i] = kNToT(30 * F1(s) * C * L * B * (Cb + 0.7) * 1e-2);
    qNeg[i] = kNToT(-30 * F2(s) * C * L * B * (Cb + 0.7) * 1e-2);
  }
  return { L, B, Cb, C, hog, sag, sfPos: qPos, sfNeg: qNeg, midHog: kNmToTm(190 * C * L * L * B * Cb * 1e-3), midSag: kNmToTm(-110 * C * L * L * B * (Cb + 0.7) * 1e-3) };
}

