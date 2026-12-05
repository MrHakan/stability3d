// Saving, sharing and restoring loading conditions: localStorage records, JSON files and share links.
// Pure functions; the caller passes the storage object (window.localStorage in the app).

import { capVolume, printedTanks } from './store.js';

export const STORAGE_KEY = 'stability3d.saved.v1';
export const FORMAT = 'stability3d-condition';
export const SHARE_PARAM = 'c';
export const SEQUENCE_KEY = 'stability3d.sequence.v1';

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

/** Plain, versioned record of the current loading. */
export function snapshot(state, name, savedAt = new Date().toISOString()) {
  const tanks = {};
  for (const [id, t] of Object.entries(state.tanks)) {
    if (!(t.volume > 0) && !t.sgSet) continue;
    tanks[id] = { volume: t.volume, sg: t.sg };
    if (t.sgSet) tanks[id].sgSet = true;
    if (Number.isFinite(t.fsm)) tanks[id].fsm = t.fsm;
  }
  return {
    format: FORMAT,
    version: 1,
    name: String(name || 'Untitled condition').slice(0, 80),
    savedAt,
    presetId: state.presetId ?? null,
    fsmMode: state.fsmMode ?? 'actual',
    tanks,
    constants: (state.constants ?? []).map((c) => ({ ...c })),
  };
}

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Validate a record and turn it into store state. Unknown tanks are dropped and every fill goes
 * through the same cap as the sliders (cargo 98 %, others 100 %); volumes still equal to the booklet
 * condition named by presetId load as printed (see capVolume). A capped tank loses its printed
 * free-surface moment. Throws on records that are not conditions.
 */
export function restore(model, record, conditions = []) {
  if (!record || record.format !== FORMAT || record.version !== 1 || typeof record.tanks !== 'object') {
    throw new Error('Not a Stability 3D loading condition');
  }
  const tanks = {};
  const dropped = [];
  let capped = 0;
  const presetId = typeof record.presetId === 'string' ? record.presetId : null;
  const printed = printedTanks(model, conditions, presetId);
  for (const [id, t] of Object.entries(record.tanks)) {
    const tank = model.tankById.get(id);
    if (!tank || !t || !num(t.volume) || !num(t.sg) || t.sg <= 0 || t.sg > 3) {
      dropped.push(id);
      continue;
    }
    const volume = capVolume(tank, t.volume, printed[id]?.volume);
    const entry = { volume, sg: t.sg };
    if (t.sgSet) entry.sgSet = true;
    if (volume < t.volume - 1e-9) capped += 1;
    else if (num(t.fsm)) entry.fsm = t.fsm;
    tanks[id] = entry;
  }
  const constants = Array.isArray(record.constants)
    ? record.constants
        .filter((c) => c && num(c.weight) && num(c.lcg) && num(c.vcg))
        .map((c) => ({
          name: String(c.name ?? 'Constant').slice(0, 60),
          weight: c.weight,
          lcg: c.lcg,
          vcg: c.vcg,
          tcg: num(c.tcg) ? c.tcg : 0,
          fromFrame: num(c.fromFrame) ? c.fromFrame : null,
          toFrame: num(c.toFrame) ? c.toFrame : null,
        }))
    : [];
  return {
    name: String(record.name ?? 'Untitled condition'),
    presetId,
    fsmMode: record.fsmMode === 'max' ? 'max' : 'actual',
    tanks,
    constants,
    dropped,
    capped,
  };
}

/** All saved records, newest first. A damaged store reads as empty. */
export function listSaved(storage) {
  try {
    const list = JSON.parse(storage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((r) => r && r.format === FORMAT).sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt))) : [];
  } catch {
    return [];
  }
}

/** Save a record; one with the same name is replaced. */
export function saveRecord(storage, record) {
  const list = listSaved(storage).filter((r) => r.name !== record.name);
  list.unshift(record);
  storage.setItem(STORAGE_KEY, JSON.stringify(list));
  return list;
}

export function deleteRecord(storage, name) {
  const list = listSaved(storage).filter((r) => r.name !== name);
  storage.setItem(STORAGE_KEY, JSON.stringify(list));
  return list;
}

/** Steps of the loading sequence tool, in order. A damaged store reads as empty. */
export function listSequence(storage) {
  try {
    const list = JSON.parse(storage?.getItem(SEQUENCE_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((r) => r && r.format === FORMAT && r.tanks) : [];
  } catch {
    return [];
  }
}

export function saveSequence(storage, steps) {
  try {
    storage?.setItem(SEQUENCE_KEY, JSON.stringify(steps));
  } catch {
    // Storage full or blocked: the sequence still works for this session.
  }
}

const toBase64Url = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64Url = (code) => {
  const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

/**
 * Compact share code: tank fills in % (2 decimals) and densities, constants and the preset id.
 * Printed free-surface moments are not carried; the receiving end computes them.
 */
export function encodeShare(model, record) {
  const t = [];
  for (const [id, e] of Object.entries(record.tanks)) {
    const tank = model.tankById.get(id);
    if (!tank) continue;
    t.push([id, round((e.volume / tank.capacity) * 100, 2), round(e.sg, 4)]);
  }
  const c = record.constants.map((k) => [k.name, round(k.weight, 1), round(k.lcg, 3), round(k.vcg, 3), round(k.tcg ?? 0, 3), k.fromFrame ?? null, k.toFrame ?? null]);
  return toBase64Url(JSON.stringify({ v: 1, n: record.name, p: record.presetId, m: record.fsmMode, t, c }));
}

/** Share code → record (same shape as snapshot); throws when the code is damaged. */
export function decodeShare(model, code) {
  let data;
  try {
    data = JSON.parse(fromBase64Url(code));
  } catch {
    throw new Error('Damaged share link');
  }
  if (!data || data.v !== 1 || !Array.isArray(data.t)) throw new Error('Damaged share link');
  const tanks = {};
  for (const [id, fill, sg] of data.t) {
    const tank = model.tankById.get(id);
    if (!tank || !num(fill) || !num(sg)) continue;
    tanks[id] = { volume: (fill / 100) * tank.capacity, sg, ...(fill === 0 ? { sgSet: true } : {}) };
  }
  const constants = (Array.isArray(data.c) ? data.c : []).map(([name, weight, lcg, vcg, tcg, fromFrame, toFrame]) => ({ name, weight, lcg, vcg, tcg, fromFrame, toFrame }));
  return { format: FORMAT, version: 1, name: String(data.n ?? 'Shared condition'), savedAt: null, presetId: data.p ?? null, fsmMode: data.m ?? 'actual', tanks, constants };
}
