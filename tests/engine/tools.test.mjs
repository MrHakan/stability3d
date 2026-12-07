// Unit tests for the v0.3 tools: draft survey, ullage and VCF, weather criterion, sequences.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildModel, compute } from '../../src/engine/index.js';
import { presetFromBooklet } from '../../src/engine/presets.js';
import { DRAFT_MARKS, draftSurvey, markCase, markReadings, perpendicularDrafts, surveyCargo } from '../../src/engine/survey.js';
import {
  AIR_BUOYANCY,
  alpha15,
  TEMP_RANGE,
  cargoInputProblems,
  cargoQuantity,
  tankDepth,
  ullageFromVolume,
  vcf,
  vcfBand,
  volumeFromUllage,
} from '../../src/engine/cargo.js';
import {
  DEFAULT_WINDAGE,
  WEATHER_LIMITS,
  WIND_PRESSURE,
  estimateWindage,
  factorK,
  factorS,
  factorX1,
  factorX2,
  gzFunction,
  weatherCriterion,
  weatherInputProblems,
} from '../../src/engine/weather.js';
import { MARPOL_MIN_GM, interpolateCondition, runSequence, stageSummary } from '../../src/engine/sequence.js';
import { deckEdgeAngle, floodAngle, stability } from '../../src/engine/stability.js';
import { GRAVITY } from '../../src/engine/units.js';
import { analyse, boxSection, liquidCentroid } from '../../tools/kn-analysis.mjs';
import { loadConditions, loadData } from './load-data.mjs';

