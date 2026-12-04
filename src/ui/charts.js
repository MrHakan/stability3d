// 2D charts on <canvas>: shear force & bending moment with permissible envelopes, load curves and GZ.
// Colours come from CSS custom properties so the theme lives in styles.css.

const css = (el, name, fallback) => getComputedStyle(el).getPropertyValue(name).trim() || fallback;

function theme(el) {
  return {
    text: css(el, '--chart-text', '#a3abbb'),
    grid: css(el, '--chart-grid', 'rgba(163,171,187,0.12)'),
    axis: css(el, '--chart-axis', 'rgba(163,171,187,0.35)'),
    sf: css(el, '--chart-sf', '#62cfe9'),
    bm: css(el, '--chart-bm', '#e2a33e'),
    wave: css(el, '--chart-wave', '#c084fc'),
    weight: css(el, '--chart-weight', '#e5484d'),
    buoyancy: css(el, '--chart-buoyancy', '#62cfe9'),
    load: css(el, '--chart-load', '#e9edf4'),
    envelope: css(el, '--chart-envelope', 'rgba(76,195,138,0.13)'),
    envelopeLine: css(el, '--chart-envelope-line', 'rgba(76,195,138,0.55)'),
    rule: css(el, '--chart-rule', 'rgba(233,237,244,0.45)'),
    ok: css(el, '--ok', '#4cc38a'),
    warn: css(el, '--warn', '#e2a33e'),
    err: css(el, '--err', '#e5484d'),
    area1: css(el, '--chart-area-1', 'rgba(98,207,233,0.22)'),
    area2: css(el, '--chart-area-2', 'rgba(226,163,62,0.22)'),
    font: css(el, '--chart-font', '11px system-ui, sans-serif'),
  };
}

/** Prepare a canvas for crisp drawing; returns ctx and CSS-pixel size. */
function setup(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

function niceStep(range, target = 5) {
  const raw = range / target;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m >= 5 ? 10 : m >= 2 ? 5 : m >= 1 ? 2 : 1) * p;
}

