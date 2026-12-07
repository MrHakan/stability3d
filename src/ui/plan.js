// Plan view (General Arrangement top view) of the tank arrangement as SVG. Click a tank to select it.

import { deckOutline, tankBoxes } from '../scene/geometry.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

/** Tanks drawn on the plan: cargo, slop and ballast (consumables are listed below the plan). */
const ON_PLAN = new Set(['cargo', 'ballast']);
const ENGINE_BHD_X = -82.15;
const FOREPEAK_BHD_X = 119.45;

export function createPlan(svg, model, { onSelect }) {
  const { aft, fwd } = model.ends;
  const padX = 8;
  const padY = 6.5;
  const B2 = model.breadth / 2;
  // Bow to the right (+X); port at the top (−Y viewed from above).
  svg.setAttribute('viewBox', `${aft - padX} ${-B2 - padY} ${fwd - aft + 2 * padX} ${model.breadth + 2 * padY}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.innerHTML = '';

  const outline = deckOutline(model, 96);
  const pts = [
    ...outline.xs.map((x, i) => `${x.toFixed(2)},${(-outline.ys[i]).toFixed(2)}`),
    ...outline.xs.map((x, i) => `${x.toFixed(2)},${outline.ys[i].toFixed(2)}`).reverse(),
  ].join(' ');

  // Clip tanks cleanly to the curved hull silhouette (especially wing tanks, APT and FPT).
  const defs = el('defs');
  const clip = el('clipPath', { id: 'plan-hull-clip' });
  clip.append(el('polygon', { points: pts }));
  defs.append(clip);
  svg.append(defs);

  // Hull base silhouette
  svg.append(el('polygon', { points: pts, class: 'plan-hull' }));

  // Clipped interior layer: structural bulkheads, accommodation footprint hint, centerline and tanks
  const interior = el('g', { 'clip-path': 'url(#plan-hull-clip)' });

  // Engine-room & forepeak transverse bulkheads
  interior.append(el('line', { x1: ENGINE_BHD_X, y1: -B2, x2: ENGINE_BHD_X, y2: B2, class: 'plan-bhd' }));
  interior.append(el('line', { x1: FOREPEAK_BHD_X, y1: -B2, x2: FOREPEAK_BHD_X, y2: B2, class: 'plan-bhd' }));

  // Display-only accommodation & funnel footprint over the engine room (helps orient stern vs bow)
  interior.append(el('rect', { x: -124, y: -15, width: 25, height: 30, rx: 1.5, class: 'plan-house' }));
  interior.append(el('rect', { x: -107, y: -22, width: 4.2, height: 44, rx: 0.8, class: 'plan-house-bridge' }));
  interior.append(el('rect', { x: -129.5, y: -3.2, width: 5.5, height: 6.4, rx: 1.2, class: 'plan-funnel' }));

  // Centreline
  interior.append(el('line', { x1: aft, y1: 0, x2: fwd, y2: 0, class: 'plan-cl' }));

  const shapes = new Map();
  const tanks = model.tanks.filter((t) => ON_PLAN.has(t.group));
  const tankIds = tanks.map((t) => t.id);
  const setTabStop = (id) => {
    if (!shapes.has(id)) return;
    for (const [k, s] of shapes) s.g.setAttribute('tabindex', k === id ? '0' : '-1');
  };
  for (let i = 0; i < tanks.length; i += 1) {
    const t = tanks[i];
    const boxes = tankBoxes(model, t);
    const b = boxes[0];
    const isCargo = t.group === 'cargo';
    // Roving tabindex: only one tank cell is in the Tab order; arrow keys move across the plan.
    const g = el('g', { class: `plan-tank plan-${t.group}`, tabindex: i === 0 ? '0' : '-1', role: 'button', 'data-id': t.id });
    const title = el('title');
    title.textContent = t.name;
    const x = b.x0;
    const w = b.x1 - b.x0;
    const y = Math.min(b.y0, b.y1);
    const h = Math.abs(b.y1 - b.y0);
    const frame = el('rect', { x, y, width: w, height: h, class: 'plan-tank-frame', rx: 0.45 });
    const fill = el('rect', { x, y, width: 0, height: h, class: 'plan-tank-fill', rx: 0.35 });
    const levelLine = el('line', { x1: x, y1: y, x2: x, y2: y + h, class: 'plan-tank-edge', visibility: 'hidden' });
    const labelCls = isCargo ? 'plan-tank-label plan-tank-label-cargo' : 'plan-tank-label plan-tank-label-wing';
    const label = el('text', { x: x + w / 2, y: y + h / 2, class: labelCls });
    label.textContent = shortName(t);
    g.append(title, frame, fill, levelLine, label);
    const select = () => {
      setTabStop(t.id);
      onSelect?.(t.id);
    };
    g.addEventListener('click', select);
    g.addEventListener('focus', () => setTabStop(t.id));
    g.addEventListener('keydown', (e) => {
      let nextIdx = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = (i + 1) % tankIds.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIdx = (i - 1 + tankIds.length) % tankIds.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = tankIds.length - 1;
      if (nextIdx !== null) {
        e.preventDefault();
        const nextId = tankIds[nextIdx];
        setTabStop(nextId);
        shapes.get(nextId).g.focus();
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        select();
      }
    });
    interior.append(g);
    shapes.set(t.id, { g, fill, levelLine, x, w, label });
  }
  svg.append(interior);

  // Crisp outer hull contour on top of clipped tanks
  svg.append(el('polygon', { points: pts, class: 'plan-hull-stroke' }));

  // Subtle GA orientation markers (port top, starboard bottom, stern left, bow right)
  const mark = (txt, x, y, anchor = 'middle') => {
    const m = el('text', { x, y, class: 'plan-mark', 'text-anchor': anchor });
    m.textContent = txt;
    return m;
  };
  svg.append(
    mark('PORT', 0, -B2 - 2.6),
    mark('STBD', 0, B2 + 4.4),
    mark('AFT', aft + 2, -B2 - 2.6, 'start'),
    mark('FWD', fwd - 2, -B2 - 2.6, 'end'),
  );

  function update(fillOf, selected) {
    if (selected && shapes.has(selected)) setTabStop(selected);
    for (const [id, s] of shapes) {
      const f = Math.max(0, Math.min(100, fillOf(id)));
      const fw = (f / 100) * s.w;
      s.fill.setAttribute('width', fw.toFixed(2));
      const slack = f > 2 && f < 96;
      s.levelLine.setAttribute('visibility', slack ? 'visible' : 'hidden');
      if (slack) {
        const lx = (s.x + fw).toFixed(2);
        s.levelLine.setAttribute('x1', lx);
        s.levelLine.setAttribute('x2', lx);
      }
      s.g.classList.toggle('selected', id === selected);
      s.g.setAttribute('aria-pressed', String(id === selected));
      s.g.classList.toggle('has-fill', f > 0.5);
      s.g.dataset.fill = f.toFixed(0);
      s.g.setAttribute('aria-label', `${model.tankById.get(id).name}, ${f.toFixed(0)} % full`);
    }
  }

  return { update };
}

export function shortName(t) {
  const m = t.name.match(/NO\.(\d)\s+([CW])\.[OB]\.T\s*\(([PS])\)/);
  if (m) return `${m[2] === 'C' ? 'C' : 'W'}${m[1]}${m[3]}`;
  if (/SLOP/.test(t.name)) return `SL${t.id.endsWith('-p') ? 'P' : 'S'}`;
  if (/^F\.P\.T/.test(t.name)) return 'FPT';
  if (/^A\.P\.T/.test(t.name)) return 'APT';
  return t.name;
}

/** Readable tank name, e.g. "NO.3 C.O.T (P)" → "No. 3 cargo oil tank (port)". */
export function displayName(t) {
  const side = /\(P\)/.test(t.name) ? ' (port)' : /\(S\)/.test(t.name) ? ' (starboard)' : /\(C\)/.test(t.name) ? ' (centre)' : '';
  const m = t.name.match(/^NO\.(\d)\s+(C\.O\.T|W\.B\.T)/);
  if (m) return `No. ${m[1]} ${m[2] === 'C.O.T' ? 'cargo oil' : 'water ballast'} tank${side}`;
  if (/SLOP/.test(t.name)) return `Slop tank${side}`;
  if (/^F\.P\.T/.test(t.name)) return 'Fore peak tank';
  if (/^A\.P\.T/.test(t.name)) return 'Aft peak tank';
  return t.name;
}
