// Check-point table: SF and BM at the booklet's 15 check frames against the permissible values.

const f = (v, d = 0) => (Number.isFinite(v) ? v.toLocaleString('en-GB', { maximumFractionDigits: d, minimumFractionDigits: d }) : '—');
const cls = (pct) => (pct == null ? '' : pct >= 100 ? 'is-err' : pct >= 90 ? 'is-warn' : '');

export function renderPointsTable(root, result, limits = 'sea') {
  const src = result.wave ?? result.strength;
  const port = limits === 'port';
  const rows = src.points
    .map((p) => {
      const sfA = p.allow[port ? 'sfPort' : 'sfSea'];
      const bmA = p.allow[port ? 'bmPort' : 'bmSea'];
      const sfPct = port ? p.sfPctPort : p.sfPctSea;
      const bmPct = port ? p.bmPctPort : p.bmPctSea;
      return `<tr>
        <th scope="row">${p.frame}</th><td>${f(p.x, 2)}</td>
        <td>${f(p.sf)}</td><td>${sfA ? `${f(sfA[0])} / ${f(sfA[1])}` : '—'}</td><td class="${cls(sfPct)}">${sfPct == null ? '—' : `${f(sfPct, 1)} %`}</td>
        <td>${f(p.bm)}</td><td>${f(bmA[0])} / ${f(bmA[1])}</td><td class="${cls(bmPct)}">${f(bmPct, 1)} %</td>
      </tr>`;
    })
    .join('');
  root.innerHTML = `<table class="data-table">
    <caption>${result.wave ? (result.wave.mode === 'hog' ? 'Wave crest amidships' : 'Wave trough amidships') : 'Still water'} — ${port ? 'harbour' : 'seagoing'} limits</caption>
    <thead><tr><th scope="col">Frame</th><th scope="col">x (m)</th>
      <th scope="col">SF (t)</th><th scope="col">Allowable + / −</th><th scope="col">SF %</th>
      <th scope="col">BM (t·m)</th><th scope="col">Hog / sag</th><th scope="col">BM %</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
}
