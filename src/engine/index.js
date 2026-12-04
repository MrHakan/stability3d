// Engine entry point: one condition in, one result object out.

import { loadCondition } from './condition.js';
import { equilibrium, propellerImmersion } from './hydrostatics.js';
import { listAngle, stability } from './stability.js';
import { grid, strength } from './strength.js';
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
  const stab = stability(model, float, loaded.vcg, ggo);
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
  return {
    loaded,
    float: { ...float, displacement: W, deadweight: loaded.deadweight, lcg: loaded.lcg },
    list: listAngle(loaded.tcg, stab.gom),
    stability: stab,
    propellerImmersion: propellerImmersion(model, float),
    heavyWeather: { minForeDraft: fwdLimit, ok: float.draftFwd >= fwdLimit },
    strength: still,
    rule,
    wave,
  };
}
