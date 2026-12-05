// Loading panel: tank groups with fill sliders and density inputs.

import { CARGO_MAX_FILL, GROUP_LABELS, GROUP_ORDER, defaultSgFor, maxFillFor } from '../app/store.js';
import { displayName } from './plan.js';

const fmt = (v, d = 0) => v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });

export function createTankPanel(root, model, store) {
  root.innerHTML = '';
  const rows = new Map();
  const groupHeads = new Map();
  for (const group of GROUP_ORDER) {
    const tanks = model.tanks.filter((t) => t.group === group);
    if (!tanks.length) continue;
    const details = document.createElement('details');
    details.className = 'tank-group';
    details.dataset.group = group;
    if (group === 'cargo' || group === 'ballast') details.open = true;
    const summary = document.createElement('summary');
    summary.innerHTML = `<span class="group-dot group-dot-${group}" aria-hidden="true"></span><span class="group-name">${GROUP_LABELS[group]}</span><span class="group-total" data-total></span>`;
    details.append(summary);

    const all = document.createElement('div');
    all.className = 'group-all';
    // Cargo tanks keep 2 % ullage, so their group offers no 100 % button.
    const cargo = group === 'cargo';
    all.innerHTML = cargo ? `<span>Set all <small>(max ${CARGO_MAX_FILL} %)</small></span>` : `<span>Set all</span>`;
    for (const pct of cargo ? [0, 50, CARGO_MAX_FILL] : [0, 50, 98, 100]) {
      const b = document.createElement('button');
      b.className = 'chip';
      b.type = 'button';
      b.textContent = `${pct} %`;
      b.addEventListener('click', () => store.setGroupFill(group, pct));
      all.append(b);
    }
    details.append(all);

    const list = document.createElement('div');
    list.className = 'tank-list';
    for (const t of tanks) {
      const row = document.createElement('div');
      row.className = 'tank-row';
      row.dataset.id = t.id;
      const sliderId = `fill-${t.id}`;
      row.innerHTML = `
        <label class="tank-name" for="${sliderId}" title="${t.name}">${displayName(t)}</label>
        <input class="tank-slider" id="${sliderId}" type="range" min="0" max="${maxFillFor(t)}" step="0.5" value="0" aria-describedby="${sliderId}-out"${t.group === 'cargo' ? ` title="Cargo tanks are filled to at most ${CARGO_MAX_FILL} %"` : ''}>
        <output class="tank-fill" id="${sliderId}-out">0 %</output>
        <label class="tank-sg" title="Specific gravity (t/m³)"><span class="sr-only">Density of ${displayName(t)} (t/m³)</span>
          <input type="number" min="0.6" max="1.6" step="0.001" inputmode="decimal" value="${defaultSgFor(t).toFixed(3)}">
        </label>
        <span class="tank-weight" data-weight>0 t</span>`;
      const slider = row.querySelector('.tank-slider');
      const sg = row.querySelector('.tank-sg input');
      const selectThis = () => store.set('selectedTank', t.id);
      row.addEventListener('pointerdown', selectThis);
      // Any control in the row (slider or density) selects the tank, so Shift-Tab moves the highlight too.
      row.addEventListener('focusin', selectThis);
      slider.addEventListener('input', () => {
        store.set('selectedTank', t.id);
        store.setTankFill(t.id, Number(slider.value));
      });
      sg.addEventListener('change', () => store.setTankSg(t.id, Number(sg.value)));
      list.append(row);
      rows.set(t.id, { row, slider, sg, out: row.querySelector('.tank-fill'), weight: row.querySelector('[data-weight]') });
    }
    details.append(list);
    root.append(details);
    groupHeads.set(group, { details, total: summary.querySelector('[data-total]') });
  }

  function update(state, loaded) {
    const byId = new Map(loaded.items.filter((i) => i.kind === 'tank').map((i) => [i.id, i]));
    const totals = {};
    for (const [id, r] of rows) {
      const t = model.tankById.get(id);
      const it = byId.get(id);
      const e = state.tanks[id];
      const fill = e ? (e.volume / t.capacity) * 100 : 0;
      if (document.activeElement !== r.slider) r.slider.value = String(fill);
      r.out.textContent = `${fmt(fill, 1)} %`;
      if (document.activeElement !== r.sg) r.sg.value = (e && (e.volume > 0 || e.sgSet) ? e.sg : defaultSgFor(t)).toFixed(3);
      const w = it?.weight ?? 0;
      r.weight.textContent = `${fmt(w)} t`;
      r.row.classList.toggle('selected', id === state.selectedTank);
      r.row.classList.toggle('slack', fill > 2 && fill < 95);
      totals[t.group] = (totals[t.group] ?? 0) + w;
    }
    for (const [group, h] of groupHeads) h.total.textContent = `${fmt(totals[group] ?? 0)} t`;
  }

  function reveal(id) {
    const r = rows.get(id);
    if (!r) return;
    r.row.closest('details').open = true;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    r.row.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    r.slider.focus({ preventScroll: true });
  }

  return { update, reveal };
}
