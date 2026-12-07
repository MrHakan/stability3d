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
    const cause = hog ? 'the hull bends with its ends down (hogging)' : 'the hull bends with its middle down (sagging)';
    const level = worst.pct >= 100 ? 'err' : worst.pct >= 90 ? 'warn' : 'ok';
    const wave = result.wave ? (result.wave.mode === 'hog' ? ' on a wave crest amidships' : ' in a wave trough amidships') : ' in still water';
    out.push({
      level,
      topic: 'strength',
      text: `Highest bending-moment utilisation${wave} is ${where} at ${frameName(worst.p)}: ${f(worst.pct, 0)} % of the ${hog ? 'hogging' : 'sagging'} ${result.wave ? 'design envelope (permissible still-water + UR S11 wave moment)' : `limit ${limits === 'port' ? 'in port' : 'at sea'}`} — ${cause}.`,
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

  // Summer load line check (ship data / booklet hydrostatic table).
  const ll = result.loadLine;
  const overloaded = ll && !ll.ok;
  if (overloaded) {
    const parts = [];
    if (ll.overDraft) {
      parts.push(`mean draft ${f(ll.draftMid)} m exceeds the ${f(ll.summerDraft, 3)} m summer draft by ${f(ll.draftMid - ll.summerDraft)} m`);
    }
    if (ll.overDisp) {
      const overW = Math.round(ll.displacement - ll.summerDisplacement).toLocaleString('en-GB');
      parts.push(
        `displacement ${Math.round(ll.displacement).toLocaleString('en-GB')} t exceeds the ${Math.round(ll.summerDisplacement).toLocaleString('en-GB')} t summer limit by ${overW} t`,
      );
    }
    out.push({
      level: 'err',
      topic: 'hydrostatics',
      text: `Overloaded beyond the summer load line (booklet ship data): ${parts.join(' and ')}.`,
    });
  }

  // Trim and forward draft (still water).
  const trim = fl.trim;
  const trimText = Math.abs(trim) < 0.05 ? 'on even keel' : `trimmed ${f(Math.abs(trim))} m by the ${trim < 0 ? 'stern' : 'head'}`;
  const hw = result.heavyWeather;
  const prefix = result.wave ? 'In still water, ship is ' : 'Ship is ';
  const fwdLabel = result.wave ? 'still-water forward draft' : 'forward draft';
  out.push({
    level: hw.ok ? 'ok' : 'warn',
    topic: 'hydrostatics',
    text: `${prefix}${trimText}; ${fwdLabel} ${f(fl.draftFwd)} m is ${hw.ok ? 'above' : 'below'} the ${f(hw.minForeDraft, 3)} m heavy-weather minimum${hw.ok ? '' : ' — risk of bottom slamming'}.`,
  });
  if (fl.trimOutsideTables || fl.draftOutsideTables) {
    out.push({ level: 'warn', topic: 'hydrostatics', text: 'Draft or trim lies outside the booklet hydrostatic tables (trim −4 to +1 m); results are extrapolated and indicative only.' });
  }

  // Stability.
  const failed = st.criteria.filter((c) => !c.pass);
  const hedge = st.qualified ? '' : ' (extrapolated tables — indicative only)';
  out.push({
    level: failed.length ? 'err' : st.qualified && !overloaded ? 'ok' : 'warn',
    topic: 'stability',
    text: st.capsize
      ? `GoM ${f(st.gom)} m — there is no positive righting lever: the ship would capsize.`
      : failed.length
        ? `GoM ${f(st.gom)} m — fails ${failed.map((c) => c.label).join(', ')}${hedge}.`
        : overloaded
          ? `GoM ${f(st.gom)} m — IMO intact stability criteria are met${hedge}, but the ship is overloaded past the summer load line.`
          : `GoM ${f(st.gom)} m — all six IMO intact stability criteria are met${hedge}.`,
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
  if (result.list != null && st.gom <= 0) {
    out.push({
      level: 'err',
      topic: 'stability',
      text: `Negative GoM: the ship lolls ${f(Math.abs(result.list), 1)}° to ${result.list >= 0 ? 'starboard' : 'port'} until the righting lever builds up. Lower G before correcting the heel.`,
    });
  } else if (result.list != null && Math.abs(result.list) >= 0.5) {
    out.push({
      level: Math.abs(result.list) >= 5 ? 'err' : 'warn',
      topic: 'stability',
      text: `The ship lists ${f(Math.abs(result.list), 1)}° to ${result.list > 0 ? 'starboard' : 'port'} because the centre of gravity is off the centre line; the criteria are measured from that angle.`,
    });
  }
  if ((result.warnings ?? []).includes('strength-balance')) {
    out.push({ level: 'warn', topic: 'strength', text: 'The buoyancy curve could not be balanced to within 0.1 m of LCG; shear force and bending moment are indicative only.' });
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
