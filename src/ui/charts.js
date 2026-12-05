// 2D charts on <canvas>: shear force & bending moment with permissible envelopes, load curves and GZ.
// Colours come from CSS custom properties so the theme lives in styles.css.

const css = (el, name, fallback) => getComputedStyle(el).getPropertyValue(name).trim() || fallback;

function theme(el) {
  const font = css(el, '--chart-font', '11px ui-sans-serif, system-ui, sans-serif');
  return {
    bg: css(el, '--bg-1', '#0b0e14'),
    text: css(el, '--chart-text', '#a3abbb'),
    textBright: css(el, '--text', '#e9edf4'),
    textMuted: css(el, '--text-3', '#7a8398'),
    grid: css(el, '--chart-grid', 'rgba(163,171,187,0.10)'),
    axis: css(el, '--chart-axis', 'rgba(163,171,187,0.42)'),
    border: css(el, '--line', 'rgba(163,171,187,0.14)'),
    sf: css(el, '--chart-sf', '#62cfe9'),
    bm: css(el, '--chart-bm', '#e2a33e'),
    wave: css(el, '--chart-wave', '#c084fc'),
    weight: css(el, '--chart-weight', '#e5484d'),
    buoyancy: css(el, '--chart-buoyancy', '#62cfe9'),
    load: css(el, '--chart-load', '#e9edf4'),
    envelope: css(el, '--chart-envelope', 'rgba(76,195,138,0.14)'),
    envelopeLine: css(el, '--chart-envelope-line', 'rgba(76,195,138,0.62)'),
    rule: css(el, '--chart-rule', 'rgba(233,237,244,0.52)'),
    ok: css(el, '--ok', '#4cc38a'),
    warn: css(el, '--warn', '#e2a33e'),
    err: css(el, '--err', '#e5484d'),
    area1: css(el, '--chart-area-1', 'rgba(98,207,233,0.22)'),
    area2: css(el, '--chart-area-2', 'rgba(226,163,62,0.22)'),
    font,
    fontBold: `600 ${font}`,
    fontTitle: `600 11.5px ui-sans-serif, system-ui, -apple-system, sans-serif`,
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
  const raw = range / Math.max(1, target);
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m >= 5 ? 10 : m >= 2 ? 5 : m >= 1 ? 2 : 1) * p;
}