const model = buildModel(loadData());
const conditions = loadConditions();
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (±${tol})`);
const preset = (id) => presetFromBooklet(model, conditions.find((c) => c.id === id));

// --- Draft survey ----------------------------------------------------------------------------

test('survey: draft-mark geometry matches the booklet (247.50 m and 260.25 m between marks)', () => {
  const L = model.lbp;
  assert.equal(DRAFT_MARKS.cases[2].between, L - DRAFT_MARKS.fwdToFP - DRAFT_MARKS.cases[2].aftToAP);
  assert.equal(DRAFT_MARKS.cases[1].between, L - DRAFT_MARKS.fwdToFP - DRAFT_MARKS.cases[1].aftToAP);
  assert.equal(markCase(5.5), 2);
  assert.equal(markCase(15.79), 2);
  assert.equal(markCase(15.8), 1);
});

test('survey: perpendicular corrections reproduce the booklet 6.8 worked examples', () => {
  // da 17.000, dm 16.500, df 16.000 (apparent trim 1.000 m by the stern)
  const c1 = perpendicularDrafts({ fwd: 16, mid: 16.5, aft: 17 }, 1);
  near(c1.corr.aft, 0, 1e-12, 'case 1 Dda');
  near(c1.fwd, 15.986, 0.0005, 'case 1 dF');
  const c2 = perpendicularDrafts({ fwd: 16, mid: 16.5, aft: 17 }, 2);
  near(c2.aft, 17.052, 0.0006, 'case 2 dA');
  near(c2.corr.mid, 0, 1e-12, 'Ddm');
  // Trim by the head: corrections change sign.
  const head = perpendicularDrafts({ fwd: 12, mid: 11.5, aft: 11 }, 2);
  assert.ok(head.aft < 11 && head.fwd > 12);
  assert.throws(() => perpendicularDrafts({ fwd: 1, mid: 1, aft: 1 }, 3));
});

test("survey: the yard's deadweight measurement (booklet reference 1) is reproduced", () => {
  const readings = { fwdP: 3.55, fwdS: 3.61, midP: 4.4, midS: 4.59, aftP: 5.46, aftS: 5.47 };
  const s = draftSurvey(model, readings, { density: 0.995 });
  near(s.marks.fwd, 3.58, 1e-9);
  near(s.marks.mid, 4.495, 1e-9);
  near(s.marks.aft, 5.465, 1e-9);
  assert.equal(s.perp.caseNo, 2);
  near(s.perp.apparentTrim, 1.885, 1e-9, 'apparent trim');
  near(s.perp.corr.fwd, -0.0286, 0.00005, 'fwd correction');
  near(s.perp.corr.aft, 0.0971, 0.00005, 'aft correction');
  near(s.perp.fwd, 3.5514, 0.00005);
  near(s.perp.aft, 5.5621, 0.00005);
  near(s.trim, -2.011, 0.0005, 'actual trim (by the stern)');
  near(s.meanOfMeans, 4.51, 0.0005, 'd corr');
  // Drafts on the marks are extreme; the trimmed table is read at the moulded draft.
  near(s.trimmed.atStd, 42440.8, 10, 'displacement from the trimmed table');
  near(s.trimmed.displacement, 41198.63, 10, 'corrected for SG 0.995');
  near(s.trimmed.lcb, 4.562, 0.005, 'LCB');
  // Booklet 7.1 without ⑫: even-keel table plus the first trim correction lands within 0.2 %.
  near(s.displacement - (s.deflCorr * s.density) / model.rho, s.trimmed.displacement, s.trimmed.displacement * 0.002, '7.1 method');
  assert.ok(s.trimCorr < 0, 'trim by the stern with LCF forward of midship lowers the displacement');
  // ⑫ as printed: 3·⑦·⑧·100/4 — the yard's printed result does not contain it.
  near(s.deflCorr, (3 * s.deflection * s.tpc * 100) / 4, 1e-9);
  near(s.deflCorr, -119.1, 0.5, '⑫ for these readings (hogging)');
  assert.equal(s.outsideTables, false);
});

test('survey: 7.1 arithmetic — ⑪ = ⑥·⑧·⑨·100/LBP, ⑬ = ⑩ + ⑪ + ⑫, ⑮ = ⑬·⑭/1.025', () => {
  const s = draftSurvey(model, { fwdP: 15, fwdS: 15, midP: 15.6, midS: 15.6, aftP: 16.2, aftS: 16.2 }, { density: 1.0 });
  near(s.trimCorr, (s.trim * s.tpc * s.lcf * 100) / model.lbp, 1e-9);
  near(s.atStd, s.evenKeel + s.trimCorr + s.deflCorr, 1e-9);
  near(s.displacement, (s.atStd * 1.0) / 1.025, 1e-9);
  near(s.deflection, s.perp.mid - s.meanOfMeans, 1e-12);
  near(s.deflCorr, (3 * s.deflection * s.tpc * 100) / 4, 1e-9);
  assert.ok(s.deflection > 0 && s.deflCorr > 0, 'sagging adds displacement');
});

test('downflooding angle follows the printed θf; blank table rows are not read as 90°', () => {
  const errs = [];
  for (const c of conditions) {
    const printed = c.result.criteria?.floodAngle;
    if (!(printed < 89)) continue;
    const r = compute(model, preset(c.id));
    errs.push({ id: c.id, e: r.stability.floodAngle - printed });
  }
  assert.ok(errs.length > 40);
  const rms = Math.sqrt(errs.reduce((s, x) => s + x.e * x.e, 0) / errs.length);
  assert.ok(rms < 0.3, `rms ${rms}`);
  // typical-27 floats below the first printed row of its trim: the nearest printed angle is held.
  const t27 = errs.find((x) => x.id === 'typical-27');
  assert.ok(t27.e < 0 && t27.e > -2, `typical-27 ${t27.e}`);
  for (const x of errs.filter((x) => x.id !== 'typical-27')) assert.ok(Math.abs(x.e) < 0.5, `${x.id} ${x.e}`);
});

test('survey: reading the simulated marks gives back the simulated displacement', () => {
  for (const id of ['typical-13', 'typical-01', 'typical-20']) {
    const r = compute(model, preset(id));
    const marks = markReadings(model, r.float);
    const s = draftSurvey(model, marks, { density: model.rho, caseNo: marks.caseNo });
    near(s.trimmed.displacement, r.float.displacement, r.float.displacement * 0.0005, `${id} trimmed table`);
    // First trim correction only: good when loaded, about 1 % out at the light ship's large trim.
    near(s.displacement, r.float.displacement, r.float.displacement * 0.015, `${id} 7.1`);
    near(s.trim, r.float.trim, 1e-6, `${id} trim`);
  }
});

test('survey: cargo = displacement − lightship − deductibles', () => {
  const c = surveyCargo(model, 100000, 3000);
  near(c.deadweight, 100000 - model.lightship.weight, 1e-9);
  near(c.cargo, c.deadweight - 3000, 1e-9);
});

// --- Ullage and VCF --------------------------------------------------------------------------

test('vcf: Table 54A/54B formula, bands and rounding', () => {
  // Hand-worked: α15 = K0/ρ² + K1/ρ, VCF = exp(−αΔt(1 + 0.8αΔt)).
  near(alpha15('54B', 850), 186.9696 / 850 ** 2 + 0.4862 / 850, 1e-15);
  assert.equal(vcf('54B', 850, 30), 0.9875);
  assert.equal(vcf('54A', 850, 30), 0.9872);
  assert.equal(vcf('54A', 870, 15), 1);
  assert.ok(vcf('54A', 870, 5) > 1);
  assert.equal(vcfBand('54B', 780).name, 'Transition zone');
  near(alpha15('54B', 780), -0.00336312 + 2680.3206 / 780 ** 2, 1e-15);
  assert.equal(vcfBand('54B', 700).name, 'Gasolines');
  assert.equal(vcfBand('54B', 900).name, 'Fuel oils');
  assert.equal(vcf('54A', 600, 30), null);
  assert.throws(() => vcf('99Z', 850, 30));
});

test('ullage: table round trip, empty and full limits', () => {
  const tank = model.tankById.get('no-3-c-o-t-p');
  const { depth } = tankDepth(tank);
  const full = tank.table.volume[tank.table.volume.length - 1];
  near(volumeFromUllage(tank, 0), full, 1e-6);
  assert.equal(volumeFromUllage(tank, depth + 1), 0);
  for (const u of [0.5, 2, 7.25, 15]) near(ullageFromVolume(tank, volumeFromUllage(tank, u)), u, 1e-6, `ullage ${u}`);
  near(ullageFromVolume(tank, 0), depth, 1e-9);
});

test('ullage: cargo quantity TOV → GOV → GSV → weight in vacuum and in air', () => {
  const tank = model.tankById.get('no-3-c-o-t-p');
  const q = cargoQuantity(tank, { ullage: 2.5, temp: 32, rho15: 860, table: '54A', freeWater: 10 });
  near(q.gov, q.tov - 10, 1e-9);
  assert.equal(q.vcf, vcf('54A', 860, 32));
  near(q.gsv, q.gov * q.vcf, 1e-9);
  near(q.weightVac, q.gsv * 0.86, 1e-9);
  near(q.weightAir, q.gsv * (0.86 - AIR_BUOYANCY), 1e-9);
  near(q.sgObserved, 0.86 * q.vcf, 1e-12);
  near(q.fill, (q.tov / tank.capacity) * 100, 1e-9);
  assert.equal(q.band, 'Crude oils');
  const out = cargoQuantity(tank, { ullage: 2.5, temp: 32, rho15: 500, table: '54A' });
  assert.equal(out.gsv, null);
});

test('ullage: missing or impossible input is rejected, never read as zero', () => {
  const tank = model.tankById.get('no-3-c-o-t-p');
  const ok = { ullage: 2.5, temp: 32, rho15: 860, freeWater: 0 };
  assert.deepEqual(cargoInputProblems(tank, ok), []);
  for (const bad of [{ ullage: NaN }, { ullage: -1 }, { ullage: 99 }, { temp: NaN }, { temp: TEMP_RANGE[1] + 1 }, { rho15: NaN }, { freeWater: NaN }, { freeWater: 1e6 }]) {
    assert.ok(cargoInputProblems(tank, { ...ok, ...bad }).length > 0, JSON.stringify(bad));
    assert.throws(() => cargoQuantity(tank, { ...ok, ...bad }), RangeError, JSON.stringify(bad));
  }
  assert.equal(vcf('54A', 860, NaN), null);
});

// --- Weather criterion ---------------------------------------------------------------------

test('weather: IS Code 2.3 table factors interpolate linearly and clamp at the ends', () => {
  near(factorX1(2.0), 1.0, 1e-12);
  near(factorX1(2.45), 0.99, 1e-12);
  near(factorX1(3.3), 0.84, 1e-12);
  near(factorX1(4), 0.8, 1e-12);
  near(factorX2(0.47), 0.778, 1e-12);
  near(factorX2(0.82), 1.0, 1e-12);
  near(factorK(0), 1.0, 1e-12);
  near(factorK(1.25), 0.965, 1e-12);
  near(factorK(5), 0.7, 1e-12);
  near(factorS(10), 0.079, 1e-12);
  near(factorS(25), 0.035, 1e-12);
});

test('weather: deck-edge angle comes from the booklet 6.3 table', () => {
  const t = loadData().downflooding.tables[0];
  const row = t.rows[t.rows.length - 1];
  near(deckEdgeAngle(model, row.draft, t.trim), row.deckEdge, 1e-9);
  assert.ok(Number.isFinite(floodAngle(model, row.draft, t.trim)));
});

test('weather: lever lw1 = P·A·Z/(1000·g·Δ), lw2 = 1.5·lw1 and the stated windage estimate', () => {
  const r = compute(model, preset('typical-13'));
  const d = r.float.draftMoulded;
  const est = estimateWindage(model, d, { superArea: 650, superHeight: 9 });
  near(est.hullArea, model.ship.loa * (model.depth - d), 1e-9);
  near(est.area, est.hullArea + 650, 1e-9);
  const w = weatherCriterion(model, r, { windage: { area: 5000, z: 20 } });
  near(w.lw1, (WIND_PRESSURE * 5000 * (20 - d / 2)) / (1000 * GRAVITY * r.float.displacement), 1e-12);
  near(w.lw2, 1.5 * w.lw1, 1e-12);
  // Doubling the windage doubles the lever.
  const w2 = weatherCriterion(model, r, { windage: { area: 10000, z: 20 } });
  near(w2.lw1, 2 * w.lw1, 1e-12);
  // Bilge keels damp the roll.
  const bk = weatherCriterion(model, r, { bilgeKeelArea: 200 });
  const none = weatherCriterion(model, r, { bilgeKeelArea: 0 });
  assert.ok(bk.phi1 < none.phi1);
  near(none.factors.k, 1, 1e-12);
});

test('weather: angles and areas are consistent for a loaded condition', () => {
  for (const id of ['typical-13']) {
    const r = compute(model, preset(id));
    const w = weatherCriterion(model, r);
    assert.ok(w.phi0 > 0 && w.phi0 < 16, `${id} φ0 ${w.phi0}`);
    assert.ok(w.phi1 > 5 && w.phi1 < 40, `${id} φ1 ${w.phi1}`);
    assert.ok(w.rise > w.phi0, 'lw2 crosses after lw1');
    assert.ok(w.phi2 <= 50 && w.phi2 <= w.thetaF);
    assert.ok(w.areaA > 0 && w.areaB > 0);
    assert.equal(w.pass, w.passHeel && w.passArea);
    near(w.phiLimit, Math.min(16, 0.8 * w.deckEdge), 1e-12);
    near(w.factors.period, (2 * w.factors.C * model.breadth) / Math.sqrt(r.stability.gom), 1e-9);
    // IS Code 2.3.4: OG = KG − d with the solid KG; the roll period uses the corrected GM.
    near(w.factors.OG, r.stability.kg - r.float.draftMoulded, 1e-9);
  }
});

test('weather: OG uses the solid KG — slack tanks change T, not r', () => {
  const r = compute(model, preset('typical-39'));
  assert.ok(r.stability.kgo - r.stability.kg > 1, 'condition 39 has a large free-surface correction');
  const w = weatherCriterion(model, r);
  near(w.factors.r, 0.73 + (0.6 * (r.stability.kg - r.float.draftMoulded)) / r.float.draftMoulded, 1e-9);
});

test('weather: no positive GoM, no pass', () => {
  const r = compute(model, preset('typical-13'));
  const st = { ...r.stability, gom: -0.1 };
  const w = weatherCriterion(model, { ...r, stability: st });
  assert.equal(w.pass, false);
  assert.ok(w.warnings.includes('GoM not positive'));
});

test('weather: the light ship falls outside the IS Code formula range and says so', () => {
  const w = weatherCriterion(model, compute(model, preset('typical-01')));
  assert.ok(w.warnings.includes('B/d ≥ 3.5'));
  assert.ok(w.factors.bOverD > 3.5);
});

test('weather: missing, negative or absurd windage inputs are flagged', () => {
  assert.deepEqual(weatherInputProblems(DEFAULT_WINDAGE), []);
  assert.deepEqual(weatherInputProblems({ superArea: 0, superHeight: 0, bilgeKeelArea: 0 }), []);
  assert.deepEqual(
    weatherInputProblems({
      superArea: WEATHER_LIMITS.superArea[1],
      superHeight: WEATHER_LIMITS.superHeight[1],
      bilgeKeelArea: WEATHER_LIMITS.bilgeKeelArea[1],
    }),
    [],
  );
  for (const bad of [
    { superArea: NaN },
    { superArea: -500 },
    { superArea: 1e9 },
    { superArea: WEATHER_LIMITS.superArea[1] + 1 },
    { superHeight: NaN },
    { superHeight: -1 },
    { superHeight: WEATHER_LIMITS.superHeight[1] + 1 },
    { bilgeKeelArea: NaN },
    { bilgeKeelArea: -5 },
    { bilgeKeelArea: WEATHER_LIMITS.bilgeKeelArea[1] + 1 },
  ]) {
    assert.ok(weatherInputProblems({ ...DEFAULT_WINDAGE, ...bad }).length > 0, JSON.stringify(bad));
  }
});

test('weather: GZ is mirrored for heel to the other side', () => {
  const r = compute(model, preset('typical-13'));
  const gz = gzFunction(r.stability);
  for (const a of [5, 12.5, 30]) near(gz(-a), -gz(a), 1e-9 + Math.abs(r.stability.tcg) * 2, `${a}°`);
  near(gz(0), -Math.abs(r.stability.tcg), 1e-9);
});

test('weather: a listed ship keeps the TCG offset on both sides: GZ(−φ) + GZ(+φ) = −2·|TCG|·cos φ', () => {
  const r = compute(model, preset('typical-13'));
  const tcg = 0.25; // deliberate list, m
  const st = stability(model, r.float, r.stability.kg, r.stability.ggo, tcg);
  assert.ok(st.list > 0, 'the condition lists');
  const gz = gzFunction(st);
  for (const a of [5, 10, 20, 30, 40, 50, 60]) {
    near(gz(a) + gz(-a), -2 * tcg * Math.cos((a * Math.PI) / 180), 1e-9, `${a}°`);
    near(gz(a), st.curve.find((p) => p.angle === a).gz, 1e-9, `${a}° matches the engine curve`);
  }
});

// --- Sequence ------------------------------------------------------------------------------

test('sequence: intermediate stages interpolate tank volumes and keep unchanged tanks', () => {
  const a = { tanks: { x: { volume: 0, sg: 0.85 }, y: { volume: 100, sg: 1.025, fsm: 50 }, z: { volume: 400, sg: 0.8 } }, constants: [] };
  const b = { tanks: { x: { volume: 1000, sg: 0.86 }, y: a.tanks.y, z: { volume: 800, sg: 0.9 } }, constants: [] };
  const mid = interpolateCondition(a, b, 0.25);
  near(mid.tanks.x.volume, 250, 1e-9);
  assert.equal(mid.tanks.x.sg, 0.86);
  assert.equal(mid.tanks.y, a.tanks.y);
  // Volume and mass change linearly; the density follows (no jump to the new liquid).
  near(mid.tanks.z.volume, 500, 1e-9);
  near(mid.tanks.z.volume * mid.tanks.z.sg, 320 + (720 - 320) * 0.25, 1e-9);
  // Same volume and density but different printed FSM at the two ends: computed FSM, either way round.
  const fa = { tanks: { w: { volume: 50, sg: 1, fsm: 10 } }, constants: [] };
  const fb = { tanks: { w: { volume: 50, sg: 1, fsm: 30 } }, constants: [] };
  assert.equal(interpolateCondition(fa, fb, 0.5).tanks.w.fsm, undefined);
  assert.equal(interpolateCondition(fb, fa, 0.5).tanks.w.fsm, undefined);
  // Constants: weight and moments change linearly.
  const ca = { ...a, constants: [{ name: 'Stores', weight: 100, lcg: -100, vcg: 20, tcg: 0 }] };
  const cb = { ...b, constants: [{ name: 'Stores', weight: 300, lcg: -50, vcg: 10, tcg: 0 }, { name: 'Spares', weight: 40, lcg: 10, vcg: 5, tcg: 0 }] };
  const c = interpolateCondition(ca, cb, 0.5).constants;
  const stores = c.find((k) => k.name === 'Stores');
  near(stores.weight, 200, 1e-9);
  near(stores.weight * stores.lcg, 0.5 * 100 * -100 + 0.5 * 300 * -50, 1e-9);
  near(c.find((k) => k.name === 'Spares').weight, 20, 1e-9);
  assert.equal(interpolateCondition(a, b, 0), a);
  assert.equal(interpolateCondition(a, b, 1), b);
});

test('sequence: stages, worst values and the MARPOL Reg. 27 GoM check', () => {
  const steps = [
    { name: 'Arrival', condition: preset('typical-01') },
    { name: 'Loaded', condition: preset('typical-13') },
  ];
  const seq = runSequence(model, steps, { substeps: 2 });
  assert.equal(seq.stages.length, 1 + 3);
  assert.deepEqual(
    seq.stages.map((s) => [s.step, s.intermediate]),
    [
      [0, false],
      [1, true],
      [1, true],
      [1, false],
    ],
  );
  const last = compute(model, steps[1].condition);
  near(seq.stages[3].displacement, last.float.displacement, 1e-6);
  const mid = seq.stages[1].displacement;
  assert.ok(mid > seq.stages[0].displacement && mid < seq.stages[3].displacement);
  const bmMax = Math.max(...seq.stages.map((s) => s.bmPct));
  assert.equal(seq.worst.bm.bmPct, bmMax);
  assert.equal(seq.limits, 'port');
  assert.equal(seq.stages[0].bmPct, seq.stages[0].bmPctPort);
  for (const s of seq.stages) assert.equal(s.marpolGm, s.gom >= MARPOL_MIN_GM);
  const sea = runSequence(model, steps, { substeps: 0, limits: 'sea' });
  assert.equal(sea.stages.length, 2);
  assert.equal(sea.stages[1].bmPct, sea.stages[1].bmPctSea);
  assert.equal(seq.sampled, seq.stages.length);
  // At sea the IMO criteria count: a stage that fails them fails the sequence.
  for (const s of sea.stages) if (!s.imoPass) assert.equal(s.pass, false);
  assert.equal(sea.pass, sea.stages.every((s) => s.pass));
  const lt = runSequence(model, [{ name: 'Liquid transfer', condition: preset('typical-39') }], { limits: 'sea' });
  assert.equal(lt.stages[0].imoPass, false, 'condition 39 fails the IMO criteria');
  assert.equal(lt.pass, false);
  const one = stageSummary(last);
  assert.equal(one.imoPass, last.stability.allPass);
});

// --- KN analysis -----------------------------------------------------------------------------

test('kn analysis: a box keeps its liquid volume and the surface stays level when heeled', () => {
  const box = { y0: -10, y1: 10, z0: 0, z1: 20 };
  const up = liquidCentroid(box, 0.5, 0);
  near(up.A, 200, 1e-6);
  near(up.y, 0, 1e-9);
  near(up.z, 5, 1e-9);
  const heeled = liquidCentroid(box, 0.5, 20 * (Math.PI / 180));
  near(heeled.A, 200, 1e-6);
  assert.ok(heeled.y > 0, 'liquid runs to the low side');
  const tank = model.tankById.get('no-3-c-o-t-p');
  const b = boxSection(tank);
  near((b.y1 - b.y0) ** 3 * (tank.xFwd - tank.xAft) / 12, tank.maxInertia, 1e-6);
});

test('kn analysis: actual liquid shift explains the printed KN, free trim does not', () => {
  const a = analyse(model, conditions);
  assert.ok(a.n > 500);
  assert.ok(a.rms.liquid < a.rms.table / 4, `liquid ${a.rms.liquid} vs table ${a.rms.table}`);
  assert.ok(a.rms.level >= a.rms.table, 'level trim is no better than the printed trim');
  const t39 = a.rows.find((r) => r.id === 'typical-39').per[30];
  near(t39.diff, t39.predicted, 0.05, 'liquid-transfer condition at 30°');
});
