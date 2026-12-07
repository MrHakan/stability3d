// Application wiring: data → model → store → engine → views. The engine never touches the DOM.

import { buildModel, compute } from '../engine/index.js';
import { loadData } from './data.js';
import { createStore, matchesBooklet } from './store.js';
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
import {
  SHARE_PARAM,
  clearCurrent,
  decodeShare,
  deleteRecord,
  encodeShare,
  listSaved,
  loadCurrent,
  restore,
  saveCurrent,
  saveRecord,
  snapshot,
} from './persist.js';
import { createTools } from '../ui/tools-view.js';
import { reportHtml } from '../ui/report.js';

export const VERSION = '0.3.2';

/** localStorage, or a throw-away map when it is blocked (private mode, file://); `persistent` tells which. */
function safeStorage() {
  try {
    const s = window.localStorage;
    const k = '__s3d_probe';
    s.setItem(k, '1');
    s.removeItem(k);
    return { storage: s, persistent: true };
  } catch {
    const m = new Map();
    return { storage: { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }, persistent: false };
  }
}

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
  let panel = null;
  let lastPresetId = 'typical-04'; // remembered for Reset even after Empty all
  let pristineScenario = false; // true while a scenario is loaded without tank edits
  let suppressDraft = false; // avoids writing a working draft during programmatic loads
  // When the page was opened on an address that names a loading (?c= or ?condition=), the address
  // follows the loading: an edit drops both (keeping the rest) so a reload restores the edit, and an
  // unchanged booklet condition is written back as ?condition=. A plain address is left alone. The
  // entry carries the flag in history.state, so it still follows after a reload of the edited page.
  const startUrl = new URL(location.href);
  const addressNamesLoad = startUrl.searchParams.has(SHARE_PARAM) || startUrl.searchParams.has('condition')
    || history.state?.follow === true;
  const followAddress = () => {
    if (!addressNamesLoad) return;
    try {
      const url = new URL(location.href);
      url.searchParams.delete(SHARE_PARAM);
      if (isUnchangedPreset()) url.searchParams.set('condition', state.presetId);
      else url.searchParams.delete('condition');
      if (url.href !== location.href || history.state?.follow !== true) {
        history.replaceState({ ...(history.state ?? {}), follow: true }, '', url);
      }
    } catch {
      // A sandboxed frame may refuse replaceState; the loading itself is unaffected.
    }
  };
  const storeDraft = (name) => {
    if (isUnchangedPreset()) clearCurrent(storage);
    else saveCurrent(storage, snapshot(state, name));
    followAddress();
  };

  // ── Preset menu ───────────────────────────────────────────────────────
  const select = $('#preset-select');
  const customOpt = document.createElement('option');
  customOpt.value = '__custom__';
  // Shown only while the loading is edited: added and removed, since Safari ignores a hidden option.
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
  const presetOptionLabel = (id) => {
    if (!id || id === '__custom__') return null;
    const opt = [...select.options].find((o) => o.value === id && o !== customOpt);
    return opt ? opt.textContent : null;
  };
  const isBookletUnchanged = () => matchesBooklet(model, conditions, state);
  const isUnchangedPreset = () =>
    isBookletUnchanged() || (pristineScenario && state.fsmMode === 'actual' && Boolean(state.presetId?.startsWith('scn-')));
  const stripEdited = (s) => s.replace(/\s*\(edited\)$/, '');
  const conditionName = () => {
    if (isBookletUnchanged()) return presetOptionLabel(state.presetId) ?? 'Custom loading';
    if (pristineScenario && state.fsmMode === 'actual' && state.presetId) {
      return presetOptionLabel(state.presetId) ?? 'Custom loading';
    }
    const { recordName, recordClean } = store.state;
    if (recordName) {
      const base = stripEdited(recordName);
      return recordClean ? recordName : `${base} (edited)`;
    }
    const base = state.presetId ? presetOptionLabel(state.presetId) ?? 'Custom loading' : 'Custom loading';
    return `${stripEdited(base)} (edited)`;
  };
  const syncSelect = () => {
    if (isUnchangedPreset() && presetOptionLabel(state.presetId)) {
      customOpt.remove();
      select.value = state.presetId;
    } else {
      if (!customOpt.isConnected) select.prepend(customOpt);
      customOpt.textContent = conditionName();
      select.value = '__custom__';
    }
  };

  const { storage, persistent } = safeStorage();
  const known = (id) => conditions.some((c) => c.id === id) || SCENARIOS.some((s) => s.id === id);
  const choose = (id, { keepDraft = false } = {}) => {
    if (!known(id)) id = 'typical-04';
    lastPresetId = id;
    const status = $('#file-status');
    if (status) status.textContent = '';
    pristineScenario = id.startsWith('scn-');
    suppressDraft = true;
    panel?.clearMessages();
    state.fsmMode = 'actual';
    $('#fsm-max').checked = false;
    if (id.startsWith('scn-')) store.loadScenario(buildScenario(model, conditions, id));
    else store.loadPreset(id);
    suppressDraft = false;
    if (!keepDraft) {
      clearCurrent(storage);
      followAddress();
    }
    syncSelect();
  };
  select.addEventListener('change', () => {
    if (select.value !== '__custom__') choose(select.value);
  });
  $('#reset-btn').addEventListener('click', () => choose(state.presetId && known(state.presetId) ? state.presetId : lastPresetId));
  $('#empty-btn').addEventListener('click', () => {
    pristineScenario = false;
    panel?.clearMessages();
    store.emptyAll();
  });
  $('#fsm-max').addEventListener('change', (e) => {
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
  panel = createTankPanel($('#tank-groups'), model, store);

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
    if (document.body.dataset.mode === 'tools') tools.refresh();
    renderSummary($('#summary'), result);
    renderCriteria($('#criteria'), result);
    renderStrength($('#strength-summary'), result, limits());
    renderSentences($('#sentences'), result, limits(), openHelp);
    syncLimitButtons();
    const rec = conditions.find((c) => c.id === state.presetId);
    renderBookletCompare($('#booklet-compare'), result, rec, isBookletUnchanged() && state.wave === 'still');
    syncSelect();
    panel.update(state, result.loaded);
    plan.update(store.fillOf, state.selectedTank);
    drawChart();
    scene?.update(result, viewOpts());
    window.__stability3d = { result, state, model, scene, tools }; // test hook
  }

  store.on((_s, what) => {
    if (what === 'condition' || what === 'fsmMode') {
      if (!suppressDraft && what === 'condition') pristineScenario = false;
      if (!suppressDraft) storeDraft(conditionName());
      syncSelect();
      recompute();
    } else if (['wave', 'waveLength', 'waveHeight', 'crestX'].includes(what)) recompute();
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
      pristineScenario = false;
      panel.clearMessages();
      store.loadScenario({ id: 'quiz', name: 'Quiz loading', tanks: condition.tanks, constants: condition.constants });
      syncSelect();
      say('');
    },
    onTopic: openHelp,
  });

  function setMode(mode, topic) {
    document.querySelectorAll('.mode-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
    for (const m of ['sim', 'tools', 'learn', 'quiz']) $(`#view-${m}`).hidden = m !== mode;
    document.body.dataset.mode = mode;
    if (mode === 'learn' && topic) showTopic(topic);
    if (mode === 'quiz') quiz.ensure();
    if (mode === 'tools') tools.refresh();
    if (mode === 'sim') {
      scene?.resize();
      drawChart();
    }
  }
  document.querySelectorAll('.mode-tab').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  // ── Save, share and print ─────────────────────────────────────────────
  const fileStatus = $('#file-status');
  const say = (text) => {
    fileStatus.textContent = text;
  };
  function openRecord(rec, how, { clearDraft = false } = {}) {
    let r;
    try {
      r = restore(model, rec, conditions, SCENARIOS.map((s) => s.id));
    } catch (err) {
      say(err.message);
      return false;
    }
    pristineScenario = false;
    suppressDraft = true;
    panel.clearMessages();
    store.loadRecord(r);
    if (r.presetId && known(r.presetId)) lastPresetId = r.presetId;
    $('#fsm-max').checked = state.fsmMode === 'max';
    suppressDraft = false;
    if (clearDraft) storeDraft(r.name);
    syncSelect();
    const notes = [];
    if (r.capped) notes.push(`${r.capped} tank${r.capped > 1 ? 's' : ''} capped at the filling limit`);
    if (r.dropped.length) notes.push(`${r.dropped.length} unknown tank${r.dropped.length > 1 ? 's' : ''} ignored`);
    if (r.droppedConstants) notes.push(`${r.droppedConstants} implausible constant${r.droppedConstants > 1 ? 's' : ''} ignored`);
    say(`${how} “${r.name}”${notes.length ? ` — ${notes.join(', ')}` : ''}.`);
    return true;
  }

  const saveDialog = $('#save-dialog');
  const savedList = $('#saved-list');
  function renderSaved() {
    const list = listSaved(storage);
    savedList.innerHTML = list.length ? '' : '<li class="saved-empty">Nothing saved yet.</li>';
    for (const rec of list) {
      const li = document.createElement('li');
      li.className = 'saved-item';
      const when = rec.savedAt ? new Date(rec.savedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
      li.innerHTML = '<span class="saved-name"></span><span class="saved-when"></span><span class="saved-actions"><button class="btn btn-small" type="button" data-act="open">Open</button><button class="btn btn-small btn-ghost" type="button" data-act="delete">Delete</button></span>';
      li.querySelector('.saved-name').textContent = rec.name;
      li.querySelector('.saved-when').textContent = when;
      li.querySelector('[data-act="open"]').setAttribute('aria-label', `Open ${rec.name}`);
      li.querySelector('[data-act="delete"]').setAttribute('aria-label', `Delete ${rec.name}`);
      li.querySelector('[data-act="open"]').addEventListener('click', () => {
        if (openRecord(rec, 'Opened', { clearDraft: true })) saveDialog.close();
      });
      li.querySelector('[data-act="delete"]').addEventListener('click', () => {
        if (!window.confirm(`Delete saved condition “${rec.name}”?`)) return;
        deleteRecord(storage, rec.name);
        if (state.recordName === rec.name) {
          state.recordName = null;
          state.recordClean = false;
          storeDraft(conditionName()); // the working draft no longer carries the deleted name
          syncSelect();
        }
        say(`Deleted “${rec.name}”.`);
        renderSaved();
      });
      savedList.append(li);
    }
  }
  $('#save-btn').addEventListener('click', () => {
    $('#save-name').value = conditionName();
    renderSaved();
    saveDialog.showModal();
    $('#save-name').select();
  });
  const doSave = () => {
    const name = $('#save-name').value.trim() || conditionName();
    if (listSaved(storage).some((r) => r.name === name)) {
      if (!window.confirm(`A saved condition named “${name}” already exists. Overwrite it?`)) return;
    }
    try {
      saveRecord(storage, snapshot(state, name));
      store.nameRecord(name);
      storeDraft(name);
      syncSelect();
      say(persistent ? `Saved “${name}”.` : `Saved “${name}” for this session only: browser storage is blocked, so it is lost when the page closes.`);
    } catch {
      say('Could not save: browser storage is full or blocked.');
    }
    renderSaved();
  };
  $('#save-confirm').addEventListener('click', doSave);
  $('#save-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      doSave();
    }
  });

  const shareUrl = () => {
    const url = new URL(location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set(SHARE_PARAM, encodeShare(model, snapshot(state, conditionName())));
    return url.toString();
  };
  $('#share-btn').addEventListener('click', async () => {
    const url = shareUrl();
    try {
      await navigator.clipboard.writeText(url);
      say('Link copied. Anyone who opens it gets this loading.');
    } catch {
      window.prompt('Copy this link:', url);
    }
  });

  const printRoot = $('#print-report');
  const fillReport = () => {
    if (!result) return;
    printRoot.innerHTML = reportHtml(model, result, { name: conditionName(), limits: limits(), version: VERSION, url: location.origin + location.pathname });
  };
  window.addEventListener('beforeprint', fillReport);
  $('#print-btn').addEventListener('click', () => {
    fillReport();
    window.print();
  });

  // ── Tools ─────────────────────────────────────────────────────────────
  const tools = createTools($('#tools-root'), model, store, {
    getResult: () => result,
    onTopic: openHelp,
    storage,
    onLoaded: (info) => {
      pristineScenario = false;
      $('#fsm-max').checked = state.fsmMode === 'max';
      syncSelect();
      if (info?.message) say(info.message);
      if (info?.switchToSim) {
        setMode('sim');
        $('#tab-sim')?.focus();
      }
    },
  });

  // ── Start ─────────────────────────────────────────────────────────────
  const params = new URLSearchParams(location.search);
  if (params.has(SHARE_PARAM)) {
    choose('typical-04', { keepDraft: true });
    try {
      openRecord(decodeShare(model, params.get(SHARE_PARAM)), 'Opened shared condition');
    } catch (err) {
      say(`${err.message}: showing the default condition.`);
    }
  } else if (params.has('condition')) {
    const initial = params.get('condition');
    choose(known(initial) ? initial : 'typical-04', { keepDraft: true });
  } else {
    const draft = loadCurrent(storage);
    if (draft) {
      choose('typical-04', { keepDraft: true });
      if (!openRecord(draft, 'Restored previous edited loading')) clearCurrent(storage);
    } else {
      choose('typical-04');
    }
  }
  if (params.get('mode') === 'tools') setMode('tools');
  boot.remove();
  document.body.classList.add('ready');
  registerServiceWorker();
}

main();
