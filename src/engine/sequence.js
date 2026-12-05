// Loading / discharge sequence: a list of loading conditions checked step by step and at
// intermediate stages in between (MARPOL Annex I Reg. 27, IS Code, longitudinal strength).

import { compute } from './index.js';

/** Minimum GoM at every stage of liquid transfer (MARPOL Annex I Reg. 27.1.1, in port). */
export const MARPOL_MIN_GM = 0.15;

/**
 * Tank state between two conditions at fraction f (0…1): volumes change linearly, so every tank
 * that differs is filled or emptied at the same time. Printed booklet free-surface moments are
 * kept only where a tank does not change.
 */
export function interpolateCondition(from, to, f) {
  if (f <= 0) return from;
  if (f >= 1) return to;
  const ids = new Set([...Object.keys(from.tanks), ...Object.keys(to.tanks)]);
  const tanks = {};
  for (const id of ids) {
    const a = from.tanks[id] ?? { volume: 0, sg: to.tanks[id]?.sg ?? 1 };
    const b = to.tanks[id] ?? { volume: 0, sg: a.sg };
    if (a.volume === b.volume && a.sg === b.sg) {
      tanks[id] = a;
      continue;
    }
    const sg = b.volume > 0 ? b.sg : a.sg;
    tanks[id] = { volume: a.volume + (b.volume - a.volume) * f, sg };
  }
  return { tanks, constants: from.constants, fsmMode: to.fsmMode ?? from.fsmMode };
}

/** Compact per-stage summary of an engine result. */
export function stageSummary(result) {
  const fl = result.float;
  const st = result.stability;
  const w = result.strength.worst;
  return {
    displacement: fl.displacement,
    deadweight: fl.deadweight,
    draftFwd: fl.draftFwd,
    draftMid: fl.draftMid,
    draftAft: fl.draftAft,
    trim: fl.trim,
    gom: st.gom,
    minGM: st.minGM,
    list: result.list,
    imoPass: st.allPass,
    marpolGm: st.gom >= MARPOL_MIN_GM,
    bmPctSea: w.bmSea,
    sfPctSea: w.sfSea,
    bmPctPort: w.bmPort,
    sfPctPort: w.sfPort,
    propellerImmersion: result.propellerImmersion,
    warnings: result.warnings,
  };
}

/**
 * Check a sequence. steps: [{ name, condition }]; substeps intermediate stages between steps.
 * limits: 'port' (harbour permissible values, the usual case for cargo work) or 'sea'.
 * Returns every stage plus the worst values and the stage where each occurs.
 */
export function runSequence(model, steps, { substeps = 3, limits = 'port' } = {}) {
  const stages = [];
  const key = limits === 'sea' ? 'Sea' : 'Port';
  steps.forEach((step, i) => {
    const from = i === 0 ? null : steps[i - 1].condition;
    const n = from ? substeps + 1 : 1;
    for (let j = from ? 1 : 0; j <= (from ? n : 0); j += 1) {
      const f = from ? j / n : 1;
      const cond = from ? interpolateCondition(from, step.condition, f) : step.condition;
      const s = stageSummary(compute(model, cond));
      stages.push({
        step: i,
        name: step.name,
        fraction: f,
        intermediate: f < 1,
        ...s,
        bmPct: s[`bmPct${key}`],
        sfPct: s[`sfPct${key}`],
      });
    }
  });
  const worstBy = (k, pick = Math.max) => {
    let best = null;
    for (const s of stages) if (Number.isFinite(s[k]) && (best === null || pick(s[k], best[k]) === s[k])) best = s;
    return best;
  };
  const worst = {
    bm: worstBy('bmPct'),
    sf: worstBy('sfPct'),
    gom: worstBy('gom', Math.min),
    trim: stages.reduce((m, s) => (Math.abs(s.trim) > Math.abs(m?.trim ?? 0) ? s : m), stages[0] ?? null),
  };
  const pass =
    stages.length > 0 &&
    stages.every((s) => s.marpolGm && s.bmPct < 100 && (s.sfPct ?? 0) < 100 && s.list !== null);
  return { limits, stages, worst, pass };
}
