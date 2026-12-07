// Results panel: summary card, IMO criteria, strength summary, status sentences, booklet comparison.

import { describe } from '../edu/sentences.js';
import { bookletResult } from '../engine/presets.js';

const f = (v, d = 2) => (Number.isFinite(v) ? v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function stat(label, value, unit = '', cls = '') {
  return `<div class="stat ${cls}"><span class="stat-label">${label}</span><span class="stat-value">${value}<small>${unit}</small></span></div>`;
}

export function renderSummary(root, result) {
  const fl = result.wave ? { ...result.float, ...waveDrafts(result) } : result.float;
  const st = result.stability;
  const ll = result.loadLine;
  const waveTag = result.wave ? ' (wave)' : '';
  const trim = fl.trim;
  const trimText = Math.abs(trim) < 0.005 ? 'even keel' : `${f(Math.abs(trim))} m by ${trim < 0 ? 'stern' : 'head'}`;
  const list = result.list;
  const listText = list == null ? 'capsizes' : Math.abs(list) < 0.05 ? 'upright' : `${f(Math.abs(list), 1)}° ${list > 0 ? 'stbd' : 'port'}`;
  const hw = result.heavyWeather;
  root.innerHTML = `
    <div class="stat-grid">
      ${stat('Displacement', f(fl.displacement, 0), ' t', ll && !ll.ok ? 'stat-key is-err' : 'stat-key')}
      ${stat('Deadweight', f(fl.deadweight, 0), ' t')}
      ${stat(`Draft fwd${waveTag}`, f(fl.draftFwd), ' m', hw.ok ? '' : 'is-warn')}
      ${stat(`Draft mid${waveTag}`, f(fl.draftMid), ' m', ll && !ll.ok ? 'stat-key is-err' : 'stat-key')}
      ${stat(`Draft aft${waveTag}`, f(fl.draftAft), ' m')}
      ${stat(`Trim${waveTag}`, trimText, '', result.float.trimOutsideTables ? 'is-warn' : '')}
      ${stat('GoM', f(st.gom), ' m', st.gom < st.minGM || st.gom < 0.15 ? 'stat-key is-err' : 'stat-key')}
      ${stat(st.gom <= 0 && list != null ? 'Loll' : 'List', listText, '', list == null || Math.abs(list) >= 5 ? 'is-err' : Math.abs(list) >= 0.5 ? 'is-warn' : '')}
      ${stat('KG / KGo', `${f(st.kg)} / ${f(st.kgo)}`, ' m')}
      ${stat('Min GoM (booklet)', f(st.minGM), ' m')}
      ${stat('Propeller immersion', f(result.propellerImmersion, 0), ' %', result.propellerImmersion < 100 ? 'is-warn' : '')}
      ${stat('Still-water fwd draft vs 5.356 m', hw.ok ? 'OK' : 'Below', '', hw.ok ? 'is-ok' : 'is-warn')}
    </div>
    ${result.wave ? `<p class="note">Drafts on the wave are to the mean wave plane (local wave elevation not included): ${result.wave.mode === 'hog' ? 'crest' : 'trough'} amidships, λ ${f(result.wave.length, 0)} m, H ${f(result.wave.height, 1)} m. Displacement kept to ${f(result.wave.conservation.displacement, 1)} t, LCB to LCG within ${f(Math.abs(result.wave.conservation.lcg), 3)} m. Slamming and propeller checks use still-water drafts.</p>` : ''}
    ${warningNote(result)}`;
}

export const WARNING_TEXT = {
  hydrostatics: 'draft or trim outside the hydrostatic tables',
  'cross-curves': 'draft or trim outside the cross-curve tables',
  'gm-table': 'outside the booklet minimum-GoM table (nearest values used)',
  capsize: 'no positive righting lever up to 70°',
  'strength-balance': 'buoyancy centroid misses LCG by more than 0.1 m',
};

/** Results that rest on extrapolated tables or an unbalanced curve are flagged, never shown as plain passes. */
export function warningNote(result) {
  const w = result.warnings ?? [];
  if (!w.length) return '';
  return `<p class="note is-warn" data-warnings="${w.join(' ')}">Indicative only — ${w.map((k) => WARNING_TEXT[k] ?? k).join('; ')}.</p>`;
}

function waveDrafts(result) {
  const w = result.wave;
  // Drafts at the perpendiculars from the moulded draft amidships and the wave trim (still-water keel offset kept).
  const keel = result.float.draftMid - result.float.draftMoulded;
  return {
    draftMid: w.draftMoulded + keel,
    draftFwd: w.draftMoulded + keel + w.trim / 2,
    draftAft: w.draftMoulded + keel - w.trim / 2,
    trim: w.trim,
  };
}

export function renderCriteria(root, result) {
  const st = result.stability;
  const rows = st.criteria
    .map((c) => {
      const d = c.unit === '°' ? 1 : 3;
      return `<tr class="${c.pass ? 'pass' : 'fail'}">
        <th scope="row">${esc(c.label)}</th>
        <td class="num">${f(c.value, d)} <small>${c.unit}</small></td>
        <td class="num">≥ ${f(c.min, c.unit === '°' ? 0 : 3)}</td>
        <td><span class="pill ${c.pass ? 'pill-ok' : 'pill-err'}">${c.pass ? 'Pass' : 'Fail'}${st.qualified ? '' : '*'}</span></td>
      </tr>`;
    })
    .join('');
  const gmOk = st.gom >= st.minGM;
  const ll = result.loadLine;
  const loadLineHtml = ll
    ? `<div class="load-line-check ${ll.ok ? 'pass' : 'fail'}" role="region" aria-label="Summer load line check">
        <div class="ll-head">
          <span class="ll-label">Summer load line <small>(booklet ship data)</small></span>
          <span class="pill ${ll.ok ? 'pill-ok' : 'pill-err'}">${ll.ok ? 'Pass' : 'Overloaded'}</span>
        </div>
        <div class="ll-detail">Mid draft${result.wave ? ' (still water)' : ''} ${f(ll.draftMid, 3)} m (max ${f(ll.summerDraft, 3)} m) · Δ ${f(ll.displacement, 0)} t (max ${f(ll.summerDisplacement, 0)} t)</div>
        <div class="ll-note">Upright, in sea water, summer zone; a simulator rounding allowance of ${f(ll.draftAllowance * 1000, 0)} mm and ${f(ll.dispAllowance, 0)} t, not a rule figure.</div>
      </div>`
    : '';
  root.innerHTML = `<table class="crit-table">
    <thead><tr><th scope="col">Criterion</th><th scope="col">Value</th><th scope="col">Required</th><th scope="col"><span class="sr-only">Result</span></th></tr></thead>
    <tbody>${rows}
      <tr class="${gmOk ? 'pass' : 'fail'}"><th scope="row">GoM vs booklet minimum</th><td class="num">${f(st.gom, 3)} <small>m</small></td><td class="num">≥ ${f(st.minGM, 3)}</td>
      <td><span class="pill ${gmOk ? 'pill-ok' : 'pill-err'}">${gmOk ? 'Pass' : 'Fail'}${st.qualified ? '' : '*'}</span></td></tr>
    </tbody></table>
    ${loadLineHtml}
    ${st.qualified ? '' : '<p class="note is-warn">* Extrapolated beyond the booklet tables: verdict indicative only.</p>'}
    ${st.list ? `<p class="note">Areas are measured from the ${st.gom > 0 ? 'list' : 'loll'} angle (${f(Math.abs(st.list), 1)}°) on the curve for heel to the low side.</p>` : ''}
    <p class="note">Flooding angle ${st.floodAngle >= 90 ? 'not reached below 90°' : `${f(st.floodAngle, 1)}°`} (pump-room fan opening). FSM correction GGo ${f(st.ggo, 3)} m.</p>`;
}

export function renderStrength(root, result, limits = 'sea') {
  const src = result.wave ?? result.strength;
  const key = limits === 'port' ? 'Port' : 'Sea';
  let bm = null;
  let sf = null;
  for (const p of src.points) {
    if (!bm || p[`bmPct${key}`] > bm[`bmPct${key}`]) bm = p;
    if (p[`sfPct${key}`] != null && (!sf || p[`sfPct${key}`] > sf[`sfPct${key}`])) sf = p;
  }
  const cls = (pct) => (pct >= 100 ? 'is-err' : pct >= 90 ? 'is-warn' : 'is-ok');
  const closure = result.strength.closure;
  root.innerHTML = `
    <div class="bar-stat ${cls(bm[`bmPct${key}`])}">
      <div class="bar-head"><span>Bending moment</span><strong>${f(bm[`bmPct${key}`], 0)} %</strong></div>
      <div class="bar"><i style="width:${Math.min(100, bm[`bmPct${key}`]).toFixed(1)}%"></i></div>
      <div class="bar-foot">${f(Math.abs(bm.bm), 0)} t·m ${bm.bm >= 0 ? 'hogging' : 'sagging'} at Fr ${bm.frame}</div>
    </div>
    <div class="bar-stat ${cls(sf[`sfPct${key}`])}">
      <div class="bar-head"><span>Shear force</span><strong>${f(sf[`sfPct${key}`], 0)} %</strong></div>
      <div class="bar"><i style="width:${Math.min(100, sf[`sfPct${key}`]).toFixed(1)}%"></i></div>
      <div class="bar-foot">${f(Math.abs(sf.sf), 0)} t at Fr ${sf.frame}</div>
    </div>
    <p class="note">${limits === 'port' ? 'Harbour' : 'Seagoing'} permissible values${result.wave ? ' plus the IACS UR S11 wave load (teaching envelope; CSR tankers use their own rule formulas)' : ''}. Closing error before correction: SF ${f(closure.sf, 1)} t, BM ${f(closure.bm, 0)} t·m.</p>`;
}

export function renderSentences(root, result, limits, onTopic) {
  const items = describe(result, limits);
  root.innerHTML = items
    .map(
      (s) => `<li class="sentence is-${s.level}">${esc(s.text)}${s.topic ? ` <button class="link-btn" data-topic="${s.topic}">Why?</button>` : ''}</li>`,
    )
    .join('');
  root.querySelectorAll('[data-topic]').forEach((b) => b.addEventListener('click', () => onTopic(b.dataset.topic)));
}

/** When a booklet condition is loaded unchanged, show the printed results next to ours. */
export function renderBookletCompare(root, result, record, unchanged) {
  if (!record || !unchanged || !record.result) {
    root.innerHTML = '';
    return;
  }
  const b = bookletResult(record);
  const fl = result.float;
  // Same comparison as tools/validate.mjs: extremes over the whole length, not only the check frames.
  const st = result.strength;
  const ext = (k, sign) => (sign > 0 ? st[`${k}Ext`].max : st[`${k}Ext`].min);
  const rows = [
    ['Displacement (t)', b.displacement, fl.displacement, 0],
    ['Draft fwd (m)', b.draftFwd, fl.draftFwd, 3],
    ['Draft aft (m)', b.draftAft, fl.draftAft, 3],
    ['Trim (m)', b.trim, fl.trim, 3],
    ['GoM (m)', b.gom, result.stability.gom, 3],
    ['Max SF + (t)', b.sfMax, ext('sf', 1), 0],
    ['Max SF − (t)', b.sfMin, ext('sf', -1), 0],
    ['Max BM hog (t·m)', b.bmMax, ext('bm', 1), 0],
    ['Max BM sag (t·m)', b.bmMin, ext('bm', -1), 0],
  ];
  root.innerHTML = `<details class="compare"><summary>Booklet vs simulator (extremes along the length)</summary>
    <table class="crit-table"><thead><tr><th scope="col"></th><th scope="col">Booklet</th><th scope="col">Here</th></tr></thead><tbody>
    ${rows
      .filter((r) => Number.isFinite(r[1]))
      .map(([l, a, c, d]) => `<tr><th scope="row">${l}</th><td>${f(a, d)}</td><td>${f(c, d)}</td></tr>`)
      .join('')}
    </tbody></table></details>`;
}
