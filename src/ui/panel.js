// Loading panel: tank groups with fill sliders, typed fill inputs and density inputs.

import { CARGO_MAX_FILL, GROUP_LABELS, GROUP_ORDER, SG_MAX, SG_MIN, defaultSgFor, maxFillFor, parseTankSg } from '../app/store.js';
import { displayName } from './plan.js';

const fmt = (v, d = 0) => v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });

const parseFill = (raw) => {
  const text = String(raw ?? '').trim().replace(',', '.');
  if (text === '') return NaN;
  const v = Number(text);
  return Number.isFinite(v) ? v : NaN;
};

export function createTankPanel(root, model, store) {
  root.innerHTML = '';
  const rows = new Map();
  const groupHeads = new Map();
  const currentSg = (t) => {
    const e = store.state.tanks[t.id];
    return e && (e.volume > 0 || e.sgSet) ? e.sg : defaultSgFor(t);
  };
  const clearRowMsg = (r) => {
    r.msg.textContent = '';
    r.sg.removeAttribute('aria-invalid');
  };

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
      b.addEventListener('click', () => {
        for (const t of tanks) clearRowMsg(rows.get(t.id));
        store.setGroupFill(group, pct);
      });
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
      const maxFill = maxFillFor(t);
      row.innerHTML = `
        <label class="tank-name" for="${sliderId}" title="${t.name}">${displayName(t)}</label>
        <output class="sr-only" id="${sliderId}-out">0.0 %</output>
        <span class="tank-weight" data-weight>0 t</span>
        <input class="tank-slider" id="${sliderId}" type="range" min="0" max="${maxFill}" step="0.1" value="0" aria-describedby="${sliderId}-out ${sliderId}-fsm"${t.group === 'cargo' ? ` title="Cargo tanks are filled to at most ${CARGO_MAX_FILL} %"` : ''}>
        <label class="tank-pct" title="Fill percentage (0–${maxFill} %)"><span class="sr-only">Fill of ${displayName(t)} (%)</span>
          <input type="number" min="0" max="${maxFill}" step="0.1" inputmode="decimal" value="0.0"><span class="tank-unit" aria-hidden="true">%</span>
        </label>
        <label class="tank-sg" title="Specific gravity (${SG_MIN.toFixed(1)}–${SG_MAX.toFixed(1)} t/m³)"><span class="sr-only">Density of ${displayName(t)} (t/m³)</span>
          <input type="number" min="${SG_MIN}" max="${SG_MAX}" step="0.001" inputmode="decimal" value="${defaultSgFor(t).toFixed(3)}">
        </label>
        <span class="tank-fsm-note" id="${sliderId}-fsm"><span data-fsm-note></span><span class="sr-only" data-fsm-why></span></span>
        <span class="tank-msg" data-msg role="alert"></span>`;
      const slider = row.querySelector('.tank-slider');
      const pct = row.querySelector('.tank-pct input');
      const sg = row.querySelector('.tank-sg input');
      const out = row.querySelector(`#${sliderId}-out`);
      const weight = row.querySelector('[data-weight]');
      const fsmNote = row.querySelector('[data-fsm-note]');
      const fsmWhy = row.querySelector('[data-fsm-why]');
      const msg = row.querySelector('[data-msg]');
      const entry = { row, slider, pct, sg, out, weight, fsmNote, fsmWhy, msg };
      const selectThis = () => store.set('selectedTank', t.id);
      row.addEventListener('pointerdown', selectThis);
      // Any control in the row (slider, fill or density) selects the tank, so Shift-Tab moves the highlight too.
      row.addEventListener('focusin', selectThis);
      slider.addEventListener('input', () => {
        clearRowMsg(entry);
        const v = Number(slider.value);
        pct.value = v.toFixed(1);
        store.set('selectedTank', t.id);
        store.setTankFill(t.id, v);
      });
      pct.addEventListener('input', () => {
        const v = parseFill(pct.value);
        if (!Number.isFinite(v) || v < 0 || v > maxFill) return;
        clearRowMsg(entry);
        slider.value = String(v);
        store.set('selectedTank', t.id);
        store.setTankFill(t.id, v);
      });
      pct.addEventListener('change', () => {
        const v = parseFill(pct.value);
        if (!Number.isFinite(v)) {
          clearRowMsg(entry);
          pct.value = store.fillOf(t.id).toFixed(1);
          return;
        }
        clearRowMsg(entry);
        store.set('selectedTank', t.id);
        store.setTankFill(t.id, v);
        const clamped = store.fillOf(t.id);
        pct.value = clamped.toFixed(1);
        slider.value = String(clamped);
        if (v > maxFill) msg.textContent = `Capped at ${maxFill} % filling limit.`;
        else if (v < 0) msg.textContent = 'Fill cannot be negative; set to 0 %.';
      });
      pct.addEventListener('blur', () => {
        if (pct.validity.badInput || pct.value.trim() === '') pct.value = store.fillOf(t.id).toFixed(1);
      });
      const commitSg = () => {
        const parsed = parseTankSg(sg.value);
        if (!parsed.ok) {
          // The value is put back to a valid one, so the field is not marked invalid: the message says why.
          sg.value = currentSg(t).toFixed(3);
          msg.textContent = parsed.reason;
          return;
        }
        clearRowMsg(entry);
        store.setTankSg(t.id, parsed.value);
      };
      sg.addEventListener('change', commitSg);
      sg.addEventListener('blur', () => {
        if (sg.validity.badInput || sg.value.trim() === '') commitSg();
      });
      list.append(row);
      rows.set(t.id, entry);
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
      if (document.activeElement !== r.pct) r.pct.value = fill.toFixed(1);
      r.out.textContent = `${fmt(fill, 1)} %`;
      if (document.activeElement !== r.sg) r.sg.value = (e && (e.volume > 0 || e.sgSet) ? e.sg : defaultSgFor(t)).toFixed(3);
      const w = it?.weight ?? 0;
      r.weight.textContent = `${fmt(w)} t`;
      const emptyBookletFsm = Boolean(it && it.weight <= 0 && it.fsm > 0);
      const fsmText = emptyBookletFsm ? `FSM ${fmt(it.fsm, 0)} t·m (booklet)` : '';
      if (r.fsmNote.textContent !== fsmText) {
        const why = emptyBookletFsm ? 'Conservative free-surface moment carried by the booklet for this empty tank; editing the tank clears it.' : '';
        r.fsmNote.textContent = fsmText;
        r.fsmNote.title = why;
        r.fsmWhy.textContent = why ? ` ${why}` : '';
      }
      r.row.classList.toggle('selected', id === state.selectedTank);
      r.row.classList.toggle('slack', fill > 2 && fill < 95);
      totals[t.group] = (totals[t.group] ?? 0) + w;
    }
    for (const [group, h] of groupHeads) h.total.textContent = `${fmt(totals[group] ?? 0)} t`;
  }

  function clearMessages() {
    for (const r of rows.values()) clearRowMsg(r);
  }

  function reveal(id) {
    const r = rows.get(id);
    if (!r) return;
    r.row.closest('details').open = true;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    r.row.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    r.slider.focus({ preventScroll: true });
  }

  return { update, reveal, clearMessages };
}
