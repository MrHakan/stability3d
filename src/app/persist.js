// Saving, sharing and restoring loading conditions: localStorage records, JSON files and share links.
// Pure functions; the caller passes the storage object (window.localStorage in the app).

import { capVolume, matchesPrinted, printedTanks } from './store.js';

export const STORAGE_KEY = 'stability3d.saved.v1';
export const CURRENT_KEY = 'stability3d.current.v1';
export const FORMAT = 'stability3d-condition';
export const SHARE_PARAM = 'c';
export const SEQUENCE_KEY = 'stability3d.sequence.v1';

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

/** Plain, versioned record of the current loading. */
export function snapshot(state, name, savedAt = new Date().toISOString()) {
  const tanks = {};
  for (const [id, t] of Object.entries(state.tanks)) {
    // Empty tanks matter when the density was chosen or a printed free-surface moment remains.
    if (!(t.volume > 0) && !t.sgSet && !(Number.isFinite(t.fsm) && t.fsm !== 0)) continue;
    tanks[id] = { volume: t.volume, sg: t.sg };
    if (t.sgSet) tanks[id].sgSet = true;
    // Marks that the booklet's printed FSM was in use; restore takes the value from the booklet.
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

/** Physical bounds for constants read from a file or a link (t, m from midship / baseline / centreline). */
const CONSTANT_BOUNDS = { weight: [0, 100000], lcg: [-200, 200], vcg: [-10, 100], tcg: [-40, 40] };
const inRange = (v, [lo, hi]) => num(v) && v >= lo && v <= hi;

/**
 * Validate a record and turn it into store state. Unknown tanks and implausible constants are
 * dropped and every fill goes through the same cap as the sliders (cargo 98 %, others 100 %).
 * Only tanks still equal to the booklet condition named by presetId load as printed, with the
 * booklet's own free-surface moment; a record cannot supply its own. presetId is kept only when it
 * is a booklet condition or one of knownIds (scenarios). Throws on records that are not conditions.
 */
export function restore(model, record, conditions = [], knownIds = []) {
  if (!record || typeof record !== 'object' || record.format !== FORMAT || record.version !== 1 || !record.tanks || typeof record.tanks !== 'object') {
    throw new Error('Not a Stability 3D loading condition');
  }
  const tanks = {};
  const dropped = [];
  let capped = 0;
  const known = typeof record.presetId === 'string' && (conditions.some((c) => c.id === record.presetId) || knownIds.includes(record.presetId));
  const presetId = known ? record.presetId : null;
  const printed = printedTanks(model, conditions, presetId);
  for (const [id, t] of Object.entries(record.tanks)) {
    const tank = model.tankById.get(id);
    if (!tank || !t || typeof t !== 'object' || !num(t.volume) || t.volume < 0 || !num(t.sg) || t.sg <= 0 || t.sg > 3) {
      dropped.push(id);
      continue;
    }
    const p = printed[id];
    const unchanged = matchesPrinted(tank, t.volume, t.sg, p);
    const volume = unchanged ? p.volume : capVolume(tank, t.volume);
    const entry = { volume, sg: unchanged ? p.sg : t.sg };
    if (t.sgSet === true) entry.sgSet = true;
    // Printed FSM only where the record says it was in use, and its value from the booklet.
    if (unchanged && num(p.fsm) && (num(t.fsm) || t.printedFsm === true)) entry.fsm = p.fsm;
    if (!unchanged && volume < t.volume - 1e-9) capped += 1;
    tanks[id] = entry;
  }
  const plausible = (c) => c && typeof c === 'object' && Object.entries(CONSTANT_BOUNDS).every(([k, b]) => (k === 'tcg' && c.tcg == null) || inRange(c[k], b));
  const given = Array.isArray(record.constants) ? record.constants : [];
  const droppedConstants = given.filter((c) => !plausible(c)).length + Math.max(0, given.filter(plausible).length - 50);
  const constants = Array.isArray(record.constants)
    ? record.constants
        .filter(plausible)
        .slice(0, 50)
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
    name: String(record.name ?? 'Untitled condition').slice(0, 80),
    presetId,
    fsmMode: record.fsmMode === 'max' ? 'max' : 'actual',
    tanks,
    constants,
    dropped,
    droppedConstants,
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

/** Auto-saved working draft (current edited loading) kept across page reloads. */
export function loadCurrent(storage) {
  try {
    const raw = storage?.getItem(CURRENT_KEY);
    if (!raw) return null;
    const rec = JSON.parse(raw);
    return rec && rec.format === FORMAT && rec.version === 1 && rec.tanks && typeof rec.tanks === 'object' ? rec : null;
  } catch {
    return null;
  }
}

export function saveCurrent(storage, record) {
  try {
    storage?.setItem(CURRENT_KEY, JSON.stringify(record));
  } catch {
    // Storage full or blocked: editing still works for this session.
  }
}

export function clearCurrent(storage) {
  try {
    if (typeof storage?.removeItem === 'function') storage.removeItem(CURRENT_KEY);
    else storage?.setItem(CURRENT_KEY, '');
  } catch {
    // Ignore storage errors.
  }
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

/** Share-code format. 2 added the per-tank flags; older codes are refused rather than guessed. */
export const SHARE_VERSION = 2;

/**
 * Compact share code: tank fills in % (3 decimals), densities (5 decimals), per-tank flags
 * (density chosen, printed FSM in use), constants and the preset id. Printed free-surface moment
 * carried: the receiving end takes them from the booklet for flagged tanks still equal to the
 * preset (see restore), and computes the rest.
 */
export function encodeShare(model, record) {
  const t = [];
  for (const [id, e] of Object.entries(record.tanks)) {
    const tank = model.tankById.get(id);
    if (!tank) continue;
    // flags: 1 = density chosen, 2 = printed FSM in use
    const flags = (e.sgSet ? 1 : 0) | (Number.isFinite(e.fsm) ? 2 : 0);
    const tuple = [id, round((e.volume / tank.capacity) * 100, 3), round(e.sg, 5)];
    t.push(flags ? [...tuple, flags] : tuple);
  }
  const c = record.constants.map((k) => [k.name, round(k.weight, 1), round(k.lcg, 3), round(k.vcg, 3), round(k.tcg ?? 0, 3), k.fromFrame ?? null, k.toFrame ?? null]);
  return toBase64Url(JSON.stringify({ v: SHARE_VERSION, n: record.name, p: record.presetId, m: record.fsmMode, t, c }));
}

/** Share code → record (same shape as snapshot); throws when the code is damaged. */
export function decodeShare(model, code) {
  let data;
  try {
    if (typeof code !== 'string' || code.length > 20000) throw new Error('size');
    data = JSON.parse(fromBase64Url(code));
  } catch {
    throw new Error('Damaged share link');
  }
  if (!data || typeof data !== 'object' || data.v !== SHARE_VERSION || !Array.isArray(data.t)) throw new Error('Damaged share link');
  // A malformed entry means a damaged link: refuse it rather than open part of a loading.
  // Unknown tank ids pass through; restore() drops and reports them.
  const tanks = {};
  for (const entry of data.t) {
    if (!Array.isArray(entry)) throw new Error('Damaged share link');
    const [id, fill, sg, flags = 0] = entry;
    // Printed fills can exceed 100 % (rounded booklet weights); restore() caps the rest.
    if (typeof id !== 'string' || !num(fill) || fill < 0 || fill > 150 || !num(sg) || !Number.isInteger(flags) || flags < 0 || flags > 3) throw new Error('Damaged share link');
    const tank = model.tankById.get(id);
    const capacity = tank ? tank.capacity : 0;
    tanks[id] = { volume: (fill / 100) * capacity, sg, ...(flags & 1 ? { sgSet: true } : {}), ...(flags & 2 ? { printedFsm: true } : {}) };
  }
  if (data.c !== undefined && !Array.isArray(data.c)) throw new Error('Damaged share link');
  const constants = (data.c ?? [])
    .map((c) => {
      // [name, weight, lcg, vcg, tcg, fromFrame, toFrame]: a short or non-numeric tuple is damage.
      if (!Array.isArray(c) || c.length < 5 || ![c[1], c[2], c[3], c[4]].every(num)) throw new Error('Damaged share link');
      return c;
    })
    .map(([name, weight, lcg, vcg, tcg, fromFrame, toFrame]) => ({ name: String(name ?? 'Constant'), weight, lcg, vcg, tcg, fromFrame, toFrame }));
  return {
    format: FORMAT,
    version: 1,
    name: String(data.n ?? 'Shared condition').slice(0, 80),
    savedAt: null,
    presetId: typeof data.p === 'string' ? data.p : null,
    fsmMode: data.m === 'max' ? 'max' : 'actual',
    tanks,
    constants,
  };
}
