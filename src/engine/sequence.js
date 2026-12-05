// Loading / discharge sequence: a list of loading conditions checked step by step and at sampled
// intermediate stages in between (GoM, IMO intact criteria at sea, longitudinal strength).
// This is an operational check of the sampled stages, not the MARPOL Reg. 27 design assessment
// (booklet 3.2: all cargo tanks at their worst level and maximum free surface in every ballast tank).

import { compute } from './index.js';

/** Minimum GoM in port during liquid transfer (MARPOL Annex I Reg. 27, booklet 3.2). */
export const MARPOL_MIN_GM = 0.15;

/**
 * Loading state between two conditions at fraction f (0…1). Every tank that differs is filled or
 * emptied at the same time: its volume and its mass change linearly and the density follows from
 * them. Printed booklet free-surface moments are kept only for tanks that do not change.
 * Constants (matched by name) change the same way: weight and moments linearly.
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
      // Unchanged tank; a printed FSM stays only when both ends agree on it (same in either direction).
      tanks[id] = a.fsm === b.fsm ? a : { volume: a.volume, sg: a.sg };
      continue;
    }
    const volume = a.volume + (b.volume - a.volume) * f;
    const mass = a.volume * a.sg + (b.volume * b.sg - a.volume * a.sg) * f;
    const sg = volume > 1e-9 ? mass / volume : b.volume > 0 ? b.sg : a.sg;
    tanks[id] = { volume, sg };
  }
  return { tanks, constants: interpolateConstants(from.constants ?? [], to.constants ?? [], f), fsmMode: to.fsmMode ?? from.fsmMode };
}

function interpolateConstants(from, to, f) {
  const same = from.length === to.length && from.every((c, i) => JSON.stringify(c) === JSON.stringify(to[i]));
  if (same) return from;
  const key = (list) => {
    const seen = new Map();
    return list.map((c) => {
      const n = seen.get(c.name) ?? 0;
      seen.set(c.name, n + 1);
      return [`${c.name}#${n}`, c];
    });
  };
  const A = new Map(key(from));
  const B = new Map(key(to));
  const out = [];
  for (const k of new Set([...A.keys(), ...B.keys()])) {
    const a = A.get(k);
    const b = B.get(k);
    const wa = a?.weight ?? 0;
    const wb = b?.weight ?? 0;
    const w = wa + (wb - wa) * f;
    if (!(Math.abs(w) > 1e-9)) continue;
    const arm = (p) => ((a ? wa * (a[p] ?? 0) : 0) * (1 - f) + (b ? wb * (b[p] ?? 0) : 0) * f) / (wa * (1 - f) + wb * f);
    out.push({ ...(b ?? a), weight: w, lcg: arm('lcg'), vcg: arm('vcg'), tcg: arm('tcg') });
  }
  return out;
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
 * limits: 'port' (harbour strength limits and GoM ≥ 0.15 m, the usual case for cargo work) or
 * 'sea' (seagoing strength limits and the IMO intact criteria). Returns every stage, the worst
 * values and where each occurs. A pass covers the sampled stages only.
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
  const stagePass = (s) =>
    s.marpolGm && s.bmPct < 100 && (s.sfPct ?? 0) < 100 && s.list !== null && (limits !== 'sea' || s.imoPass);
  for (const s of stages) s.pass = stagePass(s);
  const pass = stages.length > 0 && stages.every((s) => s.pass);
  const warnings = [...new Set(stages.flatMap((s) => s.warnings ?? []))];
  return { limits, stages, worst, pass, sampled: stages.length, warnings };
}