const fmtNum = (v) => {
  if (Math.abs(v) < 1e-9) return '0';
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${Math.round(v / 1e3)}k`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return `${+v.toFixed(2)}`;
};

/** Draw text with a crisp background halo so labels stay readable over gridlines and curves. */
function haloText(ctx, bg, text, x, y) {
  ctx.save();
  ctx.strokeStyle = bg;
  ctx.lineWidth = 3.2;
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
  ctx.restore();
}

/**
 * Horizontal wrapping legend bar drawn strictly above the plot area.
 * Returns total height consumed so subplots start cleanly below it.
 */
function drawLegendBar(ctx, t, left, top, maxW, items) {
  ctx.font = t.font;
  const swatchW = 14;
  const gap = 14;
  const rowH = 15;
  let cx = left;
  let cy = top;
  let rows = 1;

  for (const it of items) {
    const tw = ctx.measureText(it.label).width;
    const itemW = swatchW + 5 + tw;
    if (cx > left && cx + itemW > left + maxW) {
      cx = left;
      cy += rowH;
      rows += 1;
    }
    const midY = Math.round(cy + 6) + 0.5;
    if (it.fill) {
      ctx.fillStyle = it.color;
      ctx.fillRect(cx, cy + 1.5, swatchW, 9);
      ctx.strokeStyle = it.stroke ?? it.color;
      ctx.lineWidth = 1;
      ctx.strokeRect(cx + 0.5, cy + 2, swatchW - 1, 8);
    } else if (it.dot) {
      ctx.fillStyle = it.color;
      ctx.beginPath();
      ctx.arc(cx + swatchW / 2, midY, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = it.color;
      ctx.lineWidth = it.width ?? 2;
      ctx.setLineDash(it.dash ? [4, 3] : []);
      ctx.beginPath();
      ctx.moveTo(cx, midY);
      ctx.lineTo(cx + swatchW, midY);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = t.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(it.label, cx + swatchW + 5, cy);
    cx += itemW + gap;
  }
  return rows * rowH + 6;
}

/** One plot area with its own y scale, non-overlapping x ticks, title above box, and crisp zero line. */
function panel(ctx, t, box, xDom, yDom, { title, xTicks = [], xAxisLabel = null }) {
  const sx = (x) => box.x + ((x - xDom[0]) / (xDom[1] - xDom[0])) * box.w;
  const sy = (y) => box.y + box.h - ((y - yDom[0]) / (yDom[1] - yDom[0])) * box.h;

  // Subtle plot backdrop border
  ctx.strokeStyle = t.border;
  ctx.lineWidth = 1;
  ctx.strokeRect(Math.round(box.x) + 0.5, Math.round(box.y) + 0.5, Math.round(box.w), Math.round(box.h));

  // Horizontal grid & Y tick labels
  ctx.font = t.font;
  const step = niceStep(yDom[1] - yDom[0], Math.max(2, Math.floor(box.h / 30)));
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  let lastLabelY = Infinity;
  for (let v = Math.ceil(yDom[0] / step) * step; v <= yDom[1] + 1e-9; v += step) {
    const y = Math.round(sy(v)) + 0.5;
    if (y < box.y + 1 || y > box.y + box.h - 1) continue;
    ctx.strokeStyle = t.grid;
    ctx.beginPath();
    ctx.moveTo(box.x, y);
    ctx.lineTo(box.x + box.w, y);
    ctx.stroke();
    if (Math.abs(y - lastLabelY) >= 13) {
      ctx.fillStyle = t.textMuted;
      ctx.fillText(fmtNum(v), box.x - 6, y);
      lastLabelY = y;
    }
  }

  // Vertical grid lines for all ticks
  ctx.strokeStyle = t.grid;
  for (const tk of xTicks) {
    const x = Math.round(sx(tk.x)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, box.y);
    ctx.lineTo(x, box.y + box.h);
    ctx.stroke();
  }

  // Collision-free X tick labels ordered by priority (lower number = higher priority)
  const labelTicks = xTicks
    .filter((tk) => tk.label)
    .map((tk) => {
      const px = sx(tk.x);
      const tw = ctx.measureText(tk.label).width;
      return { ...tk, px, tw, priority: tk.priority ?? 2 };
    })
    .sort((a, b) => a.priority - b.priority || a.px - b.px);

  const placed = [];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = t.textMuted;
  for (const tk of labelTicks) {
    const half = tk.tw / 2;
    // Clamp slightly at edges so first/last labels never clip outside the canvas
    const drawX = Math.max(box.x + half, Math.min(box.x + box.w - half, tk.px));
    const x0 = drawX - half - 4;
    const x1 = drawX + half + 4;
    if (placed.some((p) => x0 < p.x1 && x1 > p.x0)) continue;
    placed.push({ x0, x1 });
    ctx.fillText(tk.label, drawX, box.y + box.h + 5);
  }

  // Axis name tucked cleanly into the left gutter on the exact tick baseline (never overlaps ticks)
  if (xAxisLabel) {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = t.text;
    ctx.fillText(xAxisLabel, box.x - 6, box.y + box.h + 5);
  }

  // Clear zero line
  if (yDom[0] < 0 && yDom[1] > 0) {
    const zy = Math.round(sy(0)) + 0.5;
    ctx.strokeStyle = t.axis;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(box.x, zy);
    ctx.lineTo(box.x + box.w, zy);
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  // Panel title strictly ABOVE the plot box
  if (title) {
    ctx.font = t.fontTitle;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = t.textBright;
    ctx.fillText(title, box.x, box.y - 4);
    ctx.font = t.font;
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
  if (!xs.length) return;
  ctx.fillStyle = fill;
  ctx.beginPath();
  xs.forEach((x, i) => (i ? ctx.lineTo(sx(x), sy(hi[i])) : ctx.moveTo(sx(x), sy(hi[i]))));
  for (let i = xs.length - 1; i >= 0; i -= 1) ctx.lineTo(sx(xs[i]), sy(lo[i]));
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.1;
  ctx.setLineDash([4, 3]);
  for (const arr of [lo, hi]) {
    ctx.beginPath();
    xs.forEach((x, i) => (i ? ctx.lineTo(sx(x), sy(arr[i])) : ctx.moveTo(sx(x), sy(arr[i]))));
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

const extent = (arrays, pad = 0.14) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const a of arrays) {
    for (const v of a) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  if (!Number.isFinite(lo) || lo === hi) {
    lo = (Number.isFinite(lo) ? lo : 0) - 1;
    hi = (Number.isFinite(hi) ? hi : 0) + 1;
  }
  const p = (hi - lo) * pad;
  return [lo - p, hi + p];
};

function frameTicks(model) {
  const spec = [
    [0, 1],
    [20, 2],
    [40, 2],
    [54, 1],
    [61, 2],
    [68, 1],
    [75, 2],
    [82, 1],
    [89, 2],
    [96, 1],
    [110, 3],
    [118, 1],
  ];
  return spec.map(([fr, priority]) => ({ x: model.xOf(fr), label: `${fr}`, priority }));
}

/** Draw check-frame dots and collision-avoided percentage labels (prioritizing highest % first). */
function drawPctLabels(ctx, t, box, sx, sy, items) {
  // Always draw every check-frame marker dot first.
  for (const it of items) {
    const X = sx(it.x);
    const Y = sy(it.val);
    const hot = it.pct >= 90;
    ctx.fillStyle = it.pct >= 100 ? t.err : it.pct >= 90 ? t.warn : it.pct >= 50 ? t.textBright : t.textMuted;
    ctx.beginPath();
    ctx.arc(X, Y, hot ? 3.2 : 2.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Place labels highest-% first so critical check frames always win.
  const sorted = [...items].sort((a, b) => b.pct - a.pct);
  const placed = [];
  const lh = 11;
  ctx.textAlign = 'center';

  for (const it of sorted) {
    const txt = `${Math.round(it.pct)}%`;
    const hot = it.pct >= 90;
    const subdued = it.pct < 50;
    ctx.font = hot ? t.fontBold : t.font;
    const tw = ctx.measureText(txt).width;
    const half = tw / 2;
    const X = Math.max(box.x + half + 2, Math.min(box.x + box.w - half - 2, sx(it.x)));
    const Y = sy(it.val);

    // Try preferred side (outside the zero line) first, then the opposite side.
    const prefAbove = it.val >= 0;
    const tries = prefAbove ? [true, false] : [false, true];
    let chosen = null;
    for (const above of tries) {
      const yText = above ? Y - 6 : Y + 6;
      const y0 = above ? yText - lh : yText;
      const y1 = above ? yText : yText + lh;
      if (y0 < box.y + 1 || y1 > box.y + box.h - 1) continue;
      const rect = { x0: X - half - 3, x1: X + half + 3, y0: y0 - 1, y1: y1 + 1 };
      if (!placed.some((p) => rect.x0 < p.x1 && rect.x1 > p.x0 && rect.y0 < p.y1 && rect.y1 > p.y0)) {
        chosen = { above, yText, rect };
        break;
      }
    }
    if (!chosen) continue;
    placed.push(chosen.rect);

    ctx.save();
    ctx.textBaseline = chosen.above ? 'bottom' : 'top';
    ctx.fillStyle = it.pct >= 100 ? t.err : it.pct >= 90 ? t.warn : subdued ? t.textMuted : t.textBright;
    haloText(ctx, t.bg, txt, X, chosen.yText);
    ctx.restore();
  }
  ctx.font = t.font;
}

/** Shear force (top) and bending moment (bottom) with permissible envelopes and clean labels. */
export function drawStrength(canvas, model, result, limits = 'sea') {
  const t = theme(canvas);
  const { ctx, w, h } = setup(canvas);
  if (w < 60 || h < 80) return;

  const st = result.strength;
  const wave = result.wave;
  const xs = st.x;
  const xDom = [xs[0], xs[xs.length - 1]];
  const pad = { l: 54, r: 12, t: 6, b: 22 };

  const legendItems = [
    { label: 'Still SF', color: t.sf, dash: !!wave },
    { label: 'Still BM', color: t.bm, dash: !!wave },
    ...(wave ? [{ label: wave.mode === 'hog' ? 'Wave crest' : 'Wave trough', color: t.wave }] : []),
    { label: `Permissible (${limits === 'port' ? 'port' : 'sea'})${wave ? ' + S11' : ''}`, color: t.envelope, stroke: t.envelopeLine, fill: true },
    ...(wave ? [{ label: 'Still + UR S11', color: t.rule, dash: true }] : []),
  ];
  const legendH = drawLegendBar(ctx, t, pad.l, pad.t, w - pad.l - pad.r, legendItems);

  const titleH = 16;
  const gap = 24; // room for BM title above box2
  const availH = h - pad.t - legendH - titleH - gap - pad.b;
  const ph = Math.max(40, availH / 2);
  const box1 = { x: pad.l, y: pad.t + legendH + titleH, w: w - pad.l - pad.r, h: ph };
  const box2 = { x: pad.l, y: box1.y + ph + gap, w: box1.w, h: ph };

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
  const y1 = extent([...sfSeries, sfHi, sfLo], 0.16);
  const y2 = extent([...bmSeries, bmHi, bmLo], 0.16);

  const p1 = panel(ctx, t, box1, xDom, y1, {
    title: 'Shear force (t)',
    xTicks: ticks.map((k) => ({ x: k.x })),
  });
  envelope(ctx, p1.sx, p1.sy, sfX, sfLo, sfHi, t.envelope, t.envelopeLine);
  line(ctx, p1.sx, p1.sy, xs, st.sf, t.sf, wave ? 1.25 : 2, wave ? [5, 4] : null);
  if (wave) line(ctx, p1.sx, p1.sy, xs, wave.sf, t.wave, 2.1);

  const p2 = panel(ctx, t, box2, xDom, y2, {
    title: 'Bending moment (t·m, + hogging)',
    xTicks: ticks,
    xAxisLabel: 'Frame',
  });
  envelope(ctx, p2.sx, p2.sy, px, bmLo, bmHi, t.envelope, t.envelopeLine);
  if (wave && result.rule) {
    const r = result.rule;
    const tot = wave.mode === 'hog' ? r.hog : r.sag;
    line(ctx, p2.sx, p2.sy, xs, Float64Array.from(xs, (_, i) => st.bm[i] + tot[i]), t.rule, 1.2, [2, 3]);
  }
  line(ctx, p2.sx, p2.sy, xs, st.bm, t.bm, wave ? 1.25 : 2, wave ? [5, 4] : null);
  if (wave) line(ctx, p2.sx, p2.sy, xs, wave.bm, t.wave, 2.1);

  // Collision-free percentage labels at check frames.
  const sfLabels = [];
  const bmLabels = [];
  for (const p of pts) {
    const bmPct = limits === 'port' ? p.bmPctPort : p.bmPctSea;
    const sfPct = limits === 'port' ? p.sfPctPort : p.sfPctSea;
    bmLabels.push({ x: p.x, val: p.bm, pct: bmPct });
    if (sfPct != null) sfLabels.push({ x: p.x, val: p.sf, pct: sfPct });
  }
  drawPctLabels(ctx, t, box1, p1.sx, p1.sy, sfLabels);
  drawPctLabels(ctx, t, box2, p2.sx, p2.sy, bmLabels);
}

/** Weight, buoyancy and net load curves (t/m). */
export function drawLoads(canvas, model, result) {
  const t = theme(canvas);
  const { ctx, w, h } = setup(canvas);
  if (w < 60 || h < 80) return;

  const src = result.wave ?? result.strength;
  const st = result.strength;
  const xs = st.x;
  const pad = { l: 54, r: 12, t: 6, b: 24 };

  const legendH = drawLegendBar(ctx, t, pad.l, pad.t, w - pad.l - pad.r, [
    { label: 'Weight w(x)', color: t.weight },
    { label: result.wave ? 'Buoyancy b(x) on wave' : 'Buoyancy b(x)', color: t.buoyancy },
    { label: 'Net load b − w', color: t.load, dash: true },
  ]);

  const titleH = 16;
  const box = { x: pad.l, y: pad.t + legendH + titleH, w: w - pad.l - pad.r, h: Math.max(50, h - pad.t - legendH - titleH - pad.b) };
  const load = Float64Array.from(xs, (_, i) => src.buoyancy[i] - st.weight[i]);
  const y = extent([st.weight, src.buoyancy, load], 0.1);
  const p = panel(ctx, t, box, [xs[0], xs[xs.length - 1]], y, {
    title: 'Distribution along the length (t/m)',
    xTicks: frameTicks(model),
    xAxisLabel: 'Frame',
  });

  // Subtle net-load fill (cyan above zero = net upward buoyancy; red below = net downward weight).
  const stride = Math.max(1, Math.floor(xs.length / 400));
  const zy = p.sy(0);
  const fillHalf = (sign, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(p.sx(xs[0]), zy);
    for (let i = 0; i < xs.length; i += stride) {
      const v = sign > 0 ? Math.max(0, load[i]) : Math.min(0, load[i]);
      ctx.lineTo(p.sx(xs[i]), p.sy(v));
    }
    ctx.lineTo(p.sx(xs[xs.length - 1]), zy);
    ctx.closePath();
    ctx.fill();
  };
  fillHalf(1, 'rgba(98, 207, 233, 0.08)');
  fillHalf(-1, 'rgba(229, 72, 77, 0.08)');

  line(ctx, p.sx, p.sy, xs, st.weight, t.weight, 1.8);
  line(ctx, p.sx, p.sy, xs, src.buoyancy, t.buoyancy, 1.8);
  line(ctx, p.sx, p.sy, xs, load, t.load, 1.35, [4, 3]);
}

/** GZ curve with shaded IMO areas, angle markers (30°, 40°, θf), GoM tangent and Max GZ callout. */
export function drawGz(canvas, result) {
  const t = theme(canvas);
  const { ctx, w, h } = setup(canvas);
  if (w < 60 || h < 80) return;

  const s = result.stability;
  const pad = { l: 50, r: 12, t: 6, b: 24 };
  const lim40 = Math.min(40, s.floodAngle);
  const hasFlood = s.floodAngle < 70;
  // Areas are measured from the equilibrium heel (list or loll), as in the engine.
  const from = s.capsize ? 0 : (s.heel ?? 0);
  const fromTxt = from < 0.05 ? '0' : from.toFixed(1);
  const crit = (id) => s.criteria.find((c) => c.id === id)?.value ?? 0;

  const legendItems = s.capsize
    ? [{ label: 'No positive righting lever: capsize', color: t.err, dot: true }]
    : [];
  legendItems.push(
    ...(s.capsize ? [] : [
      // Same guards as the shading below: an interval is listed only when it is not empty.
      ...(from < 30 ? [{ label: `${fromTxt}–30° (${crit('area30').toFixed(3)} m·rad)`, color: t.area1, stroke: t.sf, fill: true }] : []),
      ...(lim40 > Math.max(30, from)
        ? [{ label: `${Math.max(30, from).toFixed(Math.max(30, from) % 1 ? 1 : 0)}–${lim40.toFixed(lim40 % 1 ? 1 : 0)}° (${crit('area3040').toFixed(3)} m·rad)`, color: t.area2, stroke: t.bm, fill: true }]
        : []),
    ]),
    { label: `Max ${s.maxGz.toFixed(2)} m @ ${s.maxGzAngle.toFixed(1)}°`, color: t.bm, dot: true },
    { label: `GoM ${s.gom.toFixed(2)} m`, color: t.axis, dash: true },
    ...(hasFlood ? [{ label: `Flooding θf ${s.floodAngle.toFixed(1)}°`, color: t.err }] : []),
  );
  const legendH = drawLegendBar(ctx, t, pad.l, pad.t, w - pad.l - pad.r, legendItems);

  const titleH = 16;
  const box = { x: pad.l, y: pad.t + legendH + titleH, w: w - pad.l - pad.r, h: Math.max(50, h - pad.t - legendH - titleH - pad.b) };
  const angles = s.curve.map((c) => c.angle);
  const gz = s.curve.map((c) => c.gz);
  const yMax = Math.max(0.5, ...gz) * 1.18;
  const yMin = Math.min(0, ...gz) * 1.15;
  const ticks = [0, 10, 20, 30, 40, 50, 60, 70].map((a) => ({ x: a, label: `${a}°`, priority: a % 20 === 0 || a === 30 || a === 70 ? 1 : 2 }));

  const p = panel(ctx, t, box, [0, 70], [yMin, yMax], {
    title: 'Righting lever GZ (m)',
    xTicks: ticks,
    xAxisLabel: 'Heel',
  });

  // Shaded IMO intact-stability areas.
  const shade = (a0, a1, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(p.sx(a0), p.sy(0));
    for (const c of s.curve) {
      if (c.angle >= a0 && c.angle <= a1) ctx.lineTo(p.sx(c.angle), p.sy(Math.max(0, c.gz)));
    }
    ctx.lineTo(p.sx(a1), p.sy(0));
    ctx.closePath();
    ctx.fill();
  };
  if (!s.capsize) {
    if (from < 30) shade(from, 30, t.area1);
    if (lim40 > Math.max(30, from)) shade(Math.max(30, from), lim40, t.area2);
  }

  // Vertical reference markers for 30°, 40° (when below θf) and flooding angle θf.
  const markerLines = [
    { angle: 30, label: '30°', color: 'rgba(98, 207, 233, 0.45)', dash: [3, 3] },
    ...(s.floodAngle > 40.5 ? [{ angle: 40, label: '40°', color: 'rgba(226, 163, 62, 0.45)', dash: [3, 3] }] : []),
    ...(hasFlood ? [{ angle: s.floodAngle, label: `θf ${s.floodAngle.toFixed(1)}°`, color: t.err, dash: null }] : []),
  ];
  const placedTags = [];
  ctx.font = t.font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const m of markerLines) {
    const mx = Math.round(p.sx(m.angle)) + 0.5;
    ctx.strokeStyle = m.color;
    ctx.lineWidth = m.dash ? 1 : 1.4;
    ctx.setLineDash(m.dash ?? []);
    ctx.beginPath();
    ctx.moveTo(mx, box.y);
    ctx.lineTo(mx, box.y + box.h);
    ctx.stroke();
    ctx.setLineDash([]);

    const tw = ctx.measureText(m.label).width;
    const drawX = Math.max(box.x + tw / 2 + 3, Math.min(box.x + box.w - tw / 2 - 3, mx));
    const rect = { x0: drawX - tw / 2 - 3, x1: drawX + tw / 2 + 3 };
    if (!placedTags.some((r) => rect.x0 < r.x1 && rect.x1 > r.x0)) {
      placedTags.push(rect);
      ctx.fillStyle = m.dash ? t.text : t.err;
      haloText(ctx, t.bg, m.label, drawX, box.y + 4);
    }
  }

  // GoM initial tangent from the curve's upright value (−|TCG| when G is off the centre line):
  // it rises by GoM over one radian (57.3°).
  if (s.gom > 0) {
    const g0 = s.curve[0]?.gz ?? 0;
    ctx.strokeStyle = t.axis;
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(p.sx(0), p.sy(g0));
    const a1 = Math.min(57.3, ((yMax - g0) / Math.max(s.gom, 1e-6)) * 57.3);
    ctx.lineTo(p.sx(a1), p.sy(g0 + (s.gom * a1) / 57.3));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Main GZ curve.
  line(ctx, p.sx, p.sy, angles, gz, t.sf, 2.3);

  // Max GZ dot & callout label.
  const mx = p.sx(s.maxGzAngle);
  const my = p.sy(s.maxGz);
  ctx.fillStyle = t.bm;
  ctx.beginPath();
  ctx.arc(mx, my, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = t.bg;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const peakTxt = `${s.maxGz.toFixed(2)} m`;
  ctx.font = t.fontBold;
  ctx.fillStyle = t.bm;
  ctx.textAlign = 'center';
  const peakAbove = my - 18 > box.y + 16;
  ctx.textBaseline = peakAbove ? 'bottom' : 'top';
  const peakX = Math.max(box.x + 28, Math.min(box.x + box.w - 28, mx));
  haloText(ctx, t.bg, peakTxt, peakX, peakAbove ? my - 7 : my + 8);
}

/**
 * Weather criterion: GZ curve with the steady (lw1) and gust (lw2) wind levers, the roll back to
 * windward and the two areas a and b of IS Code 2.3. gz(φ) gives GZ at any heel (negative = windward).
 */
export function drawWeather(canvas, w, gz) {
  const t = theme(canvas);
  const { ctx, w: W, h: H } = setup(canvas);
  if (W < 60 || H < 80) return;
  const pad = { l: 52, r: 16, t: 8, b: 26 };
  const start = w.phi0 === null ? -20 : w.phi0 - w.phi1;
  const x0 = Math.floor(Math.min(-5, start - 3) / 5) * 5;
  const x1 = Math.max(50, Math.ceil((w.phi2 + 5) / 10) * 10);
  const xs = [];
  for (let a = x0; a <= x1 + 1e-9; a += 0.25) xs.push(a);
  const ys = xs.map(gz);
  const legendItems = [
    { label: 'GZ', color: t.load, width: 2.3 },
    { label: `lw1 ${w.lw1.toFixed(3)} m`, color: t.sf, dash: true },
    { label: `lw2 ${w.lw2.toFixed(3)} m`, color: t.bm },
    ...(w.areaA !== null ? [{ label: `a ${w.areaA.toFixed(3)} m·rad`, color: t.area2, stroke: t.bm, fill: true }] : []),
    { label: `b ${w.areaB.toFixed(3)} m·rad`, color: t.area1, stroke: t.sf, fill: true },
  ];
  const legendH = drawLegendBar(ctx, t, pad.l, pad.t, W - pad.l - pad.r, legendItems);
  const titleH = 18;
  const box = { x: pad.l, y: pad.t + legendH + titleH, w: W - pad.l - pad.r, h: Math.max(50, H - pad.t - legendH - titleH - pad.b) };
  const yMax = Math.max(0.5, ...ys, w.lw2) * 1.24;
  const yMin = Math.min(0, ...ys) * 1.15;
  const ticks = [];
  for (let a = Math.ceil(x0 / 10) * 10; a <= x1; a += 10) ticks.push({ x: a, label: `${a}°`, priority: a % 20 === 0 ? 1 : 2 });
  const p = panel(ctx, t, box, [x0, x1], [yMin, yMax], { title: 'Righting and wind heeling levers (m)', xTicks: ticks, xAxisLabel: 'Heel' });

  const shade = (a, b, color, upper) => {
    if (!(b > a)) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(p.sx(a), p.sy(w.lw2));
    for (let x = a; x <= b + 1e-9; x += 0.25) ctx.lineTo(p.sx(x), p.sy(upper ? Math.max(gz(x), w.lw2) : Math.min(gz(x), w.lw2)));
    ctx.lineTo(p.sx(b), p.sy(w.lw2));
    ctx.closePath();
    ctx.fill();
  };
  if (w.rise !== null && w.areaA !== null) shade(start, w.rise, t.area2, false);
  if (w.rise !== null) shade(w.rise, w.phi2, t.area1, true);

  // Label shaded regions 'a' and 'b' at their visual centroid when there is room.
  const labelArea = (a, b, text, color, upper) => {
    if (!(b > a) || p.sx(b) - p.sx(a) < 22) return;
    let sumW = 0;
    let sumX = 0;
    for (let x = a; x <= b + 1e-9; x += 0.5) {
      const g = gz(x);
      const span = upper ? Math.max(0, g - w.lw2) : Math.max(0, w.lw2 - g);
      sumW += span;
      sumX += x * span;
    }
    if (sumW <= 1e-6) return;
    const cx = sumX / sumW;
    const gMid = gz(cx);
    const yTop = p.sy(upper ? Math.max(gMid, w.lw2) : w.lw2);
    const yBot = p.sy(upper ? w.lw2 : Math.min(gMid, w.lw2));
    if (yBot - yTop < 18) return;
    ctx.save();
    ctx.font = t.fontTitle;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    haloText(ctx, t.bg, text, p.sx(cx), (yTop + yBot) / 2);
    ctx.restore();
  };
  if (w.rise !== null && w.areaA !== null) labelArea(start, w.rise, 'a', t.bm, false);
  if (w.rise !== null) labelArea(w.rise, w.phi2, 'b', t.sf, true);

  // Vertical φ reference lines behind the levers and GZ curve.
  const marks = [
    ...(w.phi0 !== null ? [{ a: start, label: `φ0−φ1 ${start.toFixed(1)}°`, color: t.bm, dash: [3, 3] }] : []),
    ...(w.phi0 !== null ? [{ a: w.phi0, label: `φ0 ${w.phi0.toFixed(1)}°`, color: t.sf, dash: [3, 3] }] : []),
    { a: w.phi2, label: `φ2 ${w.phi2.toFixed(1)}°`, color: t.err, dash: null },
  ].sort((m1, m2) => m1.a - m2.a);

  for (const m of marks) {
    const mx = Math.round(p.sx(m.a)) + 0.5;
    ctx.strokeStyle = m.color;
    ctx.lineWidth = m.dash ? 1.15 : 1.4;
    ctx.setLineDash(m.dash ?? []);
    ctx.beginPath();
    ctx.moveTo(mx, box.y);
    ctx.lineTo(mx, box.y + box.h);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  line(ctx, p.sx, p.sy, [x0, x1], [w.lw1, w.lw1], t.sf, 1.3, [5, 4]);
  line(ctx, p.sx, p.sy, [x0, x1], [w.lw2, w.lw2], t.bm, 1.6);
  line(ctx, p.sx, p.sy, xs, ys, t.load, 2.3);

  // Highlight steady-heel equilibrium (φ0, lw1).
  if (w.phi0 !== null) {
    ctx.fillStyle = t.sf;
    ctx.beginPath();
    ctx.arc(p.sx(w.phi0), p.sy(w.lw1), 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = t.bg;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // Collision-avoided φ marker labels in the headroom above the curve, clamped inside box.
  ctx.font = t.fontBold;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const placed = [];
  const rowH = 14;
  for (const m of marks) {
    const tw = ctx.measureText(m.label).width;
    const half = tw / 2;
    const drawX = Math.max(box.x + half + 4, Math.min(box.x + box.w - half - 4, p.sx(m.a)));
    for (let row = 0; row < 3; row += 1) {
      const y = box.y + 4 + row * rowH;
      const rect = { x0: drawX - half - 4, x1: drawX + half + 4, y0: y - 1, y1: y + rowH - 1 };
      if (!placed.some((q) => rect.x0 < q.x1 && rect.x1 > q.x0 && rect.y0 < q.y1 && rect.y1 > q.y0)) {
        placed.push(rect);
        ctx.fillStyle = m.color;
        haloText(ctx, t.bg, m.label, drawX, y);
        break;
      }
    }
  }
  ctx.font = t.font;
}
