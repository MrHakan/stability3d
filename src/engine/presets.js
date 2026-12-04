// Converts the booklet's printed loading conditions into engine input.

import { nameKey } from './model.js';

/** Engine condition from a booklet condition record (data/conditions.json). */
export function presetFromBooklet(model, record) {
  const tanks = {};
  const constants = [];
  for (const item of record.items) {
    if (item.kind === 'constant') {
      if (item.weight > 0) {
        constants.push({
          name: item.name,
          weight: item.weight,
          lcg: item.lcg,
          vcg: item.vcg,
          tcg: 0,
          fromFrame: item.fromFrame,
          toFrame: item.toFrame,
        });
      }
      continue;
    }
    const tank = model.tankByKey.get(nameKey(item.name));
    if (!tank) throw new Error(`Booklet item without tank data: ${item.name}`);
    tanks[tank.id] = { volume: item.weight > 0 ? item.weight / item.sg : 0, sg: item.sg, fsm: item.fsm };
  }
  return { tanks, constants };
}

/** Booklet reference values for validation and comparison panels. */
export function bookletResult(record) {
  const r = record.result;
  const s = record.strength;
  return {
    displacement: r.disp,
    draftFwd: r.draftF,
    draftAft: r.draftA,
    draftMid: r.draftM,
    trim: r.trim,
    lcg: r.lcg,
    kmt: r.kmt,
    kg: r.kg,
    ggo: r.ggo,
    gom: r.gom,
    propellerImmersion: r.propImmersion,
    criteria: r.criteria,
    sfMax: s.max.sfPos,
    sfMin: s.max.sfNeg,
    bmMax: s.max.bmHog,
    bmMin: s.max.bmSag,
    points: s.points,
  };
}
