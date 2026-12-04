// Table interpolation helpers. Pure functions, no DOM.

/** Index i such that xs[i] <= x < xs[i+1], clamped to [0, n-2]. xs ascending. */
export function bracket(xs, x) {
  let lo = 0;
  let hi = xs.length - 1;
  if (x <= xs[0]) return 0;
  if (x >= xs[hi]) return hi - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Linear interpolation; extrapolates linearly from the end segments. */
export function lerp(xs, ys, x) {
  if (xs.length === 1) return ys[0];
  const i = bracket(xs, x);
  const x0 = xs[i];
  const x1 = xs[i + 1];
  if (x1 === x0) return ys[i];
  return ys[i] + ((x - x0) / (x1 - x0)) * (ys[i + 1] - ys[i]);
}

/** Linear interpolation clamped to the table range. */
export function lerpClamped(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  return lerp(xs, ys, x);
}

/**
 * Bilinear interpolation in a grid values[i][j] with rows on `rows` (e.g. draft)
 * and columns on `cols` (e.g. trim). Extrapolates linearly along both axes.
 */
export function bilinear(rows, cols, values, r, c) {
  const i = bracket(rows, r);
  const fr = (r - rows[i]) / (rows[i + 1] - rows[i]);
  const j = bracket(cols, c);
  const fc = (c - cols[j]) / (cols[j + 1] - cols[j]);
  const v00 = values[i][j];
  const v01 = values[i][j + 1];
  const v10 = values[i + 1][j];
  const v11 = values[i + 1][j + 1];
  const a = v00 + fc * (v01 - v00);
  const b = v10 + fc * (v11 - v10);
  return a + fr * (b - a);
}

/** Trapezoidal integral of samples ys on xs. */
export function trapz(xs, ys) {
  let s = 0;
  for (let i = 1; i < xs.length; i += 1) s += 0.5 * (ys[i] + ys[i - 1]) * (xs[i] - xs[i - 1]);
  return s;
}

/** Cumulative trapezoidal integral, starting at 0. */
export function cumtrapz(xs, ys) {
  const out = new Float64Array(xs.length);
  for (let i = 1; i < xs.length; i += 1) out[i] = out[i - 1] + 0.5 * (ys[i] + ys[i - 1]) * (xs[i] - xs[i - 1]);
  return out;
}

/** Natural cubic spline through (xs, ys); returns an evaluator. */
export function spline(xs, ys) {
  const n = xs.length;
  const h = new Float64Array(n - 1);
  for (let i = 0; i < n - 1; i += 1) h[i] = xs[i + 1] - xs[i];
  const m = new Float64Array(n);
  if (n > 2) {
    const a = new Float64Array(n);
    const b = new Float64Array(n);
    const c = new Float64Array(n);
    const d = new Float64Array(n);
    b[0] = 1;
    b[n - 1] = 1;
    for (let i = 1; i < n - 1; i += 1) {
      a[i] = h[i - 1];
      b[i] = 2 * (h[i - 1] + h[i]);
      c[i] = h[i];
      d[i] = 6 * ((ys[i + 1] - ys[i]) / h[i] - (ys[i] - ys[i - 1]) / h[i - 1]);
    }
    for (let i = 1; i < n; i += 1) {
      const w = a[i] / b[i - 1];
      b[i] -= w * c[i - 1];
      d[i] -= w * d[i - 1];
    }
    m[n - 1] = d[n - 1] / b[n - 1];
    for (let i = n - 2; i >= 0; i -= 1) m[i] = (d[i] - c[i] * m[i + 1]) / b[i];
  }
  return (x) => {
    const i = bracket(xs, x);
    const t = x - xs[i];
    const hi = h[i];
    const slope = (ys[i + 1] - ys[i]) / hi - (hi * (2 * m[i] + m[i + 1])) / 6;
    return ys[i] + slope * t + (m[i] / 2) * t * t + ((m[i + 1] - m[i]) / (6 * hi)) * t * t * t;
  };
}
