// Application wiring: data → model → store → engine → views. The engine never touches the DOM.

import { buildModel, compute } from '../engine/index.js';
import { loadData } from './data.js';
import { createStore } from './store.js';
import { createPlan } from '../ui/plan.js';
import { createTankPanel } from '../ui/panel.js';
import { drawGz, drawLoads, drawStrength } from '../ui/charts.js';
import { renderBookletCompare, renderCriteria, renderSentences, renderStrength, renderSummary } from '../ui/results.js';
import { renderPointsTable } from '../ui/points.js';
import { SCENARIOS, buildScenario } from '../edu/scenarios.js';
import { TOPICS, topicById } from '../edu/notes.js';
import { createQuiz } from '../ui/quiz-view.js';
import { registerServiceWorker } from './pwa.js';
import { presetLabel } from './labels.js';

export const VERSION = '0.2.3';

const $ = (sel) => document.querySelector(sel);

const PRESET_GROUPS = [
  { label: 'Ballast', ids: ['typical-01', 'typical-03', 'typical-04', 'typical-05', 'typical-06', 'typical-07', 'typical-08', 'typical-09', 'typical-10', 'typical-11', 'typical-12', 'typical-38'] },
  { label: 'Homogeneous full load', ids: ['typical-13', 'typical-14', 'typical-15', 'typical-16', 'typical-17', 'typical-18'] },
  { label: 'Segregated loads', ids: Array.from({ length: 18 }, (_, i) => `typical-${String(19 + i).padStart(2, '0')}`) },
  { label: 'Special', ids: ['typical-02', 'typical-37', 'typical-39'] },
];

