// Teaching scenarios built from a booklet departure condition: classic loading mistakes.
// Pure functions of the model and the booklet conditions — no DOM.

import { presetFromBooklet } from '../engine/presets.js';

const CARGO_SG = 0.85;
const BALLAST_SG = 1.025;

function base(model, conditions) {
  // Consumables and constants of the normal ballast departure condition; cargo and ballast emptied.
  const rec = conditions.find((c) => c.id === 'typical-04') ?? conditions[0];
  const cond = presetFromBooklet(model, rec);
  const tanks = {};
  for (const [id, e] of Object.entries(cond.tanks)) {
    const t = model.tankById.get(id);
    // Cap at tank capacity: some printed consumable weights round slightly above 100 % (e.g. CYL.O.MEASUR.T).
    if (t && t.group !== 'cargo' && t.group !== 'ballast') tanks[id] = { volume: Math.min(e.volume, t.capacity), sg: e.sg };
  }
  return { tanks, constants: cond.constants };
}

const fill = (model, tanks, id, pct, sg) => {
  const t = model.tankById.get(id);
  if (t) tanks[id] = { volume: (pct / 100) * t.capacity, sg };
};
const cot = (n, side) => `no-${n}-c-o-t-${side}`;
const wbt = (n, side) => `no-${n}-w-b-t-${side}`;

export const SCENARIOS = [
  {
    id: 'scn-sag',
    label: 'Cargo amidships only',
    lesson: 'sagging',
    explain: 'Cargo in the four middle tank pairs (No.2–5) and the end tanks empty: weight is concentrated amidships and the hull sags.',
    build(model, b) {
      for (const n of [2, 3, 4, 5]) for (const s of ['p', 's']) fill(model, b.tanks, cot(n, s), 98, CARGO_SG);
      return b;
    },
  },
  {
    id: 'scn-hog',
    label: 'Ends only',
    lesson: 'hogging',
    explain: 'Cargo in No.1 and No.6 tanks with the fore peak and No.1 ballast tanks full while the middle is empty: weight is concentrated at the ends and the hull hogs.',
    build(model, b) {
      for (const n of [1, 6]) for (const s of ['p', 's']) fill(model, b.tanks, cot(n, s), 98, CARGO_SG);
      for (const s of ['p', 's']) fill(model, b.tanks, wbt(1, s), 100, BALLAST_SG);
      fill(model, b.tanks, 'f-p-t-c', 100, BALLAST_SG);
      return b;
    },
  },
  {
    id: 'scn-list',
    label: 'One side only',
    lesson: 'list',
    explain: 'Port cargo tanks loaded and starboard tanks empty: the centre of gravity moves off the centre line and the ship lists.',
    build(model, b) {
      for (const n of [2, 3, 4, 5]) fill(model, b.tanks, cot(n, 'p'), 98, CARGO_SG);
      for (const n of [2, 3, 4, 5]) fill(model, b.tanks, wbt(n, 's'), 100, BALLAST_SG);
      return b;
    },
  },
  {
    id: 'scn-slack',
    label: 'All tanks half full',
    lesson: 'free surface',
    explain: 'Every cargo and ballast tank slack: the free-surface moments add up and the effective GoM drops.',
    build(model, b) {
      for (let n = 1; n <= 6; n += 1) for (const s of ['p', 's']) {
        fill(model, b.tanks, cot(n, s), 50, CARGO_SG);
        fill(model, b.tanks, wbt(n, s), 50, BALLAST_SG);
      }
      return b;
    },
  },
  {
    id: 'scn-light-fwd',
    label: 'Light forward draft',
    lesson: 'slamming',
    explain: 'Ballast in No.2–5 tanks, No.1 tanks only 40 % and the fore peak empty: she trims by the stern and the forward draft stays below the heavy-weather minimum (slamming risk).',
    build(model, b) {
      for (const n of [2, 3, 4, 5]) for (const s of ['p', 's']) fill(model, b.tanks, wbt(n, s), 100, BALLAST_SG);
      for (const s of ['p', 's']) fill(model, b.tanks, wbt(1, s), 40, BALLAST_SG);
      return b;
    },
  },
];

/** Engine condition for a scenario id. */
export function buildScenario(model, conditions, id) {
  const s = SCENARIOS.find((x) => x.id === id);
  if (!s) return null;
  const b = s.build(model, base(model, conditions));
  return { id: s.id, tanks: b.tanks, constants: b.constants };
}

export { base as scenarioBase };