const fmtNum = (v) => {
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${Math.round(v / 1e3)}k`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return `${+v.toFixed(2)}`;
};

/** One plot area with its own y scale. */
function panel(ctx, t, box, xDom, yDom, { title, xTicks = [], yLabel }) {
  const sx = (x) => box.x + ((x - xDom[0]) / (xDom[1] - xDom[0])) * box.w;
  const sy = (y) => box.y + box.h - ((y - yDom[0]) / (yDom[1] - yDom[0])) * box.h;
  ctx.font = t.font;
  ctx.lineWidth = 1;
  // Grid
  const step = niceStep(yDom[1] - yDom[0], Math.max(2, Math.floor(box.h / 34)));
  ctx.strokeStyle = t.grid;
  ctx.fillStyle = t.text;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let v = Math.ceil(yDom[0] / step) * step; v <= yDom[1] + 1e-9; v += step) {
    const y = Math.round(sy(v)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(box.x, y);
    ctx.lineTo(box.x + box.w, y);
    ctx.stroke();
    ctx.fillText(fmtNum(v), box.x - 6, y);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const tk of xTicks) {
    const x = Math.round(sx(tk.x)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, box.y);
    ctx.lineTo(x, box.y + box.h);
    ctx.stroke();
    if (tk.label) ctx.fillText(tk.label, x, box.y + box.h + 4);
  }
  // Zero line
  if (yDom[0] < 0 && yDom[1] > 0) {
    ctx.strokeStyle = t.axis;
    ctx.beginPath();
    ctx.moveTo(box.x, Math.round(sy(0)) + 0.5);
    ctx.lineTo(box.x + box.w, Math.round(sy(0)) + 0.5);
    ctx.stroke();
  }
  if (title) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = t.text;
    ctx.fillText(title, box.x + 4, box.y + 2);
  }
  if (yLabel) {
    ctx.save();
    ctx.translate(box.x - 44, box.y + box.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillText(yLabel, 0, 0);
    ctx.restore();
  }
  return { sx, sy };
}

function line(ctx, sx, sy, xs, ys, color, width = 1.6, dash = null) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash ?? []);
  ctx.beginPath();
  const n = xs.length;
  const stride = Math.max(1, Math.floor(n / 1200));
  for (let i = 0; i < n; i += stride) {
    const X = sx(xs[i]);
    const Y = sy(ys[i]);
    if (i === 0) ctx.moveTo(X, Y);
    else ctx.lineTo(X, Y);
  }
  ctx.lineTo(sx(xs[n - 1]), sy(ys[n - 1]));
  ctx.stroke();
  ctx.setLineDash([]);
}

function envelope(ctx, sx, sy, xs, lo, hi, fill, stroke) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  xs.forEach((x, i) => (i ? ctx.lineTo(sx(x), sy(hi[i])) : ctx.moveTo(sx(x), sy(hi[i]))));
  for (let i = xs.length - 1; i >= 0; i -= 1) ctx.lineTo(sx(xs[i]), sy(lo[i]));
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  for (const arr of [lo, hi]) {
    ctx.beginPath();
    xs.forEach((x, i) => (i ? ctx.lineTo(sx(x), sy(arr[i])) : ctx.moveTo(sx(x), sy(arr[i]))));
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

const extent = (arrays, pad = 0.08) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const a of arrays) for (const v of a) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const p = (hi - lo) * pad;
  return [lo - p, hi + p];
};

function frameTicks(model) {
  const out = [];
  for (const fr of [0, 20, 40, 54, 61, 68, 75, 82, 89, 96, 110, 118]) out.push({ x: model.xOf(fr), label: `${fr}` });
  return out;
}

function pctColor(t, pct) {
  return pct >= 100 ? t.err : pct >= 90 ? t.warn : t.text;
}

/** Shear force (top) and bending moment (bottom) with permissible envelopes and labels. */
export function drawStrength(canvas, model, result, limits = 'sea') {
  const t = theme(canvas);
  const { ctx, w, h } = setup(canvas);
  const st = result.strength;
  const wave = result.wave;
  const xs = st.x;
  const xDom = [xs[0], xs[xs.length - 1]];
  const pad = { l: 58, r: 14, t: 8, b: 22 };
  const gap = 22;
  const ph = (h - pad.t - pad.b - gap) / 2;
  const box1 = { x: pad.l, y: pad.t, w: w - pad.l - pad.r, h: ph };
  const box2 = { x: pad.l, y: pad.t + ph + gap, w: box1.w, h: ph };
  const pts = (wave ?? st).points;
  const px = pts.map((p) => p.x);
  const sfKey = limits === 'port' ? 'sfPort' : 'sfSea';
  const bmKey = limits === 'port' ? 'bmPort' : 'bmSea';
  const sfPts = pts.filter((p) => p.allow[sfKey]);
  const sfX = sfPts.map((p) => p.x);
  const sfHi = sfPts.map((p) => p.allow[sfKey][0]);
  const sfLo = sfPts.map((p) => p.allow[sfKey][1]);
  const bmHi = pts.map((p) => p.allow[bmKey][0]);
  const bmLo = pts.map((p) => p.allow[bmKey][1]);
  const ticks = frameTicks(model);

  const sfSeries = [st.sf, ...(wave ? [wave.sf] : [])];
  const bmSeries = [st.bm, ...(wave ? [wave.bm] : [])];
  const y1 = extent([...sfSeries, sfHi, sfLo]);
  const y2 = extent([...bmSeries, bmHi, bmLo, ...(wave ? [] : [])]);

  const p1 = panel(ctx, t, box1, xDom, y1, { title: 'Shear force (t)', xTicks: ticks.map((k) => ({ x: k.x })) });
  envelope(ctx, p1.sx, p1.sy, sfX, sfLo, sfHi, t.envelope, t.envelopeLine);
  line(ctx, p1.sx, p1.sy, xs, st.sf, t.sf, wave ? 1.2 : 2, wave ? [5, 4] : null);
  if (wave) line(ctx, p1.sx, p1.sy, xs, wave.sf, t.wave, 2);

  const p2 = panel(ctx, t, box2, xDom, y2, { title: 'Bending moment (t·m, + hogging)', xTicks: ticks });
  envelope(ctx, p2.sx, p2.sy, px, bmLo, bmHi, t.envelope, t.envelopeLine);
  if (wave && result.rule) {
    // Still-water + rule wave moment for comparison.
    const r = result.rule;
    const tot = wave.mode === 'hog' ? r.hog : r.sag;
    line(ctx, p2.sx, p2.sy, xs, Float64Array.from(xs, (_, i) => st.bm[i] + tot[i]), t.rule, 1.2, [2, 3]);
  }
  line(ctx, p2.sx, p2.sy, xs, st.bm, t.bm, wave ? 1.2 : 2, wave ? [5, 4] : null);
  if (wave) line(ctx, p2.sx, p2.sy, xs, wave.bm, t.wave, 2);

  // Percentage labels at check frames.
  ctx.font = t.font;
  ctx.textAlign = 'center';
  for (const p of pts) {
    const bmPct = limits === 'port' ? p.bmPctPort : p.bmPctSea;
    const sfPct = limits === 'port' ? p.sfPctPort : p.sfPctSea;
    const X = p2.sx(p.x);
    ctx.fillStyle = pctColor(t, bmPct);
    ctx.beginPath();
    ctx.arc(X, p2.sy(p.bm), 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.textBaseline = p.bm >= 0 ? 'bottom' : 'top';
    ctx.fillText(`${Math.round(bmPct)}%`, X, p2.sy(p.bm) + (p.bm >= 0 ? -4 : 4));
    if (sfPct != null) {
      ctx.fillStyle = pctColor(t, sfPct);
      ctx.beginPath();
      ctx.arc(X, p1.sy(p.sf), 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.textBaseline = p.sf >= 0 ? 'bottom' : 'top';
      ctx.fillText(`${Math.round(sfPct)}%`, X, p1.sy(p.sf) + (p.sf >= 0 ? -4 : 4));
    }
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = t.text;
  ctx.fillText('Frame', w - pad.r, h - 2);
  legend(ctx, t, w - pad.r, pad.t + 2, [
    { label: 'Still water', color: t.sf, dash: !!wave },
    ...(wave ? [{ label: wave.mode === 'hog' ? 'Wave crest amidships' : 'Wave trough amidships', color: t.wave }] : []),
    { label: `Permissible (${limits === 'port' ? 'port' : 'sea'})${wave ? ' + UR S11 wave' : ''}`, color: t.envelopeLine, dash: true },
    ...(wave ? [{ label: 'Still + UR S11 wave', color: t.rule, dash: true }] : []),
  ]);
}

function legend(ctx, t, right, top, items) {
  ctx.font = t.font;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  let y = top;
  for (const it of items) {
    ctx.fillStyle = t.text;
    ctx.fillText(it.label, right - 22, y);
    ctx.strokeStyle = it.color;
    ctx.lineWidth = 2;
    ctx.setLineDash(it.dash ? [4, 3] : []);
    ctx.beginPath();
    ctx.moveTo(right - 18, y + 6);
    ctx.lineTo(right, y + 6);
    ctx.stroke();
    ctx.setLineDash([]);
    y += 14;
  }
}

/** Weight, buoyancy and load curves (t/m). */
export function drawLoads(canvas, model, result) {
  const t = theme(canvas);
  const { ctx, w, h } = setup(canvas);
  const src = result.wave ?? result.strength;
  const st = result.strength;
  const xs = st.x;
  const pad = { l: 58, r: 14, t: 8, b: 22 };
  const box = { x: pad.l, y: pad.t, w: w - pad.l - pad.r, h: h - pad.t - pad.b };
  const load = Float64Array.from(xs, (_, i) => src.buoyancy[i] - st.weight[i]);
  const y = extent([st.weight, src.buoyancy, load]);
  const p = panel(ctx, t, box, [xs[0], xs[xs.length - 1]], y, { title: 'Distribution along the length (t/m)', xTicks: frameTicks(model) });
  line(ctx, p.sx, p.sy, xs, st.weight, t.weight, 1.6);
  line(ctx, p.sx, p.sy, xs, src.buoyancy, t.buoyancy, 1.6);
  line(ctx, p.sx, p.sy, xs, load, t.load, 1.2, [4, 3]);
  legend(ctx, t, w - pad.r, pad.t + 2, [
    { label: 'Weight w(x)', color: t.weight },
    { label: result.wave ? 'Buoyancy b(x) on the wave' : 'Buoyancy b(x)', color: t.buoyancy },
    { label: 'Net load b − w', color: t.load, dash: true },
  ]);
}

/** GZ curve with IMO areas shaded, GoM tangent and flooding angle. */
export function drawGz(canvas, result) {
  const t = theme(canvas);
  const { ctx, w, h } = setup(canvas);
  const s = result.stability;
  const pad = { l: 58, r: 14, t: 8, b: 26 };
  const box = { x: pad.l, y: pad.t, w: w - pad.l - pad.r, h: h - pad.t - pad.b };
  const angles = s.curve.map((c) => c.angle);
  const gz = s.curve.map((c) => c.gz);
  const yMax = Math.max(0.5, ...gz) * 1.15;
  const yMin = Math.min(0, ...gz) * 1.15;
  const ticks = [0, 10, 20, 30, 40, 50, 60, 70].map((a) => ({ x: a, label: `${a}°` }));
  const p = panel(ctx, t, box, [0, 70], [yMin, yMax], { title: 'Righting lever GZ (m)', xTicks: ticks });
  const lim40 = Math.min(40, s.floodAngle);
  const shade = (a0, a1, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(p.sx(a0), p.sy(0));
    for (const c of s.curve) if (c.angle >= a0 && c.angle <= a1) ctx.lineTo(p.sx(c.angle), p.sy(Math.max(0, c.gz)));
    ctx.lineTo(p.sx(a1), p.sy(0));
    ctx.closePath();
    ctx.fill();
  };
  shade(0, 30, t.area1);
  if (lim40 > 30) shade(30, lim40, t.area2);
  // GoM tangent: GZ = GoM · θ(rad) reaches GoM at 57.3°.
  ctx.strokeStyle = t.axis;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(p.sx(0), p.sy(0));
  const a1 = Math.min(57.3, (yMax / Math.max(s.gom, 1e-6)) * 57.3);
  ctx.lineTo(p.sx(a1), p.sy((s.gom * a1) / 57.3));
  ctx.stroke();
  ctx.setLineDash([]);
  line(ctx, p.sx, p.sy, angles, gz, t.sf, 2.2);
  // Max GZ and flooding angle markers.
  ctx.fillStyle = t.bm;
  ctx.beginPath();
  ctx.arc(p.sx(s.maxGzAngle), p.sy(s.maxGz), 3.5, 0, Math.PI * 2);
  ctx.fill();
  if (s.floodAngle < 70) {
    ctx.strokeStyle = t.err;
    ctx.beginPath();
    ctx.moveTo(p.sx(s.floodAngle), box.y);
    ctx.lineTo(p.sx(s.floodAngle), box.y + box.h);
    ctx.stroke();
  }
  legend(ctx, t, w - pad.r, pad.t + 2, [
    { label: `Area 0–30° = ${s.criteria[0].value.toFixed(3)} m·rad`, color: t.area1 },
    { label: `Area 30–${lim40.toFixed(0)}° = ${s.criteria[2].value.toFixed(3)} m·rad`, color: t.area2 },
    { label: `Max GZ ${s.maxGz.toFixed(2)} m at ${s.maxGzAngle.toFixed(1)}°`, color: t.bm },
    { label: `GoM ${s.gom.toFixed(2)} m tangent`, color: t.axis, dash: true },
    ...(s.floodAngle < 70 ? [{ label: `Flooding angle ${s.floodAngle.toFixed(1)}°`, color: t.err }] : []),
  ]);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = t.text;
  ctx.fillText('Heel angle', w - pad.r, h - 2);
}
