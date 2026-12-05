// Builds an indexed, ready-to-compute model from the extracted booklet JSON.
// Pure data transformation; no DOM, no fetch.

import { lerp } from './interp.js';

export const nameKey = (name) => name.replace(/\s+/g, '').toUpperCase();

export const slug = (name) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Groups that use the actual free-surface inertia at the current level. */
const ACTUAL_FSM_GROUPS = new Set(['cargo', 'ballast']);

/**
 * One column of a downflooding table (6.3). A blank row (nothing immerses within the calculated
 * range) is not a measured 90°: only printed angles are kept, and lookups beyond them hold the
 * nearest printed angle, which is on the low (conservative) side. 90 when a column is blank.
 */
function floodColumn(rows, key) {
  const kept = rows.filter((r) => Number.isFinite(r[key]));
  if (!kept.length) return { drafts: [rows[0].draft, rows[rows.length - 1].draft], values: [90, 90] };
  if (kept.length === 1) return { drafts: [kept[0].draft, kept[0].draft + 1], values: [kept[0][key], kept[0][key]] };
  return { drafts: kept.map((r) => r.draft), values: kept.map((r) => r[key]) };
}

function frameLookup(frames) {
  const list = frames.frames;
  const nums = list.map((f) => f.frame);
  const xs = list.map((f) => f.x);
  return (frame) => lerp(nums, xs, frame);
}

function tankModel(tank, xOf, ends) {
  const xAft = tank.fromFrame === null ? ends.aft : xOf(tank.fromFrame);
  const xFwd = tank.toFrame === null ? ends.fwd : xOf(tank.toFrame);
  let table = null;
  if (tank.table && tank.table.length > 1) {
    table = {
      volume: tank.table.map((r) => r.volume),
      level: tank.table.map((r) => r.level),
      lcg: tank.table.map((r) => r.lcg),
      vcg: tank.table.map((r) => r.vcg),
      tcg: tank.table.map((r) => r.tcg),
      inertia: tank.table.map((r) => r.inertia),
    };
  }
  return {
    id: slug(tank.name),
    key: nameKey(tank.name),
    name: tank.name,
    group: tank.group,
    defaultSg: tank.sg,
    capacity: tank.volume,
    lcg: tank.lcg,
    vcg: tank.vcg,
    tcg: tank.tcg,
    maxInertia: tank.maxInertia,
    fsmMode: ACTUAL_FSM_GROUPS.has(tank.group) ? 'actual' : 'max',
    fromFrame: tank.fromFrame,
    toFrame: tank.toFrame,
    xAft: Math.min(xAft, xFwd),
    xFwd: Math.max(xAft, xFwd),
    table,
  };
}

export function buildModel(data) {
  const { ship, frames, hydrostatics, kn, downflooding, bonjean, limits, tanks, lightship } = data;
  const gmLimits = data['gm-limits'] ?? data.gmLimits;
  const xOf = frameLookup(frames);
  const mid = ship.midship.fromAP;
  // Overall ends as used by the booklet's weight distribution (frame 0 − 5.00 m, frame 118 + 0.45 m).
  const ends = { aft: xOf(0) - 5.0, fwd: xOf(118) + 0.45 };

  const h = hydrostatics.columns;
  const hydro = {
    keel: hydrostatics.keelThickness,
    draft: h.draft,
    disp: h.disp,
    lcb: h.lcb,
    lcf: h.lcf,
    kmt: h.kmt,
    mtc: h.mtc,
    tpc: h.tpc,
    vcb: h.vcb,
    cb: h.cb,
    trims: hydrostatics.trimmed.trims,
    tDisp: hydrostatics.trimmed.disp,
    tLcb: hydrostatics.trimmed.lcb,
    tKmt: hydrostatics.trimmed.kmt,
  };

  const knModel = {
    angles: kn.angles,
    trims: kn.tables.map((t) => t.trim),
    tables: kn.tables.map((t) => ({ drafts: t.drafts, columns: kn.angles.map((_, j) => t.kn.map((row) => row[j])) })),
  };

  const flood = {
    trims: downflooding.tables.map((t) => t.trim),
    tables: downflooding.tables.map((t) => ({
      drafts: t.rows.map((r) => r.draft),
      fan: floodColumn(t.rows, 'fan'),
      deckEdge: floodColumn(t.rows, 'deckEdge'),
    })),
  };

  const stations = bonjean.stations.map((s) => ({
    x: s.fromAP - mid,
    h: s.h,
    area: s.area,
  }));

  const gm = {
    trims: gmLimits.tables.map((t) => t.trim),
    tables: gmLimits.tables.map((t) => ({ drafts: t.drafts, minGM: t.minGM, maxKG: t.maxKG })),
  };

  const tankList = tanks.tanks.map((t) => tankModel(t, xOf, ends));
  const tankByKey = new Map(tankList.map((t) => [t.key, t]));
  const tankById = new Map(tankList.map((t) => [t.id, t]));

  const light = {
    weight: lightship.weight,
    lcg: lightship.lcg,
    vcg: lightship.vcg,
    tcg: lightship.tcg ?? 0,
    items: lightship.items.map((i) => ({ xAft: i.xAft, xFwd: i.xFwd, weight: i.weight, lcg: i.lcg })),
  };

  const bm = limits.bm.map((r) => ({ ...r, x: xOf(r.frame) }));
  const sf = limits.sf.map((r) => ({ ...r, x: xOf(r.frame) }));

  return {
    ship,
    lbp: ship.lbp,
    breadth: ship.breadth,
    depth: ship.depth,
    rho: ship.seaWater,
    mid,
    xOf,
    ends,
    hydro,
    kn: knModel,
    flood,
    stations,
    gm,
    tanks: tankList,
    tankByKey,
    tankById,
    lightship: light,
    limits: { bm, sf },
    propeller: ship.propeller,
    // Engine-room forward bulkhead: tanks running through it are split here for the weight curve.
    splitX: (ship.strengthSplitFrames ?? []).map(xOf),
  };
}
