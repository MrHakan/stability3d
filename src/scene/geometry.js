// Hull and tank geometry derived from the booklet data. Pure functions — used by the plan view,
// the 3D scene and the tests. Coordinates: x from midship (aft −), y from centre line (port −),
// z above base line.

import { lerp } from '../engine/interp.js';

const WING = 3.0; // m, approximate wing-tank width of the double hull (display only)
const DOUBLE_BOTTOM = 3.0; // m, approximate double-bottom height (display only)

/**
 * Half-breadth table from the Bonjean sections: b(z) = ½ dA/dz, smoothed and clamped to B/2.
 * Returns { xs: station x, zs: heights, half: [station][height] }.
 */
export function hullSections(model, zs = null) {
  const st = model.stations;
  const B2 = model.breadth / 2;
  const heights = zs ?? Array.from({ length: 25 }, (_, i) => (i / 24) * model.depth);
  const half = st.map((s) => {
    const raw = heights.map((z) => {
      const dz = 0.5;
      const z0 = Math.max(0, z - dz);
      const z1 = Math.min(s.h[s.h.length - 1], z + dz);
      if (z1 <= z0) return 0;
      const a0 = lerp(s.h, s.area, z0);
      const a1 = lerp(s.h, s.area, z1);
      return Math.max(0, Math.min(B2, (a1 - a0) / (z1 - z0) / 2));
    });
    // Sections do not narrow upwards above the waterline region on this hull: keep the running max
    // from the design waterline up, which removes rounding noise at the deck.
    const k = heights.findIndex((z) => z >= 16);
    for (let i = Math.max(1, k); i < raw.length; i += 1) raw[i] = Math.max(raw[i], raw[i - 1]);
    return raw;
  });
  return { xs: st.map((s) => s.x), zs: heights, half };
}

/** Deck outline (plan view) as half-breadths along x, closed at the ship's ends. */
export function deckOutline(model, n = 80) {
  const sec = hullSections(model);
  const top = sec.half.map((h) => h[h.length - 1]);
  const { aft, fwd } = model.ends;
  const xs = [];
  const ys = [];
  for (let i = 0; i <= n; i += 1) {
    const x = aft + ((fwd - aft) * i) / n;
    let y;
    if (x < sec.xs[0]) {
      // Transom stern: smooth quadratic tuck aft of AP, staying broad at the deck.
      const t = (sec.xs[0] - x) / (sec.xs[0] - aft);
      y = top[0] * (1 - 0.28 * t * t);
    } else if (x > sec.xs[sec.xs.length - 1]) {
      // Pointed bow: gentle convex stem curve closing to zero at the forward end.
      const t = (x - sec.xs[sec.xs.length - 1]) / (fwd - sec.xs[sec.xs.length - 1]);
      y = t >= 1 ? 0 : top[top.length - 1] * (1 - t ** 1.35);
    } else {
      y = lerp(sec.xs, top, x);
    }
    xs.push(x);
    ys.push(Math.max(0, y));
  }
  return { xs, ys };
}

const isWingBallast = (t) => /^no-\d-w-b-t-[ps]$/.test(t.id);
const sideOf = (t) => (t.id.endsWith('-p') ? -1 : t.id.endsWith('-s') ? 1 : Math.sign(t.tcg) || 0);

/**
 * Display boxes for a tank: [{ x0, x1, y0, y1, z0, z1 }]. Wing ballast tanks are L-shaped
 * (wing + double bottom); cargo tanks run from the centre line to the inner hull.
 */
export function tankBoxes(model, t) {
  const B2 = model.breadth / 2;
  const tbl = t.table;
  const z0 = tbl ? tbl.level[0] : Math.max(0, t.vcg - 2);
  const z1 = tbl ? tbl.level[tbl.level.length - 1] : t.vcg + 2;
  const x0 = t.xAft;
  const x1 = t.xFwd;
  const s = sideOf(t);
  if (t.group === 'cargo') {
    const outer = Math.min(B2 - WING, 2 * Math.abs(t.tcg));
    return [{ x0, x1, y0: s < 0 ? -outer : 0, y1: s < 0 ? 0 : outer, z0: Math.max(z0, DOUBLE_BOTTOM), z1: Math.min(z1, model.depth) }];
  }
  if (isWingBallast(t)) {
    const inner = B2 - WING;
    return [
      { x0, x1, y0: s < 0 ? -B2 : inner, y1: s < 0 ? -inner : B2, z0: 0, z1: model.depth },
      { x0, x1, y0: s < 0 ? -inner : 0, y1: s < 0 ? 0 : inner, z0: 0, z1: DOUBLE_BOTTOM },
    ];
  }
  const h = Math.max(0.5, z1 - z0);
  const len = Math.max(0.5, x1 - x0);
  const width = Math.min(model.breadth, Math.max(1, t.capacity / (len * h)));
  const yc = t.tcg;
  return [{ x0, x1, y0: yc - width / 2, y1: yc + width / 2, z0, z1 }];
}

/** Liquid surface height (z above base) for a tank state; falls back to a proportional level. */
export function liquidLevel(t, state, boxes) {
  if (!state || !(state.volume > 0)) return null;
  if (state.level != null) return state.level;
  const z0 = Math.min(...boxes.map((b) => b.z0));
  const z1 = Math.max(...boxes.map((b) => b.z1));
  return z0 + (state.volume / t.capacity) * (z1 - z0);
}

/**
 * Vertical deflection of the hull girder (m) from a bending moment curve:
 * w'' = −M / (E·I), with w = 0 at AP and FP. Positive = upwards.
 */
export const E_STEEL = 206e9; // Pa
export const I_MIDSHIP = 400; // m⁴, assumed (educational estimate, not a booklet value)

export function deflection(xs, bmTm, ap, fp, EI = E_STEEL * I_MIDSHIP) {
  const n = xs.length;
  const g = 9.81 * 1000; // t·m → N·m
  const slope = new Float64Array(n);
  const w = new Float64Array(n);
  // Hogging (positive BM) bends the ends down relative to the middle: w'' = −M/EI.
  for (let i = 1; i < n; i += 1) {
    const dx = xs[i] - xs[i - 1];
    const k0 = (-bmTm[i - 1] * g) / EI;
    const k1 = (-bmTm[i] * g) / EI;
    slope[i] = slope[i - 1] + 0.5 * (k0 + k1) * dx;
  }
  for (let i = 1; i < n; i += 1) w[i] = w[i - 1] + 0.5 * (slope[i - 1] + slope[i]) * (xs[i] - xs[i - 1]);
  // Remove rigid-body motion so that w(AP) = w(FP) = 0.
  const wa = lerp(xs, w, ap);
  const wf = lerp(xs, w, fp);
  for (let i = 0; i < n; i += 1) w[i] -= wa + ((wf - wa) * (xs[i] - ap)) / (fp - ap);
  return w;
}
