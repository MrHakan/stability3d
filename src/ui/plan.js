// Plan view of the tank arrangement as SVG. Click a tank to select it.

import { deckOutline, tankBoxes } from '../scene/geometry.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

/** Tanks drawn on the plan: cargo, slop and ballast (consumables are listed below the plan). */
const ON_PLAN = new Set(['cargo', 'ballast']);

export function createPlan(svg, model, { onSelect }) {
  const { aft, fwd } = model.ends;
  const pad = 4;
  const B2 = model.breadth / 2;
  // Bow to the right; port at the top (viewed from above).
  svg.setAttribute('viewBox', `${aft - pad} ${-B2 - pad} ${fwd - aft + 2 * pad} ${model.breadth + 2 * pad}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.innerHTML = '';

  const outline = deckOutline(model);
  const pts = [
    ...outline.xs.map((x, i) => `${x.toFixed(2)},${(-outline.ys[i]).toFixed(2)}`),
    ...outline.xs.map((x, i) => `${x.toFixed(2)},${outline.ys[i].toFixed(2)}`).reverse(),
  ];
  svg.append(el('polygon', { points: pts.join(' '), class: 'plan-hull' }));
  svg.append(el('line', { x1: aft, y1: 0, x2: fwd, y2: 0, class: 'plan-cl' }));

  const shapes = new Map();
  const tanks = model.tanks.filter((t) => ON_PLAN.has(t.group));
  for (const t of tanks) {
    const boxes = tankBoxes(model, t);
    const b = boxes[0];
    const g = el('g', { class: `plan-tank plan-${t.group}`, tabindex: '0', role: 'button', 'data-id': t.id });
    const title = el('title');
    title.textContent = t.name;
    const x = b.x0;
    const w = b.x1 - b.x0;
    // Plan view: y is the athwartships position; port (−) drawn at the top.
    const y = Math.min(b.y0, b.y1);
    const h = Math.abs(b.y1 - b.y0);
    const frame = el('rect', { x, y, width: w, height: h, class: 'plan-tank-frame', rx: 0.6 });
    const fill = el('rect', { x, y, width: 0, height: h, class: 'plan-tank-fill', rx: 0.6 });
    const label = el('text', { x: x + w / 2, y: y + h / 2, class: 'plan-tank-label' });
    label.textContent = shortName(t);
    g.append(title, frame, fill, label);
    const select = () => onSelect?.(t.id);
    g.addEventListener('click', select);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        select();
      }
    });
    svg.append(g);
    shapes.set(t.id, { g, fill, x, w, label });
  }

  function update(fillOf, selected) {
    for (const [id, s] of shapes) {
      const f = Math.max(0, Math.min(100, fillOf(id)));
      s.fill.setAttribute('width', ((f / 100) * s.w).toFixed(2));
      s.g.classList.toggle('selected', id === selected);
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
