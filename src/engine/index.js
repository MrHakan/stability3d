// Engine entry point: one condition in, one result object out.

import { loadCondition } from './condition.js';
import { equilibrium, propellerImmersion } from './hydrostatics.js';
import { lerp } from './interp.js';
import { stability } from './stability.js';
import { BALANCE_TOLERANCE, grid, strength } from './strength.js';
import { ruleWave, waveBalance } from './wave.js';

/**
 * Simulator rounding allowances for the summer load line check (not rule figures): the
 * equilibrium solver's draft and the table read at the summer draft agree to about this, so a
 * booklet condition loaded exactly to its marks is not shown as overloaded.
 */
export const LOAD_LINE_DRAFT_ALLOWANCE = 0.005; // m
export const LOAD_LINE_DISP_ALLOWANCE = 1; // t

export { buildModel } from './model.js';

/**
 * options.wave: 'still' | 'hog' | 'sag'  (trochoidal wave, crest or trough amidships)
 * options.waveHeight, options.waveLength, options.crestX
 */
export function compute(model, condition, options = {}) {
  const loaded = loadCondition(model, condition);
  const W = loaded.displacement;
  const float = equilibrium(model, W, loaded.lcg);
  const ggo = loaded.fsm / W;
  const stab = stability(model, float, loaded.vcg, ggo, loaded.tcg);
  const xs = grid(model);
  const still = strength(model, loaded, float, xs);
  const rule = ruleWave(model, xs);
  let wave = null;
  if (options.wave === 'hog' || options.wave === 'sag') {
    wave = waveBalance(model, loaded, float, still, {
      mode: options.wave,
      height: options.waveHeight,
      length: options.waveLength,
      crestX: options.crestX ?? 0,
      rule,
    });
  }
  const fwdLimit = model.ship.heavyWeatherMinForeDraft;
  // Summer load line check from ship data (summerDraftExt) and the booklet hydrostatic table at that draft.
  const summerDraft = model.ship.summerDraftExt;
  const summerDisplacement = lerp(model.hydro.draft, model.hydro.disp, summerDraft - model.hydro.keel);
  const overDraft = float.draftMid > summerDraft + LOAD_LINE_DRAFT_ALLOWANCE;
  const overDisp = W > summerDisplacement + LOAD_LINE_DISP_ALLOWANCE;
  const loadLine = {
    summerDraft,
    summerDisplacement,
    draftAllowance: LOAD_LINE_DRAFT_ALLOWANCE,
    dispAllowance: LOAD_LINE_DISP_ALLOWANCE,
    draftMid: float.draftMid,
    displacement: W,
    overDraft,
    overDisp,
    ok: !overDraft && !overDisp,
  };
  // Results that rest on extrapolated tables or an unbalanced strength curve are indicative only.
  const warnings = [...stab.warnings];
  const unbalanced = (r) => r && Math.abs(r.balance.lcbError) > BALANCE_TOLERANCE;
  if (unbalanced(still) || unbalanced(wave)) warnings.push('strength-balance');
  return {
    warnings,
    loaded,
    float: { ...float, displacement: W, deadweight: loaded.deadweight, lcg: loaded.lcg },
    // Heel at equilibrium (deg, starboard positive); null when no positive righting lever exists.
    list: stab.list,
    stability: stab,
    propellerImmersion: propellerImmersion(model, float),
    heavyWeather: { minForeDraft: fwdLimit, ok: float.draftFwd >= fwdLimit },
    loadLine,
    strength: still,
    rule,
    wave,
  };
}
