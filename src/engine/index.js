// Engine entry point: one condition in, one result object out.

import { loadCondition } from './condition.js';
import { equilibrium, propellerImmersion } from './hydrostatics.js';
import { stability } from './stability.js';
import { BALANCE_TOLERANCE, grid, strength } from './strength.js';
import { ruleWave, waveBalance } from './wave.js';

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
    strength: still,
    rule,
    wave,
  };
}