async function main() {
  const boot = $('#boot');
  let data;
  try {
    data = await loadData();
  } catch (err) {
    boot.textContent = `Could not load the ship data: ${err.message}`;
    boot.classList.add('is-error');
    return;
  }
  const model = buildModel(data);
  const conditions = data.conditions.conditions;
  const store = createStore(model, conditions);
  const { state } = store;
  let result = null;
  let scene = null;
  let pristine = true; // condition unchanged since the preset was loaded

  // ── Preset menu ───────────────────────────────────────────────────────
  const select = $('#preset-select');
  for (const g of PRESET_GROUPS) {
    const og = document.createElement('optgroup');
    og.label = g.label;
    for (const id of g.ids) {
      const rec = conditions.find((c) => c.id === id);
      if (!rec) continue;
      const o = document.createElement('option');
      o.value = id;
      o.textContent = presetLabel(rec.title);
      og.append(o);
    }
    select.append(og);
  }
  const scn = document.createElement('optgroup');
  scn.label = 'Loading mistakes';
  for (const s of SCENARIOS) {
    const o = document.createElement('option');
    o.value = s.id;
    o.textContent = s.label;
    scn.append(o);
  }
  select.append(scn);
  const choose = (id) => {
    pristine = true;
    if (id.startsWith('scn-')) store.loadScenario(buildScenario(model, conditions, id));
    else store.loadPreset(id);
    select.value = id;
  };
  select.addEventListener('change', () => choose(select.value));
  $('#reset-btn').addEventListener('click', () => choose(state.presetId ?? 'typical-04'));
  $('#empty-btn').addEventListener('click', () => {
    pristine = false;
    store.emptyAll();
  });
  $('#fsm-max').addEventListener('change', (e) => {
    pristine = false;
    store.set('fsmMode', e.target.checked ? 'max' : 'actual');
  });

  // Scenario chips.
  const chips = $('#scenario-chips');
  for (const s of SCENARIOS) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.type = 'button';
    b.textContent = s.label;
    b.title = s.explain;
    b.addEventListener('click', () => choose(s.id));
    chips.append(b);
  }

  // ── Panels ────────────────────────────────────────────────────────────
  const plan = createPlan($('#tank-plan'), model, {
    onSelect: (id) => {
      store.set('selectedTank', id);
      panel.reveal(id);
    },
  });
  const panel = createTankPanel($('#tank-groups'), model, store);

  // ── 3D scene (loaded lazily so a WebGL failure never blocks the calculator) ──
  import('../scene/scene.js')
    .then(({ createScene }) => {
      scene = createScene($('#scene'), model);
      if (result) scene.update(result, viewOpts());
      if (window.__stability3d) window.__stability3d.scene = scene;
    })
    .catch((err) => {
      $('#scene-wrap').classList.add('no-webgl');
      $('#scene-wrap').dataset.error = `3D view unavailable: ${err.message}`;
    });

  // Harbour limits are still-water values; a wave case is always judged against the seagoing envelope.
  const limits = () => (state.wave === 'still' ? state.limits : 'sea');
  const viewOpts = () => ({
    exaggeration: state.exaggeration,
    heat: state.heat,
    xray: state.xray,
    limits: limits(),
    wave: state.wave,
    selectedTank: state.selectedTank,
  });

  // On phones the stage is shown first; keep the DOM (and so the Tab order) in the same order.
  const phone = window.matchMedia('(max-width: 760px)');
  const placeStage = () => {
    const sim = $('#view-sim');
    const stage = sim.querySelector('.stage');
    const loading = sim.querySelector('.panel-loading');
    const active = document.activeElement;
    if (phone.matches) sim.insertBefore(stage, loading);
    else sim.insertBefore(loading, stage);
    if (active && active !== document.activeElement && active.isConnected) active.focus({ preventScroll: true });
  };
  phone.addEventListener('change', placeStage);
  placeStage();

  // ── Charts ────────────────────────────────────────────────────────────
  const chart = $('#chart');
  const pointsTable = $('#points-table');
  function drawChart() {
    if (!result) return;
    const showTable = state.chart === 'points';
    chart.hidden = showTable;
    pointsTable.hidden = !showTable;
    $('#chart-help').dataset.help = state.chart === 'gz' ? 'stability' : state.chart === 'loads' ? 'strength' : state.wave === 'still' ? 'strength' : 'waves';
    if (showTable) return renderPointsTable(pointsTable, result, limits());
    if (state.chart === 'gz') drawGz(chart, result);
    else if (state.chart === 'loads') drawLoads(chart, model, result);
    else drawStrength(chart, model, result, limits());
    chart.setAttribute('aria-label', chartLabel());
  }
  function chartLabel() {
    const s = result.stability;
    if (state.chart === 'gz') return `GZ curve: maximum ${s.maxGz.toFixed(2)} m at ${s.maxGzAngle.toFixed(1)} degrees, GoM ${s.gom.toFixed(2)} m.`;
    const src = result.wave ?? result.strength;
    const worst = src.points.reduce((a, p) => (p.bmPctSea > a.bmPctSea ? p : a));
    return `Shear force and bending moment along the ship. Highest bending moment ${Math.round(worst.bmPctSea)} percent of the seagoing limit at frame ${worst.frame}.`;
  }
  new ResizeObserver(() => drawChart()).observe(chart);

  // ── Recompute ─────────────────────────────────────────────────────────
  let pending = false;
  function recompute() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      const t0 = performance.now();
      result = compute(model, store.condition(), store.options());
      const ms = performance.now() - t0;
      document.body.dataset.computeMs = ms.toFixed(1);
      renderAll();
    });
  }

  // The radios show the limits actually applied; the stored harbour choice returns in still water.
  function syncLimitButtons() {
    for (const id of ['#wave-length', '#wave-height', '#crest-x']) {
      const input = document.querySelector(id);
      if (input) input.disabled = state.wave === 'still';
    }
    for (const b of document.querySelectorAll('[data-limits]')) {
      b.setAttribute('aria-checked', String(b.dataset.limits === limits()));
      if (b.dataset.limits === 'port') {
        b.disabled = state.wave !== 'still';
        b.title = b.disabled ? 'Harbour limits apply in still water only' : '';
      }
    }
  }

  function renderAll() {
    renderSummary($('#summary'), result);
    renderCriteria($('#criteria'), result);
    renderStrength($('#strength-summary'), result, limits());
    renderSentences($('#sentences'), result, limits(), openHelp);
    syncLimitButtons();
    const rec = conditions.find((c) => c.id === state.presetId);
    renderBookletCompare($('#booklet-compare'), result, rec, pristine && state.wave === 'still' && state.fsmMode === 'actual');
    panel.update(state, result.loaded);
    plan.update(store.fillOf, state.selectedTank);
    drawChart();
    scene?.update(result, viewOpts());
    window.__stability3d = { result, state, model, scene }; // test hook
  }

  store.on((_s, what) => {
    if (what === 'condition') recompute();
    else if (['wave', 'waveLength', 'waveHeight', 'crestX', 'fsmMode'].includes(what)) recompute();
    else if (['exaggeration', 'heat', 'xray'].includes(what)) scene?.setView(viewOpts());
    else if (what === 'limits') {
      syncLimitButtons();
      renderStrength($('#strength-summary'), result, limits());
      renderSentences($('#sentences'), result, limits(), openHelp);
      drawChart();
      scene?.setView(viewOpts());
    } else if (what === 'chart') drawChart();
    else if (what === 'selectedTank') {
      plan.update(store.fillOf, state.selectedTank);
      if (result) panel.update(state, result.loaded);
      scene?.setView(viewOpts());
    }
  });
  // Any slider edit means the condition no longer matches the booklet.
  $('#tank-groups').addEventListener('input', () => {
    pristine = false;
  });
  $('#tank-groups').addEventListener('click', (e) => {
    if (e.target.closest('.chip')) pristine = false;
  });

  // ── Segmented controls ────────────────────────────────────────────────
  function segmented(attr, key, after) {
    const buttons = document.querySelectorAll(`[data-${attr}]`);
    buttons.forEach((b) =>
      b.addEventListener('click', () => {
        buttons.forEach((x) => x.setAttribute(x.getAttribute('role') === 'tab' ? 'aria-selected' : 'aria-checked', String(x === b)));
        store.set(key, b.dataset[attr]);
        after?.(b.dataset[attr]);
      }),
    );
  }
  segmented('wave', 'wave', (mode) => {
    // Offset 0 puts the crest (hog) or the trough (sag) amidships; the engine shifts the trough itself.
    $('#crest-x').value = '0';
    $('#cx-out').textContent = '0';
    store.set('crestX', 0);
    document.body.dataset.wave = mode;
  });
  segmented('heat', 'heat', (mode) => {
    document.body.dataset.heat = mode;
  });
  document.body.dataset.heat = state.heat;
  const xrayBtn = $('#xray-btn');
  if (xrayBtn) {
    xrayBtn.addEventListener('click', () => {
      const next = !state.xray;
      xrayBtn.setAttribute('aria-pressed', String(next));
      store.set('xray', next);
    });
  }
  segmented('limits', 'limits');
  segmented('chart', 'chart');

  const slider = (id, outId, key, fmt = (v) => v) => {
    const input = $(id);
    input.addEventListener('input', () => {
      const v = Number(input.value);
      $(outId).textContent = fmt(v);
      store.set(key, v);
    });
  };
  slider('#exag', '#exag-out', 'exaggeration');
  slider('#wave-length', '#wl-out', 'waveLength');
  slider('#wave-height', '#wh-out', 'waveHeight', (v) => v.toFixed(1));
  slider('#crest-x', '#cx-out', 'crestX');

  // ── Help, Learn and Quiz ──────────────────────────────────────────────
  const helpDialog = $('#help-dialog');
  let helpTopic = null;
  function openHelp(id) {
    const t = topicById(id);
    if (!t) return;
    helpTopic = id;
    $('#help-title').textContent = t.title;
    $('#help-body').innerHTML = t.html;
    helpDialog.showModal();
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.help-btn');
    if (b) openHelp(b.dataset.help);
  });
  helpDialog.addEventListener('close', () => {
    if (helpDialog.returnValue === 'learn') setMode('learn', helpTopic);
  });
  $('#about-btn').addEventListener('click', () => $('#about-dialog').showModal());
  $('#about-version').textContent = `Version ${VERSION}.`;

  const toc = $('#learn-toc');
  const article = $('#learn-article');
  for (const t of TOPICS) {
    const a = document.createElement('button');
    a.className = 'toc-item';
    a.type = 'button';
    a.dataset.topic = t.id;
    a.textContent = t.title;
    a.addEventListener('click', () => showTopic(t.id));
    toc.append(a);
  }
  function showTopic(id) {
    const t = topicById(id) ?? TOPICS[0];
    article.innerHTML = `<h2>${t.title}</h2>${t.html}`;
    toc.querySelectorAll('.toc-item').forEach((b) => b.setAttribute('aria-current', String(b.dataset.topic === t.id)));
  }
  showTopic(TOPICS[0].id);

  const quiz = createQuiz($('#quiz-card'), model, conditions, {
    onTry: (condition) => {
      setMode('sim');
      pristine = false;
      store.loadScenario({ id: 'quiz', tanks: condition.tanks, constants: condition.constants });
      select.value = '';
    },
    onTopic: openHelp,
  });

  function setMode(mode, topic) {
    document.querySelectorAll('.mode-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
    for (const m of ['sim', 'learn', 'quiz']) $(`#view-${m}`).hidden = m !== mode;
    document.body.dataset.mode = mode;
    if (mode === 'learn' && topic) showTopic(topic);
    if (mode === 'quiz') quiz.ensure();
    if (mode === 'sim') {
      scene?.resize();
      drawChart();
    }
  }
  document.querySelectorAll('.mode-tab').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  // ── Start ─────────────────────────────────────────────────────────────
  const initial = new URLSearchParams(location.search).get('condition') ?? 'typical-04';
  choose(conditions.some((c) => c.id === initial) || initial.startsWith('scn-') ? initial : 'typical-04');
  boot.remove();
  document.body.classList.add('ready');
  registerServiceWorker();
}

main();
