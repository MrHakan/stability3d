// Tools view: draft survey, ullage & VCF, loading sequence and weather criterion.
// Calculations live in the engine; this module only reads inputs and renders results.

import { compute } from '../engine/index.js';
import { draftSurvey, markReadings, surveyCargo } from '../engine/survey.js';
import { TEMP_RANGE, VCF_TABLES, cargoInputProblems, cargoQuantity, tankDepth, ullageFromVolume } from '../engine/cargo.js';
import { MARPOL_MIN_GM, runSequence } from '../engine/sequence.js';
import { DEFAULT_WINDAGE, WEATHER_LIMITS, gzFunction, weatherCriterion, weatherInputProblems } from '../engine/weather.js';
import { maxFillFor } from '../app/store.js';
import { listSequence, restore, saveSequence, snapshot } from '../app/persist.js';
import { displayName } from './plan.js';
import { drawWeather } from './charts.js';
import { WARNING_TEXT } from './results.js';

const f = (v, d = 2) => (Number.isFinite(v) ? v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const pill = (ok, yes = 'Pass', no = 'Fail') => `<span class="pill ${ok ? 'pill-ok' : 'pill-err'}">${ok ? yes : no}</span>`;
/** Number in an input; NaN when it is blank or not a number (Number('') would be 0). */
const num = (el) => {
  const text = String(el.value).trim().replace(',', '.');
  if (text === '') return NaN;
  const v = Number(text);
  return Number.isFinite(v) ? v : NaN;
};

/** The deadweight measurement in the booklet's reference 1 (light ship, dock water SG 0.995). */
const BOOKLET_SURVEY = { fwdP: 3.55, fwdS: 3.61, midP: 4.4, midS: 4.59, aftP: 5.46, aftS: 5.47, density: 0.995 };

const TOOLS = [
  { id: 'survey', label: 'Draft survey', help: 'draft-survey' },
  { id: 'ullage', label: 'Ullage & VCF', help: 'ullage' },
  { id: 'sequence', label: 'Sequence', help: 'sequence' },
  { id: 'weather', label: 'Weather criterion', help: 'weather' },
];

export function createTools(root, model, store, { getResult, onTopic, onLoaded, storage }) {
  root.innerHTML = `
    <nav class="tool-tabs" role="tablist" aria-label="Tools">
      ${TOOLS.map((t, i) => `<button class="tool-tab" role="tab" type="button" id="tool-tab-${t.id}" data-tool="${t.id}" aria-controls="tool-${t.id}" aria-selected="${i === 0}">${t.label}</button>`).join('')}
    </nav>
    ${TOOLS.map((t, i) => `<section class="tool-panel" id="tool-${t.id}" role="tabpanel" aria-labelledby="tool-tab-${t.id}" ${i ? 'hidden' : ''}></section>`).join('')}`;
  const $ = (sel) => root.querySelector(sel);
  let active = 'survey';

  const head = (t, intro) => `<header class="tool-head"><h2>${t.label} <button class="help-btn" type="button" data-help="${t.help}" aria-label="Help: ${t.label}">?</button></h2><p class="tool-intro">${intro}</p></header>`;

  // ── Draft survey ──────────────────────────────────────────────────────
  const survey = $('#tool-survey');
  const readingField = (id, label) => `<label class="field field-num"><span>${label}</span><input type="number" step="0.001" min="0" max="25" inputmode="decimal" id="sv-${id}"></label>`;
  survey.innerHTML = `${head(TOOLS[0], 'Read the six draft marks, correct them to the perpendiculars and work out the displacement the way the booklet does (6.8 and 7.1).')}
    <div class="tool-grid">
      <form class="tool-form" id="sv-form" autocomplete="off">
        <fieldset class="marks-grid">
          <legend>Draft marks (m, extreme)</legend>
          <span></span><span class="marks-col">Port</span><span class="marks-col">Starboard</span>
          <span class="marks-row">Forward</span>${readingField('fwdP', 'Forward port')}${readingField('fwdS', 'Forward starboard')}
          <span class="marks-row">Midship</span>${readingField('midP', 'Midship port')}${readingField('midS', 'Midship starboard')}
          <span class="marks-row">Aft</span>${readingField('aftP', 'Aft port')}${readingField('aftS', 'Aft starboard')}
        </fieldset>
        <div class="row gap wrap">
          <label class="field field-num"><span>Water density (t/m³)</span><input type="number" step="0.001" min="0.98" max="1.05" id="sv-density" value="1.025"></label>
          <label class="field"><span>Aft marks</span><select id="sv-case"><option value="">Automatic</option><option value="2">Case 2 — 12.75 m fwd of AP</option><option value="1">Case 1 — at the AP</option></select></label>
          <label class="field field-num"><span>Deductibles (t)</span><input type="number" step="1" min="0" id="sv-deduct" value="0"></label>
        </div>
        <div class="row gap wrap">
          <button class="btn" type="button" id="sv-from-sim">Read marks from the simulator</button>
          <button class="btn btn-ghost" type="button" id="sv-example">Booklet example</button>
          <button class="btn btn-ghost" type="button" id="sv-deduct-sim" title="Ballast, bunkers, fresh water, stores and constants of the current loading">Deductibles from the simulator</button>
        </div>
      </form>
      <div class="tool-out" id="sv-out" aria-live="polite"></div>
    </div>`;
  const svIds = ['fwdP', 'fwdS', 'midP', 'midS', 'aftP', 'aftS'];
  let svSource = null; // 'sim' when the marks were read from the simulator
  function fillSurvey(readings, density, source) {
    for (const k of svIds) $(`#sv-${k}`).value = readings[k].toFixed(3);
    if (density) $('#sv-density').value = String(density);
    svSource = source;
    renderSurvey();
  }
  function deductiblesFromSim(result) {
    const non = result.loaded.items.filter((i) => i.group !== 'cargo').reduce((s, i) => s + i.weight, 0);
    return Math.max(0, non);
  }
  function renderSurvey() {
    const r = Object.fromEntries(svIds.map((k) => [k, num($(`#sv-${k}`))]));
    const out = $('#sv-out');
    if (svIds.some((k) => !Number.isFinite(r[k]))) {
      out.innerHTML = '<p class="note">Enter all six readings, or read them from the simulator.</p>';
      return;
    }
    const density = num($('#sv-density'));
    if (!(density >= 0.98 && density <= 1.05)) {
      out.innerHTML = '<p class="note is-warn">Enter the water density, 0.980 to 1.050 t/m³.</p>';
      return;
    }
    const caseNo = $('#sv-case').value ? Number($('#sv-case').value) : undefined;
    const s = draftSurvey(model, r, { density, caseNo });
    const deduct = num($('#sv-deduct'));
    const cargo = deduct >= 0 ? surveyCargo(model, s.trimmed.displacement, deduct) : null;
    const result = getResult();
    const trimTxt = (t) => `${f(Math.abs(t), 3)} m ${t < 0 ? 'by the stern' : t > 0 ? 'by the head' : ''}`;
    const rows = [
      ['②', 'Mean of port and starboard (fwd / mid / aft)', `${f(s.marks.fwd, 3)} / ${f(s.marks.mid, 3)} / ${f(s.marks.aft, 3)} m`],
      ['③', `Corrections to the perpendiculars (case ${s.perp.caseNo}, marks ${f(s.perp.between, 2)} m apart)`, `${f(s.perp.corr.fwd, 4)} / ${f(s.perp.corr.mid, 4)} / ${f(s.perp.corr.aft, 4)} m`],
      ['④', 'Drafts at FP / midship / AP', `${f(s.perp.fwd, 4)} / ${f(s.perp.mid, 4)} / ${f(s.perp.aft, 4)} m`],
      ['⑤', 'Mean of means (ⓐ + 6ⓑ + ⓒ)/8', `${f(s.meanOfMeans, 4)} m`],
      ['⑥', 'Trim ⓒ − ⓐ', trimTxt(s.trim)],
      ['⑦', `Deflection ⓑ − ⑤ (${s.deflection >= 0 ? 'sagging' : 'hogging'})`, `${f(s.deflection, 4)} m`],
      ['⑧', 'TPC at ⑤', `${f(s.tpc, 2)} t/cm`],
      ['⑨', 'LCF at ⑤ (from midship, + fwd)', `${f(s.lcf, 3)} m`],
      ['⑩', 'Displacement at ⑤, even keel (6.1)', `${f(s.evenKeel, 1)} t`],
      ['⑪', 'Trim correction ⑥·⑧·⑨·100 / LBP', `${f(s.trimCorr, 1)} t`],
      ['⑫', 'Deflection correction 3·⑦·⑧·100 / 4 (as printed)', `${f(s.deflCorr, 1)} t`],
      ['⑬', 'Displacement in water of 1.025 t/m³', `${f(s.atStd, 1)} t`],
      ['⑮', `Displacement at ${f(s.density, 3)} t/m³ — 7.1 form`, `<strong>${f(s.displacement, 1)} t</strong>`],
    ];
    const diff = result && svSource === 'sim' ? s.trimmed.displacement - result.float.displacement : null;
    out.innerHTML = `
      <table class="crit-table survey-table"><thead><tr><th scope="col">Step</th><th scope="col">Item</th><th scope="col">Value</th></tr></thead>
      <tbody>${rows.map(([n, l, v]) => `<tr><th scope="row">${n}</th><td>${l}</td><td class="num">${v}</td></tr>`).join('')}</tbody></table>
      <div class="stat-grid survey-stats">
        <div class="stat stat-key"><span class="stat-label">Displacement, trimmed tables</span><span class="stat-value">${f(s.trimmed.displacement, 1)}<small> t</small></span></div>
        <div class="stat"><span class="stat-label">7.1 form minus trimmed tables</span><span class="stat-value">${f(s.displacement - s.trimmed.displacement, 1)}<small> t</small></span></div>
        ${cargo ? `<div class="stat"><span class="stat-label">Deadweight (Δ − light ship ${f(model.lightship.weight, 0)} t)</span><span class="stat-value">${f(cargo.deadweight, 1)}<small> t</small></span></div>
        <div class="stat stat-key"><span class="stat-label">Cargo (deadweight − deductibles)</span><span class="stat-value">${f(cargo.cargo, 1)}<small> t</small></span></div>` : ''}
        ${diff !== null ? `<div class="stat"><span class="stat-label">Simulator displacement</span><span class="stat-value">${f(result.float.displacement, 1)}<small> t (${diff >= 0 ? '+' : ''}${f(diff, 1)})</small></span></div>` : ''}
      </div>
      ${cargo ? '' : '<p class="note is-warn">Enter the deductibles (0 or more tonnes) to work out the cargo.</p>'}
      ${s.outsideTables ? '<p class="note is-warn">Draft or trim outside the hydrostatic tables: indicative only.</p>' : ''}
      ${svSource === 'sim' ? '<p class="note">Marks read from the simulator: still-water drafts of a rigid hull, the same on both sides (list averaged out), not six independent readings.</p>' : ''}
      <p class="note">The trimmed hydrostatic tables include the second-order trim effect that the single trim correction ⑪ leaves out. The form adds ⑫ on top of the mean of means ⑤, which already allows for hog and sag; the booklet's own deadweight measurement (reference 1) reads the trimmed tables at ⑤ and has no ⑫. Cargo uses the trimmed tables.</p>`;
  }
  survey.querySelector('#sv-form').addEventListener('input', (e) => {
    if (svIds.some((k) => e.target.id === `sv-${k}`)) {
      svSource = null;
    }
    renderSurvey();
  });
  survey.querySelector('#sv-case').addEventListener('change', renderSurvey);
  $('#sv-from-sim').addEventListener('click', () => {
    const result = getResult();
    if (!result) return;
    const m = markReadings(model, result.float);
    // Keep the aft-mark case the readings were generated for: rounding may land on the case boundary.
    $('#sv-case').value = String(m.caseNo);
    fillSurvey(m, model.rho, 'sim');
  });
  $('#sv-example').addEventListener('click', () => {
    $('#sv-case').value = '';
    $('#sv-deduct').value = '0';
    fillSurvey(BOOKLET_SURVEY, BOOKLET_SURVEY.density, 'booklet');
  });
  $('#sv-deduct-sim').addEventListener('click', () => {
    const result = getResult();
    if (!result) return;
    $('#sv-deduct').value = deductiblesFromSim(result).toFixed(0);
    renderSurvey();
  });

  // ── Ullage and VCF ────────────────────────────────────────────────────
  const ullage = $('#tool-ullage');
  const tankOptions = model.tanks
    .filter((t) => t.table && (t.group === 'cargo' || t.group === 'fuel' || t.group === 'diesel'))
    .map((t) => `<option value="${t.id}">${esc(displayName(t))}</option>`)
    .join('');
  ullage.innerHTML = `${head(TOOLS[1], 'Turn an ullage reading into cargo quantity: observed volume from the tank table, volume correction to 15 °C (ASTM/API Table 54A or 54B), weight in vacuum and in air.')}
    <div class="tool-grid">
      <form class="tool-form" id="ul-form" autocomplete="off">
        <label class="field"><span>Tank</span><select id="ul-tank">${tankOptions}</select></label>
        <div class="row gap wrap">
          <label class="field field-num"><span>Ullage (m)</span><input type="number" step="0.001" min="0" id="ul-ullage" value="2.000"></label>
          <label class="field field-num"><span>Temperature (°C)</span><input type="number" step="0.1" id="ul-temp" value="35.0"></label>
          <label class="field field-num"><span>Density at 15 °C (kg/m³)</span><input type="number" step="0.1" min="600" max="1100" id="ul-rho" value="860.0"></label>
          <label class="field field-num"><span>Free water (m³)</span><input type="number" step="0.1" min="0" id="ul-water" value="0"></label>
        </div>
        <label class="field"><span>Volume correction table</span><select id="ul-table">${Object.entries(VCF_TABLES)
          .map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`)
          .join('')}</select></label>
        <div class="row gap wrap">
          <button class="btn" type="button" id="ul-from-sim">Ullage from the simulator</button>
          <button class="btn btn-primary" type="button" id="ul-apply">Load this tank in the simulator</button>
        </div>
        <p class="note" id="ul-applied" role="status"></p>
      </form>
      <div class="tool-out" id="ul-out" aria-live="polite"></div>
    </div>`;
  const ulTank = () => model.tankById.get($('#ul-tank').value);
  function ulInput() {
    return {
      ullage: num($('#ul-ullage')),
      temp: num($('#ul-temp')),
      rho15: num($('#ul-rho')),
      table: $('#ul-table').value,
      freeWater: num($('#ul-water')),
    };
  }
  /** { tank, q } or { tank, problems } when the input cannot be worked. */
  function ulQuantity() {
    const tank = ulTank();
    const input = ulInput();
    const problems = cargoInputProblems(tank, input);
    return problems.length ? { tank, problems } : { tank, q: cargoQuantity(tank, input) };
  }
  function renderUllage() {
    const { tank, q, problems } = ulQuantity();
    if (problems) {
      $('#ul-out').innerHTML = `<p class="note is-warn">Check the input: ${problems.map(esc).join('; ')}.</p>`;
      $('#ul-apply').disabled = true;
      return;
    }
    const depth = tankDepth(tank);
    const over = q.fill > maxFillFor(tank) + 1e-9;
    const rows = [
      ['Tank depth (table bottom to top)', `${f(depth.depth, 3)} m`],
      ['Liquid level above the tank bottom', `${f(Math.max(0, depth.depth - num($('#ul-ullage'))), 3)} m`],
      ['Total observed volume TOV', `${f(q.tov, 1)} m³ (${f(q.fill, 1)} %)`],
      ['Gross observed volume GOV = TOV − free water', `${f(q.gov, 1)} m³`],
      [`VCF ${$('#ul-table').value}${q.band ? ` — ${esc(q.band)}` : ''}`, q.vcf === null ? 'outside the table' : f(q.vcf, 4)],
      ['Gross standard volume GSV = GOV × VCF', `${f(q.gsv, 1)} m³`],
      ['Weight in vacuum = GSV × ρ15', `<strong>${f(q.weightVac, 1)} t</strong>`],
      ['Weight in air = GSV × (ρ15 − 0.0011)', `${f(q.weightAir, 1)} t`],
      ['Oil density at tank temperature', `${f(q.sgObserved, 4)} t/m³`],
    ];
    $('#ul-out').innerHTML = `
      <table class="crit-table"><tbody>${rows.map(([l, v]) => `<tr><th scope="row">${l}</th><td class="num">${v}</td></tr>`).join('')}</tbody></table>
      ${over ? `<p class="note is-warn">Above the ${maxFillFor(tank)} % filling limit: loading the simulator stops at ${maxFillFor(tank)} %.</p>` : ''}
      ${q.vcf === null ? '<p class="note is-warn">Density outside the chosen table.</p>' : ''}
      ${q.tov > q.gov ? '<p class="note">Loading the simulator mixes the free water into the oil by mass: the weight is right, the centre of gravity is not (the water lies at the bottom), and the simulator counts it as cargo.</p>' : ''}
      <p class="note">Tank tables are for even keel; trim and list corrections to the ullage are not applied. Temperatures from ${TEMP_RANGE[0]} to ${TEMP_RANGE[1]} °C are accepted; the printed tables end earlier for light oils.</p>`;
    $('#ul-apply').disabled = q.vcf === null;
  }
  ullage.querySelector('#ul-form').addEventListener('input', () => {
    $('#ul-applied').textContent = '';
    renderUllage();
  });
  $('#ul-from-sim').addEventListener('click', () => {
    const tank = ulTank();
    const e = store.state.tanks[tank.id];
    $('#ul-ullage').value = ullageFromVolume(tank, e?.volume ?? 0).toFixed(3);
    $('#ul-applied').textContent = '';
    renderUllage();
  });
  $('#ul-apply').addEventListener('click', () => {
    const { tank, q } = ulQuantity();
    if (!q || q.vcf === null || !(q.tov >= 0)) return;
    // Oil at its tank temperature plus any free water (taken as sea water) in the same volume.
    const water = q.tov - q.gov;
    const sg = q.tov > 0 ? (q.gov * q.sgObserved + water * model.rho) / q.tov : q.sgObserved;
    store.setTankVolume(tank.id, q.tov, sg);
    onLoaded?.();
    const fill = store.fillOf(tank.id);
    $('#ul-applied').textContent = `${displayName(tank)} set to ${f(fill, 1)} % at ${f(sg, 4)} t/m³${fill < q.fill - 1e-6 ? ` (capped at ${maxFillFor(tank)} %)` : ''}${water > 0 ? ', free water mixed in by mass' : ''}.`;
  });

  // ── Sequence ──────────────────────────────────────────────────────────
  const seq = $('#tool-sequence');
  seq.innerHTML = `${head(TOOLS[2], 'Record loading conditions as steps and check every step and sampled stages in between: in port GoM of at least 0.15 m (MARPOL Annex I Reg. 27) and the harbour strength limits, at sea the IMO intact criteria and the seagoing limits.')}
    <div class="tool-grid">
      <form class="tool-form" id="sq-form" autocomplete="off">
        <div class="row gap wrap">
          <label class="field grow"><span>Step name</span><input type="text" id="sq-name" maxlength="60" placeholder="e.g. After No.3 pair loaded"></label>
          <button class="btn btn-primary" type="button" id="sq-add">Add current loading</button>
        </div>
        <ol class="seq-steps" id="sq-steps"></ol>
        <div class="row gap wrap">
          <label class="field field-num"><span>Stages between steps</span><select id="sq-sub">${[0, 1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === 3 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <label class="field"><span>Check as</span><select id="sq-limits"><option value="port">In port (harbour limits, GoM)</option><option value="sea">At sea (seagoing limits, IMO criteria)</option></select></label>
          <button class="btn" type="button" id="sq-run">Check sequence</button>
          <button class="btn btn-ghost" type="button" id="sq-example">Example: ballast to full load</button>
        </div>
        <p class="note" id="sq-status" role="status" aria-live="polite"></p>
      </form>
      <div class="tool-out" id="sq-out" aria-live="polite"></div>
    </div>`;
  let steps = listSequence(storage);
  let seqShown = false; // a verdict is on screen and must follow every change
  const persistSteps = () => saveSequence(storage, steps);
  const seqChanged = () => {
    if (seqShown && steps.length) runSeq();
    else {
      $('#sq-out').innerHTML = '';
      seqShown = false;
    }
  };
  function renderSteps() {
    const ol = $('#sq-steps');
    if (!steps.length) {
      ol.innerHTML = '<li class="seq-empty">No steps yet. Set up a loading in the simulator and add it here.</li>';
    } else {
      ol.innerHTML = steps
        .map((s, i) => {
          const dwt = Object.values(s.tanks).reduce((a, t) => a + t.volume * t.sg, 0);
          return `<li class="seq-step" data-i="${i}">
            <span class="seq-name">${esc(s.name)}</span>
            <span class="seq-meta">${f(dwt, 0)} t in tanks</span>
            <span class="seq-actions">
              <button class="btn btn-small" type="button" data-act="load" title="Load this step in the simulator">Load</button>
              <button class="btn btn-small" type="button" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(s.name)} up">↑</button>
              <button class="btn btn-small" type="button" data-act="down" ${i === steps.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(s.name)} down">↓</button>
              <button class="btn btn-small" type="button" data-act="remove" aria-label="Remove ${esc(s.name)}">×</button>
            </span></li>`;
        })
        .join('');
    }
    $('#sq-run').disabled = steps.length < 1;
  }
  $('#sq-steps').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const i = Number(b.closest('[data-i]').dataset.i);
    const act = b.dataset.act;
    if (act === 'load') {
      const step = steps[i];
      store.loadRecord(restore(model, step, store.conditions));
      const message = `Loaded step ${i + 1}: “${step.name}”.`;
      $('#sq-status').textContent = message;
      onLoaded?.({ source: 'sequence', message, switchToSim: true });
      return;
    }
    $('#sq-status').textContent = '';
    if (act === 'up' && i > 0) [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]];
    if (act === 'down' && i < steps.length - 1) [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]];
    if (act === 'remove') steps.splice(i, 1);
    persistSteps();
    renderSteps();
    seqChanged();
  });
  $('#sq-add').addEventListener('click', () => {
    const name = $('#sq-name').value.trim() || `Step ${steps.length + 1}`;
    steps.push(snapshot(store.state, name));
    $('#sq-name').value = '';
    $('#sq-status').textContent = '';
    persistSteps();
    renderSteps();
    seqChanged();
  });
  $('#sq-example').addEventListener('click', () => {
    $('#sq-status').textContent = '';
    const ids = [
      ['typical-04', 'Ballast departure'],
      ['typical-19', 'Segregated part load'],
      ['typical-13', 'Full load departure'],
    ];
    steps = ids
      .filter(([id]) => store.conditions.some((c) => c.id === id))
      .map(([id, name]) => {
        const tmp = { presetId: id, ...store.presetCondition(id), fsmMode: 'actual' };
        return snapshot(tmp, name);
      });
    persistSteps();
    renderSteps();
    runSeq();
  });
  function runSeq() {
    if (!steps.length) return;
    const limits = $('#sq-limits').value;
    const res = runSequence(
      model,
      steps.map((s) => ({ name: s.name, condition: restore(model, s, store.conditions) })),
      { substeps: Number($('#sq-sub').value), limits },
    );
    seqShown = true;
    const cls = (pct) => (pct >= 100 ? 'is-err' : pct >= 90 ? 'is-warn' : '');
    const rows = res.stages
      .map(
        (s) => `<tr class="${s.intermediate ? 'is-stage' : 'is-step'}">
          <th scope="row">${s.intermediate ? `<span class="stage-mark">${f(s.fraction * 100, 0)} %</span> → ${esc(s.name)}` : esc(s.name)}</th>
          <td class="num">${f(s.displacement, 0)}</td>
          <td class="num">${f(s.draftFwd, 2)} / ${f(s.draftAft, 2)}</td>
          <td class="num">${f(s.trim, 2)}</td>
          <td class="num ${s.marpolGm ? '' : 'is-err'}">${f(s.gom, 2)}</td>
          <td class="num ${cls(s.bmPct)}">${f(s.bmPct, 0)}</td>
          <td class="num ${cls(s.sfPct)}">${f(s.sfPct, 0)}</td>
          <td>${limits === 'sea' ? pill(s.imoPass) : `<span class="muted">${s.imoPass ? 'Pass' : 'Fail'}</span>`}</td>
        </tr>`,
      )
      .join('');
    const w = res.worst;
    $('#sq-out').innerHTML = `
      <p class="seq-verdict">${pill(res.pass, 'Sequence OK', 'Sequence fails')} at ${res.sampled} sampled stages (${limits === 'sea' ? 'at sea' : 'in port'}). Worst BM ${f(w.bm?.bmPct, 0)} % (${esc(w.bm?.name ?? '')}${w.bm?.intermediate ? ', between steps' : ''}), lowest GoM ${f(w.gom?.gom, 2)} m, largest trim ${f(Math.abs(w.trim?.trim ?? 0), 2)} m.</p>
      <div class="table-scroll"><table class="crit-table seq-table">
        <thead><tr><th scope="col">Stage</th><th scope="col">Δ (t)</th><th scope="col">dF / dA (m)</th><th scope="col">Trim (m)</th><th scope="col">GoM (m)</th><th scope="col">BM %</th><th scope="col">SF %</th><th scope="col">IMO</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      ${res.warnings.length ? `<p class="note is-warn">Indicative only — at some stages: ${res.warnings.map((k) => esc(WARNING_TEXT[k] ?? k)).join('; ')}.</p>` : ''}
      <p class="note">Between steps every changing tank is filled or emptied at the same time; only the stages listed are checked. GoM below ${MARPOL_MIN_GM} m and strength at or above 100 % of the ${limits === 'port' ? 'harbour' : 'seagoing'} limits fail the sequence${limits === 'sea' ? ', and so does any IMO criterion' : ''}. This is not the Reg. 27 design assessment (booklet 3.2).</p>`;
  }
  $('#sq-run').addEventListener('click', runSeq);
  $('#sq-sub').addEventListener('change', seqChanged);
  $('#sq-limits').addEventListener('change', seqChanged);

  // ── Weather criterion ─────────────────────────────────────────────────
  const weather = $('#tool-weather');
  weather.innerHTML = `${head(TOOLS[3], 'Severe wind and rolling criterion of the IS Code (2.3) for the current loading. The booklet has no windage profile: the superstructure area below is an assumed teaching value — change it to see its effect.')}
    <div class="tool-grid">
      <form class="tool-form" id="wx-form" autocomplete="off">
        <div class="row gap wrap">
          <label class="field field-num"><span>Superstructure area (m²)</span><input type="number" step="10" min="${WEATHER_LIMITS.superArea[0]}" max="${WEATHER_LIMITS.superArea[1]}" id="wx-area" value="${DEFAULT_WINDAGE.superArea}"></label>
          <label class="field field-num"><span>Its centroid above deck (m)</span><input type="number" step="0.5" min="${WEATHER_LIMITS.superHeight[0]}" max="${WEATHER_LIMITS.superHeight[1]}" id="wx-height" value="${DEFAULT_WINDAGE.superHeight}"></label>
          <label class="field field-num"><span>Bilge keel area Ak (m²)</span><input type="number" step="1" min="${WEATHER_LIMITS.bilgeKeelArea[0]}" max="${WEATHER_LIMITS.bilgeKeelArea[1]}" id="wx-ak" value="${DEFAULT_WINDAGE.bilgeKeelArea}"></label>
        </div>
        <p class="note">Hull side from the waterline to the upper deck over the overall length is added to the superstructure area. Ak = 0 means no bilge keels (k = 1.0). Accepted ranges for this ship: superstructure area 0–${WEATHER_LIMITS.superArea[1].toLocaleString('en-GB')} m², centroid height 0–${WEATHER_LIMITS.superHeight[1]} m, bilge keel area 0–${WEATHER_LIMITS.bilgeKeelArea[1].toLocaleString('en-GB')} m².</p>
      </form>
      <div class="tool-out" id="wx-out" aria-live="polite"></div>
    </div>
    <div class="chart-wrap weather-chart"><canvas id="wx-chart" class="chart" role="img" aria-label="Weather criterion chart"></canvas></div>`;
  let lastWeather = null;
  function renderWeather() {
    const result = getResult();
    if (!result) return;
    const input = {
      superArea: num($('#wx-area')),
      superHeight: num($('#wx-height')),
      bilgeKeelArea: num($('#wx-ak')),
    };
    const problems = weatherInputProblems(input);
    if (problems.length) {
      lastWeather = null;
      $('#wx-out').innerHTML = `<p class="note is-warn">Check the input: ${problems.map(esc).join('; ')}.</p>`;
      const canvas = $('#wx-chart');
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const w = weatherCriterion(model, result, input);
    lastWeather = { w, gz: gzFunction(result.stability) };
    const fx = w.factors;
    $('#wx-out').innerHTML = `
      <table class="crit-table"><thead><tr><th scope="col">Criterion</th><th scope="col">Value</th><th scope="col">Required</th><th scope="col"><span class="sr-only">Result</span></th></tr></thead><tbody>
        <tr><th scope="row">Steady heel φ0 under lw1</th><td class="num">${w.phi0 === null ? '—' : `${f(w.phi0, 1)}°`}</td><td class="num">≤ ${f(w.phiLimit, 1)}°</td><td>${pill(w.passHeel)}</td></tr>
        <tr><th scope="row">Area b (righting)</th><td class="num">${f(w.areaB, 3)} m·rad</td><td class="num">≥ a = ${f(w.areaA, 3)}</td><td>${pill(w.passArea)}</td></tr>
      </tbody></table>
      <dl class="kv">
        <dt>Windage A / lever Z</dt><dd>${f(w.wind.area, 0)} m² / ${f(w.wind.Z, 2)} m</dd>
        <dt>lw1 / lw2</dt><dd>${f(w.lw1, 4)} / ${f(w.lw2, 4)} m</dd>
        <dt>Roll angle φ1</dt><dd>${f(w.phi1, 1)}°</dd>
        <dt>φ2 = min(50°, θf ${f(w.thetaF, 1)}°, φc ${w.phiC === null ? '—' : `${f(w.phiC, 1)}°`})</dt><dd>${f(w.phi2, 1)}°</dd>
        <dt>Deck edge immersion</dt><dd>${f(w.deckEdge, 1)}°</dd>
        <dt>X1 (B/d ${f(fx.bOverD, 2)}) · X2 (CB ${f(fx.cb, 3)}) · k</dt><dd>${f(fx.x1, 3)} · ${f(fx.x2, 3)} · ${f(fx.k, 3)}</dd>
        <dt>Roll period T / s · r</dt><dd>${f(fx.period, 1)} s / ${f(fx.s, 4)} · ${f(fx.r, 3)}</dd>
      </dl>
      ${w.warnings.length ? `<p class="note is-warn">Outside the range of the IS Code roll formula (${w.warnings.map(esc).join('; ')}): indicative only.</p>` : ''}`;
    drawWeather($('#wx-chart'), w, lastWeather.gz);
  }
  weather.querySelector('#wx-form').addEventListener('input', renderWeather);
  new ResizeObserver(() => {
    if (lastWeather && active === 'weather') drawWeather($('#wx-chart'), lastWeather.w, lastWeather.gz);
  }).observe($('#wx-chart'));

  // ── Tabs and refresh ──────────────────────────────────────────────────
  function show(id) {
    active = id;
    root.querySelectorAll('.tool-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tool === id)));
    for (const t of TOOLS) $(`#tool-${t.id}`).hidden = t.id !== id;
    refresh();
  }
  root.querySelectorAll('.tool-tab').forEach((b) => {
    b.addEventListener('click', () => show(b.dataset.tool));
    b.addEventListener('keydown', (e) => {
      const i = TOOLS.findIndex((t) => t.id === b.dataset.tool);
      const next = e.key === 'ArrowRight' ? (i + 1) % TOOLS.length : e.key === 'ArrowLeft' ? (i - 1 + TOOLS.length) % TOOLS.length : null;
      if (next === null) return;
      e.preventDefault();
      show(TOOLS[next].id);
      root.querySelector(`#tool-tab-${TOOLS[next].id}`).focus();
    });
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('.help-btn');
    if (b && root.contains(b)) {
      e.stopPropagation();
      onTopic(b.dataset.help);
    }
  });

  /** Re-render whatever depends on the current loading. */
  function refresh() {
    if (active === 'weather') renderWeather();
    if (active === 'ullage') renderUllage();
    if (active === 'survey') renderSurvey();
  }

  renderSteps();
  renderUllage();
  renderSurvey();
  return { refresh, show, get active() { return active; } };
}

/** Engine result for a stored step (used by tests and the report). */
export function computeRecord(model, record, conditions) {
  return compute(model, restore(model, record, conditions));
}
