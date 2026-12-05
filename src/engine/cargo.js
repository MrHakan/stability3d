// Cargo quantity from ullage: tank table → observed volume, ASTM/API volume correction to 15 °C,
// weight in vacuum and in air. Ullage is measured down from the top of the tank table.

import { lerp, lerpClamped } from './interp.js';

/**
 * API 2540 / ASTM D1250 (1980) metric constants for Tables 54A and 54B: thermal expansion
 * α15 = K0/ρ² + K1/ρ, or A + B/ρ² in the products' transition zone (ρ in kg/m³ at 15 °C).
 */
export const VCF_TABLES = {
  '54A': { label: 'Table 54A — crude oils', bands: [{ name: 'Crude oils', min: 610.5, max: 1075, k0: 613.9723, k1: 0 }] },
  '54B': {
    label: 'Table 54B — refined products',
    bands: [
      { name: 'Gasolines', min: 653, max: 770.5, k0: 346.4228, k1: 0.4388 },
      { name: 'Transition zone', min: 770.5, max: 787.5, a: -0.00336312, b: 2680.3206 },
      { name: 'Jet fuels and kerosene', min: 787.5, max: 838.5, k0: 594.5418, k1: 0 },
      { name: 'Fuel oils', min: 838.5, max: 1075, k0: 186.9696, k1: 0.4862 },
    ],
  },
};

/**
 * Observed temperatures this tool accepts (°C). A guard of the tool, not a limit taken from the
 * 1980 tables, whose range narrows with density; check the printed table near the ends.
 */
export const TEMP_RANGE = [-18, 150];

/** Weight correction factor (Table 56): air buoyancy on 1 m³ of oil, t/m³. */
export const AIR_BUOYANCY = 0.0011;

/** Band of a table for a density at 15 °C (kg/m³), or null when outside the table. */
export function vcfBand(table, rho15) {
  const t = VCF_TABLES[table];
  if (!t) throw new Error(`Unknown VCF table: ${table}`);
  return t.bands.find((b) => rho15 >= b.min && rho15 <= b.max) ?? null;
}

/** Thermal expansion coefficient at 15 °C (1/°C). */
export function alpha15(table, rho15) {
  const band = vcfBand(table, rho15);
  if (!band) return null;
  if ('a' in band) return band.a + band.b / (rho15 * rho15);
  return band.k0 / (rho15 * rho15) + band.k1 / rho15;
}

/**
 * Volume correction factor to 15 °C, rounded to 4 decimals as the printed tables are:
 * VCF = exp(−α15·Δt·(1 + 0.8·α15·Δt)), Δt = t − 15 °C. Null outside the table's density range.
 */
export function vcf(table, rho15, temp) {
  const a = alpha15(table, rho15);
  if (a === null || !Number.isFinite(temp)) return null;
  const dt = temp - 15;
  const v = Math.exp(-a * dt * (1 + 0.8 * a * dt));
  return Math.round(v * 1e4) / 1e4;
}

/** Height of the tank table: ullage is measured down from its top level. */
export function tankDepth(tank) {
  const lv = tank.table.level;
  return { bottom: lv[0], top: lv[lv.length - 1], depth: lv[lv.length - 1] - lv[0] };
}

/** Observed volume (m³) for an ullage (m). Ullage past the bottom gives 0, ullage below 0 the full table. */
export function volumeFromUllage(tank, ullage) {
  const { top } = tankDepth(tank);
  const level = top - ullage;
  const t = tank.table;
  if (level <= t.level[0]) return 0;
  return Math.max(0, lerpClamped(t.level, t.volume, level));
}

/** Ullage (m) for a volume (m³) — the inverse of volumeFromUllage. */
export function ullageFromVolume(tank, volume) {
  const { top } = tankDepth(tank);
  const t = tank.table;
  if (volume <= 0) return tankDepth(tank).depth;
  return top - lerp(t.volume, t.level, Math.min(volume, t.volume[t.volume.length - 1]));
}

/** Input problems as short messages ([] when the input can be worked). */
export function cargoInputProblems(tank, { ullage, temp, rho15, freeWater = 0 }) {
  const out = [];
  const fin = (v) => typeof v === 'number' && Number.isFinite(v);
  if (!fin(ullage) || ullage < 0) out.push('ullage missing or negative');
  else if (ullage > tankDepth(tank).depth) out.push('ullage deeper than the tank');
  if (!fin(temp)) out.push('temperature missing');
  else if (temp < TEMP_RANGE[0] || temp > TEMP_RANGE[1]) out.push(`temperature outside ${TEMP_RANGE[0]}…${TEMP_RANGE[1]} °C`);
  if (!fin(rho15) || rho15 <= 0) out.push('density missing');
  if (!fin(freeWater) || freeWater < 0) out.push('free water missing or negative');
  else if (fin(ullage) && ullage >= 0 && freeWater > volumeFromUllage(tank, ullage) + 1e-9) out.push('free water is more than the observed volume');
  return out;
}

/**
 * Cargo quantity for one tank. Throws a RangeError for unusable input (see cargoInputProblems).
 * input: { ullage (m), temp (°C), rho15 (kg/m³), table ('54A' | '54B'), freeWater (m³) }
 * TOV observed volume, GOV = TOV − free water, GSV = GOV × VCF, weight in vacuum = GSV × ρ15,
 * weight in air = GSV × (ρ15 − 0.0011). Trim and list corrections are not applied (the tank
 * tables are for even keel). The simulator density is the oil density at the tank temperature.
 */
export function cargoQuantity(tank, { ullage, temp, rho15, table = '54A', freeWater = 0 }) {
  const problems = cargoInputProblems(tank, { ullage, temp, rho15, freeWater });
  if (problems.length) throw new RangeError(problems.join('; '));
  const tov = volumeFromUllage(tank, ullage);
  if (freeWater > tov + 1e-9) throw new RangeError('free water is more than the observed volume');
  const gov = tov - freeWater;
  const f = vcf(table, rho15, temp);
  const d15 = rho15 / 1000;
  const gsv = f === null ? null : gov * f;
  return {
    tov,
    gov,
    vcf: f,
    gsv,
    weightVac: gsv === null ? null : gsv * d15,
    weightAir: gsv === null ? null : gsv * (d15 - AIR_BUOYANCY),
    fill: (tov / tank.capacity) * 100,
    // Oil density at the observed temperature, t/m³ — what the loading simulator needs.
    sgObserved: f === null ? null : d15 * f,
    band: vcfBand(table, rho15)?.name ?? null,
  };
}
