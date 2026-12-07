// Printable report of the current loading condition. Pure function: returns an HTML string.

import { GROUP_LABELS, GROUP_ORDER } from '../app/store.js';
import { displayName } from './plan.js';

const f = (v, d = 2) => (Number.isFinite(v) ? v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const pass = (ok) => `<span class="pill ${ok ? 'pill-ok' : 'pill-err'}">${ok ? 'Pass' : 'Fail'}</span>`;

/** Worst bending moment and shear force (% of the permissible value) over all strength points. */
export function worstStrength(points, limits) {
  const key = limits === 'port' ? 'Port' : 'Sea';
  let bm = null;
  let sf = null;
  for (const p of points) {
    if (!bm || p[`bmPct${key}`] > bm[`bmPct${key}`]) bm = p;
    if (p[`sfPct${key}`] != null && (!sf || p[`sfPct${key}`] > sf[`sfPct${key}`])) sf = p;
  }
  return { bm, sf, bmPct: bm?.[`bmPct${key}`] ?? null, sfPct: sf?.[`sfPct${key}`] ?? null };
}

/**
 * Report of a loading condition: loading table, floating position, IMO criteria and strength.
 * opts: { name, limits, version, date, url }
 */
export function reportHtml(model, result, { name = 'Loading condition', limits = 'sea', version = '', date = new Date(), url = '' } = {}) {
  const fl = result.float;
  const st = result.stability;
  const items = result.loaded.items;
  // Empty tanks still listed when they carry a printed free-surface moment (it is in the total).
  const tanks = items.filter((i) => i.kind === 'tank' && (i.weight > 0 || i.fsm > 0));
  const constants = items.filter((i) => i.kind !== 'tank' && i.weight > 0);
  const byGroup = GROUP_ORDER.map((g) => ({ g, list: tanks.filter((i) => i.group === g) })).filter((x) => x.list.length);
  const sum = (list) => list.reduce((s, i) => s + i.weight, 0);
  const loadRows = byGroup
    .map(({ g, list }) => {
      const rows = list
        .map((i) => {
          const tank = model.tankById.get(i.id);
          return `<tr><th scope="row">${esc(displayName(tank))}</th><td class="num">${f((i.volume / tank.capacity) * 100, 1)}</td><td class="num">${f(i.volume, 1)}</td><td class="num">${f(i.sg, 4)}</td><td class="num">${f(i.weight, 1)}</td><td class="num">${f(i.lcg, 2)}</td><td class="num">${f(i.vcg, 2)}</td><td class="num">${f(i.fsm, 0)}</td></tr>`;
        })
        .join('');
      return `<tbody><tr class="group-row"><th scope="rowgroup" colspan="4">${esc(GROUP_LABELS[g] ?? g)}</th><td class="num">${f(sum(list), 1)}</td><td colspan="3"></td></tr>${rows}</tbody>`;
    })
    .join('');
  const constRows = constants.length
    ? `<tbody><tr class="group-row"><th scope="rowgroup" colspan="4">Constants</th><td class="num">${f(sum(constants), 1)}</td><td colspan="3"></td></tr>${constants
        .map((i) => `<tr><th scope="row">${esc(i.name)}</th><td></td><td></td><td></td><td class="num">${f(i.weight, 1)}</td><td class="num">${f(i.lcg, 2)}</td><td class="num">${f(i.vcg, 2)}</td><td></td></tr>`)
        .join('')}</tbody>`
    : '';
  const trimText = Math.abs(fl.trim) < 0.005 ? 'even keel' : `${f(Math.abs(fl.trim))} m by the ${fl.trim < 0 ? 'stern' : 'head'}`;
  const list = result.list;
  const listText = list == null ? 'capsizes' : Math.abs(list) < 0.05 ? 'upright' : `${f(Math.abs(list), 1)}° to ${list > 0 ? 'starboard' : 'port'}`;
  const crit = st.criteria
    .map((c) => `<tr><th scope="row">${esc(c.label)}</th><td class="num">${f(c.value, c.unit === '°' ? 1 : 3)} ${esc(c.unit)}</td><td class="num">≥ ${f(c.min, c.unit === '°' ? 0 : 3)}</td><td>${pass(c.pass)}</td></tr>`)
    .join('');
  const src = result.wave ?? result.strength;
  const s = worstStrength(src.points, limits);
  const warn = result.warnings?.length ? `<p class="note is-warn">Indicative only: ${result.warnings.map(esc).join(', ')}.</p>` : '';
  const stamp = date.toISOString().slice(0, 16).replace('T', ' ');
  return `<article class="report">
  <header class="report-head">
    <h1>${esc(name)}</h1>
    <p>Stability 3D ${esc(version)} — 156k DWT reference tanker — ${stamp} UTC${url ? ` — <span class="report-url">${esc(url)}</span>` : ''}</p>
    <p class="report-disclaimer">Educational use only. Not an operational decision tool and not a class-approved loading computer.</p>
  </header>
  <section class="report-block">
    <h2>Floating position</h2>
    <table class="crit-table report-kv"><tbody>
      <tr><th scope="row">Displacement / deadweight</th><td class="num">${f(fl.displacement, 1)} t / ${f(fl.deadweight, 1)} t</td></tr>
      <tr><th scope="row">Drafts fwd / mid / aft${result.wave ? ' (still water)' : ''}</th><td class="num">${f(fl.draftFwd, 3)} / ${f(fl.draftMid, 3)} / ${f(fl.draftAft, 3)} m</td></tr>
      <tr><th scope="row">Trim / list</th><td class="num">${trimText} / ${listText}</td></tr>
      <tr><th scope="row">KG / FSM correction GGo / GoM</th><td class="num">${f(st.kg, 3)} / ${f(st.ggo, 3)} / ${f(st.gom, 3)} m</td></tr>
      <tr><th scope="row">Propeller immersion</th><td class="num">${f(result.propellerImmersion, 0)} %</td></tr>
      ${result.loadLine ? `<tr><th scope="row">Summer load line (booklet: ${f(result.loadLine.summerDraft, 3)} m / ${f(result.loadLine.summerDisplacement, 0)} t; simulator rounding allowance ${f(result.loadLine.draftAllowance * 1000, 0)} mm / ${f(result.loadLine.dispAllowance, 0)} t)</th><td class="num">${pass(result.loadLine.ok)}</td></tr>` : ''}
    </tbody></table>
  </section>
  <section class="report-block">
    <h2>Intact stability (IMO IS Code 2.2)</h2>
    <table class="crit-table"><thead><tr><th scope="col">Criterion</th><th scope="col">Value</th><th scope="col">Required</th><th scope="col">Result</th></tr></thead>
    <tbody>${crit}<tr><th scope="row">GoM vs booklet minimum</th><td class="num">${f(st.gom, 3)} m</td><td class="num">≥ ${f(st.minGM, 3)}</td><td>${pass(st.gom >= st.minGM)}</td></tr></tbody></table>
  </section>
  <section class="report-block">
    <h2>Longitudinal strength (${limits === 'port' ? 'harbour' : 'seagoing'} limits${result.wave ? ', on the wave' : ''})</h2>
    <table class="crit-table report-kv"><tbody>
      <tr><th scope="row">Bending moment</th><td class="num">${f(s.bmPct, 0)} % — ${f(Math.abs(s.bm?.bm ?? NaN), 0)} t·m ${s.bm?.bm >= 0 ? 'hogging' : 'sagging'} at Fr ${s.bm?.frame ?? '—'}</td><td>${pass(s.bmPct < 100)}</td></tr>
      <tr><th scope="row">Shear force</th><td class="num">${f(s.sfPct, 0)} % — ${f(Math.abs(s.sf?.sf ?? NaN), 0)} t at Fr ${s.sf?.frame ?? '—'}</td><td>${pass(s.sfPct < 100)}</td></tr>
    </tbody></table>
  </section>
  ${warn}
  <section class="report-block report-loading">
    <h2>Loading</h2>
    <table class="crit-table report-table">
      <thead><tr><th scope="col">Tank / item</th><th scope="col">Fill %</th><th scope="col">Volume m³</th><th scope="col">SG t/m³</th><th scope="col">Weight t</th><th scope="col">LCG m</th><th scope="col">VCG m</th><th scope="col">FSM t·m</th></tr></thead>
      ${loadRows}${constRows}
      <tfoot><tr><th scope="row">Light ship</th><td colspan="3"></td><td class="num">${f(model.lightship.weight, 1)}</td><td colspan="3"></td></tr>
      <tr><th scope="row">Displacement</th><td colspan="3"></td><td class="num">${f(fl.displacement, 1)}</td><td class="num">${f(result.loaded.lcg, 2)}</td><td class="num">${f(result.loaded.vcg, 2)}</td><td class="num">${f(result.loaded.fsm, 0)}</td></tr></tfoot>
    </table>
  </section>
</article>`;
}
