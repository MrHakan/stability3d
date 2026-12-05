// Application state: the editable loading condition plus view options. No DOM access.

import { presetFromBooklet } from '../engine/presets.js';

export const GROUP_LABELS = {
  cargo: 'Cargo oil',
  ballast: 'Water ballast',
  fuel: 'Heavy fuel oil',
  diesel: 'Diesel oil',
  lube: 'Lubricating oil',
  freshWater: 'Fresh water',
  misc: 'Other tanks',
};

export const GROUP_ORDER = ['cargo', 'ballast', 'fuel', 'diesel', 'lube', 'freshWater', 'misc'];

/** Default densities (t/m³) used when a tank is filled from empty. */
export const DEFAULT_SG = { cargo: 0.85, ballast: 1.025, fuel: 0.98, diesel: 0.85, lube: 0.9, freshWater: 1.0, misc: 0.9 };

/** Density used when an empty tank is filled: the tank table's own SG, except cargo (a typical crude). */
export function defaultSgFor(tank) {
  if (tank.group === 'cargo') return DEFAULT_SG.cargo;
  return tank.defaultSg ?? DEFAULT_SG[tank.group] ?? 1;
}

/** Cargo tanks keep 2 % ullage for thermal expansion of the oil; other tanks may be pressed full. */
export const CARGO_MAX_FILL = 98;

/** Highest filling (% of capacity) the user can set for a tank. Booklet conditions load as printed. */
export function maxFillFor(tank) {
  return tank.group === 'cargo' ? CARGO_MAX_FILL : 100;
}

const clampFill = (tank, pct) => Math.max(0, Math.min(maxFillFor(tank), Number(pct) || 0));

export function createStore(model, conditions) {
  const listeners = new Set();
  const state = {
    presetId: null,
    tanks: {}, // id → { volume, sg, fsm? }
    constants: [],
    fsmMode: 'actual',
    wave: 'still',
    waveLength: model.lbp,
    waveHeight: +(model.lbp / 20).toFixed(1),
    crestX: 0,
    exaggeration: 25,
    heat: 'bm',
    xray: true,
    limits: 'sea',
    chart: 'strength',
    selectedTank: null,
  };

  const emit = (what) => {
    for (const fn of listeners) fn(state, what);
  };

  function loadPreset(id) {
    const rec = conditions.find((c) => c.id === id);
    if (!rec) return;
    const cond = presetFromBooklet(model, rec);
    state.presetId = id;
    state.tanks = cond.tanks;
    state.constants = cond.constants;
    emit('condition');
  }

  function loadScenario(scn) {
    state.presetId = scn.id;
    state.tanks = scn.tanks;
    state.constants = scn.constants ?? state.constants;
    emit('condition');
  }

  function setTankFill(id, fillPct) {
    const tank = model.tankById.get(id);
    if (!tank) return;
    const prev = state.tanks[id];
    // An empty booklet tank carries the table SG; use a typical density unless the user chose one.
    const sg = prev && (prev.volume > 0 || prev.sgSet) ? prev.sg : defaultSgFor(tank);
    // Editing a tank drops the booklet's printed free-surface moment for it; a chosen density stays.
    state.tanks[id] = { volume: (clampFill(tank, fillPct) / 100) * tank.capacity, sg, sgSet: !!prev?.sgSet };
    emit('condition');
  }

  function setTankSg(id, sg) {
    const tank = model.tankById.get(id);
    if (!tank || !(sg > 0)) return;
    const prev = state.tanks[id] ?? { volume: 0 };
    state.tanks[id] = { volume: prev.volume, sg, sgSet: true };
    emit('condition');
  }

  function setGroupFill(group, fillPct) {
    for (const t of model.tanks) {
      if (t.group !== group) continue;
      const prev = state.tanks[t.id];
      const sg = prev && (prev.volume > 0 || prev.sgSet) ? prev.sg : defaultSgFor(t);
      state.tanks[t.id] = { volume: (clampFill(t, fillPct) / 100) * t.capacity, sg, sgSet: !!prev?.sgSet };
    }
    emit('condition');
  }

  function emptyAll() {
    state.tanks = {};
    emit('condition');
  }

  function set(key, value) {
    if (state[key] === value) return;
    state[key] = value;
    emit(key);
  }

  /** Engine input for the current state. */
  function condition() {
    return { tanks: state.tanks, constants: state.constants, fsmMode: state.fsmMode };
  }

  function options() {
    return {
      wave: state.wave,
      waveLength: state.waveLength,
      waveHeight: state.waveHeight,
      crestX: state.crestX,
    };
  }

  function fillOf(id) {
    const t = model.tankById.get(id);
    const e = state.tanks[id];
    return e && t ? (e.volume / t.capacity) * 100 : 0;
  }

  return {
    state,
    on: (fn) => listeners.add(fn),
    loadPreset,
    loadScenario,
    setTankFill,
    setTankSg,
    setGroupFill,
    emptyAll,
    set,
    condition,
    options,
    fillOf,
  };
}
