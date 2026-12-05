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

/**
 * A tank state still equal to the booklet condition it came from: volume within FILL_TOLERANCE %
 * of capacity and density within SG_TOLERANCE (the rounding of a share link).
 */
export const FILL_TOLERANCE = 0.01;
export const SG_TOLERANCE = 5e-5 + 1e-9;
export function matchesPrinted(tank, volume, sg, printed) {
  return (
    !!printed &&
    Number.isFinite(printed.volume) &&
    Number.isFinite(sg) &&
    Math.abs(volume - printed.volume) <= (FILL_TOLERANCE / 100) * tank.capacity &&
    Math.abs(sg - printed.sg) <= SG_TOLERANCE
  );
}

/**
 * Volume capped at the tank's fill limit. An unchanged booklet tank (see matchesPrinted) snaps to
 * its exact printed volume, like the presets — some printed tanks read 98.003 % from rounded weights.
 */
export function capVolume(tank, volume, sg = null, printed = null) {
  const v = Math.max(0, volume);
  if (matchesPrinted(tank, v, sg, printed)) return printed.volume;
  return Math.min(v, (maxFillFor(tank) / 100) * tank.capacity);
}

/** Tank states of the booklet condition a record was built from ({} for scenarios and blank loadings). */
export function printedTanks(model, conditions, presetId) {
  const rec = presetId ? conditions?.find((c) => c.id === presetId) : null;
  return rec ? presetFromBooklet(model, rec).tanks : {};
}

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
    recordName: null, // name of an opened or saved condition
    recordClean: false, // …and the loading not changed since
  };

  const emit = (what) => {
    for (const fn of listeners) fn(state, what);
  };

  function loadPreset(id) {
    const rec = conditions.find((c) => c.id === id);
    if (!rec) return;
    const cond = presetFromBooklet(model, rec);
    state.presetId = id;
    state.recordName = null;
    state.tanks = cond.tanks;
    state.constants = cond.constants;
    emit('condition');
  }

  function loadScenario(scn) {
    state.presetId = scn.id;
    state.recordName = null;
    state.tanks = scn.tanks;
    state.constants = scn.constants ?? state.constants;
    emit('condition');
  }

  /**
   * Load a restored record (persist.restore) or another prepared condition. Fills are capped here
   * too, so no input path can put more than 98 % into a cargo tank.
   */
  function loadRecord(rec) {
    const tanks = {};
    const printed = printedTanks(model, conditions, rec.presetId);
    for (const [id, t] of Object.entries(rec.tanks ?? {})) {
      const tank = model.tankById.get(id);
      if (!tank) continue;
      const entry = { ...t, volume: capVolume(tank, t.volume, t.sg, printed[id]) };
      if (entry.volume < t.volume - 1e-9 || !matchesPrinted(tank, entry.volume, t.sg, printed[id])) delete entry.fsm;
      tanks[id] = entry;
    }
    state.presetId = rec.presetId ?? null;
    // An opened record keeps its name (print, share) until the loading changes.
    state.recordName = typeof rec.name === 'string' ? rec.name : null;
    state.tanks = tanks;
    state.constants = rec.constants ?? [];
    state.fsmMode = rec.fsmMode === 'max' ? 'max' : 'actual';
    emit('condition');
    state.recordClean = true; // after emit: loading it is not an edit
  }

  /** Set a tank from a volume and density (ullage tool); the 98 % cargo cap applies. */
  function setTankVolume(id, volume, sg) {
    const tank = model.tankById.get(id);
    if (!tank || !(volume >= 0)) return;
    const prev = state.tanks[id];
    const density = sg > 0 ? sg : prev?.sg ?? defaultSgFor(tank);
    const max = (maxFillFor(tank) / 100) * tank.capacity;
    state.tanks[id] = { volume: Math.min(volume, max), sg: density, sgSet: sg > 0 || !!prev?.sgSet };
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
    // A printed fill above 98 % stays only while the tank is still the booklet's; a new density caps it.
    const printed = printedTanks(model, conditions, state.presetId)[id];
    state.tanks[id] = { volume: capVolume(tank, prev.volume, sg, printed), sg, sgSet: true };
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

  /** Name the current loading (after saving it). */
  function nameRecord(name) {
    state.recordName = name;
    state.recordClean = true;
  }

  // Any change to the loading marks an opened record as edited.
  listeners.add((_s, what) => {
    if (what === 'condition' || what === 'fsmMode') state.recordClean = false;
  });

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

  /** Booklet condition as store state, without loading it. */
  function presetCondition(id) {
    const rec = conditions.find((c) => c.id === id);
    if (!rec) return null;
    const cond = presetFromBooklet(model, rec);
    return { tanks: cond.tanks, constants: cond.constants };
  }

  return {
    state,
    conditions,
    on: (fn) => listeners.add(fn),
    presetCondition,
    loadPreset,
    loadScenario,
    loadRecord,
    nameRecord,
    setTankVolume,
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
