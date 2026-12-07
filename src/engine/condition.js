// Condition totals: lightship + tank contents + constants.
// Sign convention (booklet): x from midship, aft negative; y from centre line, port negative.

import { lerpClamped } from './interp.js';

/** Volume, centroid and free-surface moment of one tank at a given volume. */
export function tankState(tank, volume, sg, fsmMode = 'actual') {
  const v = Math.max(0, Math.min(volume, tank.capacity));
  const fill = tank.capacity > 0 ? (v / tank.capacity) * 100 : 0;
  let lcg = tank.lcg;
  let vcg = tank.vcg;
  let tcg = tank.tcg;
  let level = null;
  let inertia = tank.maxInertia;
  const t = tank.table;
  if (t) {
    lcg = lerpClamped(t.volume, t.lcg, v);
    vcg = lerpClamped(t.volume, t.vcg, v);
    tcg = lerpClamped(t.volume, t.tcg, v);
    level = lerpClamped(t.volume, t.level, v);
    inertia = lerpClamped(t.volume, t.inertia, v);
  }
  let fsm = 0;
  if (v > 0) {
    const pressedFull = v >= tank.capacity;
    if (tank.fsmMode === 'actual') {
      // Cargo and ballast: no free surface when pressed full; otherwise the actual moment, or the
      // tank's maximum with the 'max' option.
      if (!pressedFull) fsm = (fsmMode === 'max' ? tank.maxInertia : inertia) * sg;
    } else {
      fsm = tank.maxInertia * sg; // consumables: maximum free-surface moment, as in the booklet
    }
  }
  return { volume: v, fill, weight: v * sg, sg, lcg, vcg, tcg, level, fsm };
}

/**
 * condition = {
 *   tanks: { [tankId]: { volume?: m³, fill?: % of 100 % capacity, sg?: t/m³, fsm?: t·m override } },
 *   fsmMode?: 'actual' | 'max',
 *   constants: [{ name, weight, lcg, vcg, tcg?, fromFrame, toFrame }],
 * }
 */
export function loadCondition(model, condition) {
  const items = [];
  for (const [id, entry] of Object.entries(condition.tanks ?? {})) {
    const tank = model.tankById.get(id);
    if (!tank) throw new Error(`Unknown tank: ${id}`);
    const sg = entry.sg ?? tank.defaultSg;
    const volume = entry.volume ?? ((entry.fill ?? 0) / 100) * tank.capacity;
    const s = tankState(tank, volume, sg, condition.fsmMode);
    // A booklet preset carries the printed free-surface moment for the tank, including empty trim/
    // ballast tanks (e.g. No. 6 WBT P/S and APT, ~67,924 t·m / ~0.4 m GGo in full-load conditions).
    // Keeping printed entry.fsm on unmodified booklet tanks is required to hold docs/VALIDATION.md
    // within ±2 %; the UI flags carried booklet FSM in the tank row. Edited tanks drop entry.fsm
    // and compute 0 FSM when empty or pressed full; 'max' mode always recomputes from tank tables.
    if (Number.isFinite(entry.fsm) && condition.fsmMode !== 'max') s.fsm = entry.fsm;
    if (s.weight <= 0 && !(s.fsm > 0)) continue;
    items.push({ id, name: tank.name, group: tank.group, kind: 'tank', xAft: tank.xAft, xFwd: tank.xFwd, ...s });
  }
  for (const c of condition.constants ?? []) {
    if (!(c.weight > 0)) continue;
    const xa = model.xOf(c.fromFrame);
    const xf = model.xOf(c.toFrame);
    items.push({
      id: c.id ?? c.name,
      name: c.name,
      group: 'constant',
      kind: 'constant',
      xAft: Math.min(xa, xf),
      xFwd: Math.max(xa, xf),
      weight: c.weight,
      lcg: c.lcg,
      vcg: c.vcg,
      tcg: c.tcg ?? 0,
      fsm: 0,
    });
  }
  const ls = model.lightship;
  let W = ls.weight;
  let mx = ls.weight * ls.lcg;
  let mz = ls.weight * ls.vcg;
  let my = ls.weight * ls.tcg;
  let fsm = 0;
  let deadweight = 0;
  for (const it of items) {
    W += it.weight;
    deadweight += it.weight;
    mx += it.weight * it.lcg;
    mz += it.weight * it.vcg;
    my += it.weight * it.tcg;
    fsm += it.fsm;
  }
  return { items, displacement: W, deadweight, lcg: mx / W, vcg: mz / W, tcg: my / W, fsm };
}
