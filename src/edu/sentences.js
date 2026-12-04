// Plain-language status sentences generated from an engine result. No DOM.

const f = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '—');
const frameName = (p) => `Fr ${p.frame}`;

/**
 * @param result engine compute() result
 * @param limits 'sea' | 'port'
 * @returns {{ level: 'ok'|'warn'|'err'|'info', text: string, topic?: string }[]}
 */
export function describe(result, limits = 'sea') {
  const out = [];
  const fl = result.float;
  const st = result.stability;
  const src = result.wave ?? result.strength;
  const key = limits === 'port' ? 'Port' : 'Sea';

  // Longitudinal strength: worst bending moment at the check frames.
  let worst = null;
  for (const p of src.points) {
    const pct = p[`bmPct${key}`];
    if (pct != null && (!worst || pct > worst.pct)) worst = { p, pct };
  }
  if (worst) {
    const hog = worst.p.bm >= 0;
    const where = Math.abs(worst.p.x) < 50 ? 'amidships' : worst.p.x < 0 ? 'in the after body' : 'in the fore body';
    const cause = hog
      ? 'buoyancy exceeds weight amidships, so the hull bends with its ends down (hogging)'
      : 'weight exceeds buoyancy amidships, so the hull bends with its middle down (sagging)';
    const level = worst.pct >= 100 ? 'err' : worst.pct >= 90 ? 'warn' : 'ok';
    const wave = result.wave ? (result.wave.mode === 'hog' ? ' on a wave crest amidships' : ' in a wave trough amidships') : ' in still water';
    out.push({
      level,
      topic: 'strength',
      text: `Bending moment${wave} peaks ${where} at ${frameName(worst.p)}: ${f(worst.pct, 0)} % of the ${hog ? 'hogging' : 'sagging'} ${result.wave ? 'design envelope (permissible still-water + UR S11 wave moment)' : `limit ${limits === 'port' ? 'in port' : 'at sea'}`} — ${cause}.`,
    });
  }
  let worstSf = null;
  for (const p of src.points) {
    const pct = p[`sfPct${key}`];
    if (pct != null && (!worstSf || pct > worstSf.pct)) worstSf = { p, pct };
  }
  if (worstSf && worstSf.pct >= 80) {
    out.push({
      level: worstSf.pct >= 100 ? 'err' : 'warn',
      topic: 'strength',
      text: `Shear force at ${frameName(worstSf.p)} is ${f(worstSf.pct, 0)} % of the permissible value — a sharp change between neighbouring tanks loads the bulkhead in shear.`,
    });
  }

  // Trim and forward draft.
  const trim = fl.trim;
  const trimText = Math.abs(trim) < 0.05 ? 'on even keel' : `trimmed ${f(Math.abs(trim))} m by the ${trim < 0 ? 'stern' : 'head'}`;
  const hw = result.heavyWeather;
  out.push({
    level: hw.ok ? 'ok' : 'warn',
    topic: 'hydrostatics',
    text: `Ship is ${trimText}; forward draft ${f(fl.draftFwd)} m is ${hw.ok ? 'above' : 'below'} the ${f(hw.minForeDraft, 3)} m heavy-weather minimum${hw.ok ? '' : ' — risk of bottom slamming'}.`,
  });
  if (fl.trimOutsideTables) {
    out.push({ level: 'warn', topic: 'hydrostatics', text: 'Trim lies outside the booklet hydrostatic tables (−4 to +1 m); values are extrapolated.' });
  }

  // Stability.
  const failed = st.criteria.filter((c) => !c.pass);
  out.push({
    level: failed.length ? 'err' : 'ok',
    topic: 'stability',
    text: failed.length
      ? `GoM ${f(st.gom)} m — fails ${failed.map((c) => c.label).join(', ')}.`
      : `GoM ${f(st.gom)} m — all six IMO intact stability criteria are met.`,
  });
  if (st.gom < st.minGM) {
    out.push({ level: 'err', topic: 'stability', text: `GoM is below the booklet minimum of ${f(st.minGM)} m for this draft and trim.` });
  }
  if (st.ggo > 0.3) {
    out.push({
      level: 'warn',
      topic: 'free-surface',
      text: `Free surface in slack tanks raises the effective centre of gravity by ${f(st.ggo)} m (GGo), cutting GoM by the same amount.`,
    });
  }
  if (Math.abs(result.list) >= 0.5) {
    out.push({
      level: Math.abs(result.list) >= 5 ? 'err' : 'warn',
      topic: 'stability',
      text: `The ship lists ${f(Math.abs(result.list), 1)}° to ${result.list > 0 ? 'starboard' : 'port'} because the centre of gravity is off the centre line.`,
    });
  }
  if (result.propellerImmersion < 100) {
    out.push({
      level: 'warn',
      topic: 'hydrostatics',
      text: `Propeller immersion is only ${f(result.propellerImmersion, 0)} % — the propeller tip breaks the surface.`,
    });
  }
  return out;
}
