// Unit tests for the calculation engine (node --test).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCondition, tankState } from '../../src/engine/condition.js';
import { equilibrium, evenKeelDraft, propellerImmersion } from '../../src/engine/hydrostatics.js';
import { buildModel, compute } from '../../src/engine/index.js';
import { bilinear, bracket, cumtrapz, lerp, lerpClamped, spline, trapz } from '../../src/engine/interp.js';
import { nameKey, slug } from '../../src/engine/model.js';
import { bookletResult, presetFromBooklet } from '../../src/engine/presets.js';
import { IMO_CRITERIA, gmRequirement, knAt, stability } from '../../src/engine/stability.js';
import { addSplit, addWeight, checkPoints, endCorrection, grid, shearAndMoment } from '../../src/engine/strength.js';
import { GRAVITY, kNToT, kNmToTm } from '../../src/engine/units.js';
import { ruleWave, trochoid, waveCoefficient } from '../../src/engine/wave.js';
import { describe } from '../../src/edu/sentences.js';
import { loadConditions, loadData } from './load-data.mjs';

const model = buildModel(loadData());
const conditions = loadConditions();
const byTitle = (t) => conditions.find((c) => c.title === t);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (±${tol})`);

test('interp: bracket, lerp and clamped lerp', () => {
  const xs = [0, 1, 3];
  assert.equal(bracket(xs, 2), 1);
  assert.equal(lerp(xs, [0, 10, 30], 2), 20);
  assert.equal(lerp(xs, [0, 10, 30], 4), 40); // linear extrapolation
  assert.equal(lerpClamped(xs, [0, 10, 30], 4), 30);
  assert.equal(lerpClamped(xs, [0, 10, 30], -1), 0);
});

test('interp: bilinear grid', () => {
  const v = [
    [0, 1],
    [2, 3],
  ];
  assert.equal(bilinear([0, 1], [0, 1], v, 0.5, 0.5), 1.5);
  assert.equal(bilinear([0, 1], [0, 1], v, 1, 0), 2);
});

test('interp: trapz, cumtrapz and spline', () => {
  const xs = [0, 1, 2, 3, 4];
  const ys = xs.map((x) => 2 * x);
  assert.equal(trapz(xs, ys), 16);
  assert.deepEqual(Array.from(cumtrapz(xs, ys)), [0, 1, 4, 9, 16]);
  const f = spline(xs, xs.map((x) => x * x));
  near(f(2.5), 6.25, 0.05, 'spline');
  assert.equal(f(3), 9);
});

test('units: rule conversions happen with g = 9.81', () => {
  assert.equal(GRAVITY, 9.81);
  near(kNmToTm(9810), 1000, 1e-9);
  near(kNToT(98.1), 10, 1e-9);
});

test('model: names, ids and frames', () => {
  assert.equal(nameKey('NO.1 C.O.T (P)'), 'NO.1C.O.T(P)');
  assert.equal(slug('NO.1 C.O.T (P)'), 'no-1-c-o-t-p');
  assert.equal(model.lbp, 264);
  assert.equal(model.tanks.length, 61);
  assert.ok(model.tanks.every((t) => t.xFwd > t.xAft), 'every tank has a positive length');
  near(model.lightship.weight, 25894.26, 0.01, 'lightship weight');
});

test('condition: tank state follows the sounding table', () => {
  const tank = model.tankById.get('no-3-c-o-t-p');
  const half = tankState(tank, tank.capacity / 2, 0.85);
  near(half.fill, 50, 1e-9);
  near(half.weight, (tank.capacity / 2) * 0.85, 1e-9);
  assert.ok(half.fsm > 0, 'slack cargo tank has free surface');
  const full = tankState(tank, tank.capacity, 0.85);
  assert.equal(full.fsm, 0, 'pressed-full cargo tank has no free surface');
  const over = tankState(tank, tank.capacity * 2, 0.85);
  near(over.volume, tank.capacity, 1e-9, 'volume clamps at capacity');
});

test('condition: consumable tanks use maximum free-surface moment', () => {
  const tank = model.tanks.find((t) => t.fsmMode === 'max' && t.table);
  const s = tankState(tank, tank.capacity * 0.3, 0.95);
  near(s.fsm, tank.maxInertia * 0.95, 1e-9);
});

test('condition: light ship totals equal the booklet lightweight', () => {
  const lc = loadCondition(model, { tanks: {}, constants: [] });
  near(lc.displacement, 25894.26, 0.01);
  near(lc.lcg, -10.295, 0.001);
  near(lc.vcg, 12.994, 0.001);
  assert.equal(lc.deadweight, 0);
});

test('hydrostatics: even-keel draft inverts the table', () => {
  near(evenKeelDraft(model, 182538.1), 17, 1e-6);
});

test('hydrostatics: equilibrium matches the booklet light ship condition', () => {
  const rec = byTitle('LIGHT SHIP COND.');
  const lc = loadCondition(model, presetFromBooklet(model, rec));
  const f = equilibrium(model, lc.displacement, lc.lcg);
  assert.ok(f.converged);
  near(f.trim, rec.result.trim, 0.05, 'trim');
  near(f.draftMid, rec.result.draftM, 0.02, 'mid draft');
  assert.ok(f.trimOutsideTables, 'light ship trim lies outside the trimmed tables');
});

test('hydrostatics: trim sign convention, negative = by the stern', () => {
  const f = equilibrium(model, 100000, -5);
  assert.ok(f.trim < 0);
  assert.ok(f.draftAft > f.draftFwd);
});

test('hydrostatics: propeller immersion grows with aft draft', () => {
  const a = propellerImmersion(model, equilibrium(model, 60000, 0));
  const b = propellerImmersion(model, equilibrium(model, 90000, 0));
  assert.ok(b > a);
});

test('stability: KN and the booklet GoM table, including its −4 m trim page', () => {
  assert.ok(knAt(model, 10, 0, 30) > knAt(model, 10, 0, 10));
  const req = gmRequirement(model, 10, 0);
  assert.ok(req.minGM >= 0.15 && req.maxKG > 0 && !req.outside);
  assert.equal(model.gm.trims[0], -4, 'the −4 m trim table is extracted');
  const t4 = model.gm.tables[0];
  near(gmRequirement(model, t4.drafts[5], -4).minGM, t4.minGM[5], 1e-9);
  assert.equal(gmRequirement(model, 10, -6).outside, true, 'trim beyond the table is flagged');
});

test('stability: list from an off-centre G uses the large-angle curve', () => {
  const float = equilibrium(model, 90000, 0);
  const kg = 12;
  const up = stability(model, float, kg, 0, 0);
  near(up.list, 0, 1e-12);
  const small = stability(model, float, kg, 0, 0.05);
  near(small.list, Math.atan(0.05 / up.gom) / (Math.PI / 180), 0.05);
  const port = stability(model, float, kg, 0, -0.05);
  near(port.list, -small.list, 1e-9);
  // The GZ curve of a listed ship starts negative (−TCG at 0°) and its areas count from the list angle.
  const big = stability(model, float, kg, 0, 1.0);
  near(big.curve[0].gz, -1.0, 1e-9);
  assert.ok(big.list > 3 && big.criteria.find((c) => c.id === 'area30').value < up.criteria.find((c) => c.id === 'area30').value);
});

test('stability: negative GoM gives an angle of loll, not 90°', () => {
  const float = equilibrium(model, 90000, 0);
  const kg = float.kmt + 0.3; // GoM −0.3 m
  const s = stability(model, float, kg, 0, 0);
  assert.ok(s.gom < 0);
  assert.ok(s.list > 3 && s.list < 40, `loll ${s.list}`);
  assert.equal(s.capsize, false);
  const sunk = stability(model, float, 40, 0, 0);
  assert.equal(sunk.capsize, true);
  assert.equal(sunk.list, null);
  assert.equal(sunk.allPass, false);
});

test('stability: peak and the ≥ 30° lever are searched only up to the downflooding angle', () => {
  const float = equilibrium(model, 170000, 0);
  const s = stability(model, float, 13, 1.5, 0);
  assert.ok(s.maxGzAngle <= s.floodAngle + 1e-9);
  const gz30 = s.criteria.find((c) => c.id === 'gz30').value;
  const best = Math.max(...s.curve.filter((p) => p.angle >= 30 && p.angle <= s.floodAngle).map((p) => p.gz));
  assert.ok(gz30 >= best - 1e-9 && gz30 <= Math.max(best, s.curve.find((p) => p.angle >= s.floodAngle)?.gz ?? best) + 0.05);
});

test('stability: IMO criteria list has the six IS Code checks', () => {
  assert.deepEqual(
    IMO_CRITERIA.map((c) => c.min),
    [0.055, 0.09, 0.03, 0.2, 25, 0.15],
  );
});

test('strength: addWeight keeps weight and centroid', () => {
  const xs = grid(model);
  const w = new Float64Array(xs.length);
  addWeight(xs, w, -20, 20, 1000, 4);
  near(trapz(xs, w), 1000, 1);
  const m = trapz(xs, Float64Array.from(xs, (x, i) => x * w[i]));
  near(m / 1000, 4, 0.05);
});

test('strength: addSplit keeps weight and centroid', () => {
  const xs = grid(model);
  const w = new Float64Array(xs.length);
  assert.ok(addSplit(xs, w, -90, -50, -80, 500, -72));
  near(trapz(xs, w), 500, 1);
  near(trapz(xs, Float64Array.from(xs, (x, i) => x * w[i])) / 500, -72, 0.05);
});

test('strength: end correction restores weight and moment', () => {
  const xs = grid(model);
  const b = Float64Array.from(xs, (x) => (Math.abs(x) < 120 ? 600 : 0));
  const W = trapz(xs, b) + 1500;
  // Ranges reaching past the grid are clipped to it; the grid-edge half cells cost < 0.02 %.
  const out = endCorrection(xs, b, W, 1, [-140, -125], [125, 140]);
  near(trapz(xs, out), W, W * 2e-4);
  near(trapz(xs, Float64Array.from(xs, (x, i) => x * out[i])) / W, 1, 0.01);
});

test('strength: balanced beam has zero end shear and moment', () => {
  const xs = grid(model);
  const w = Float64Array.from(xs, (x) => 500 + (Math.abs(x) < 30 ? 200 : 0));
  const W = trapz(xs, w);
  const b = Float64Array.from(xs, () => 1);
  const r = shearAndMoment(xs, w, b, W);
  near(r.sf[0], 0, 1e-9);
  near(r.sf[r.sf.length - 1], 0, 1e-6);
  near(r.bm[r.bm.length - 1], 0, 1e-6);
  assert.ok(r.bm[Math.floor(xs.length / 2)] < 0, 'weight amidships sags (negative)');
});

test('wave: trochoid has crest height H/2 above its mean level', () => {
  const eta = trochoid(264, 13.2, 0);
  assert.ok(eta(0) > eta(132));
  near(eta(0) - eta(132), 13.2, 1e-6);
});

test('wave: UR S11 coefficient and rule moments', () => {
  near(waveCoefficient(300), 10.75, 1e-12);
  near(waveCoefficient(264), 10.75 - (0.36 ** 1.5), 1e-12);
  const r = ruleWave(model, grid(model));
  assert.ok(r.midHog > 0 && r.midSag < 0);
});

test('wave: balance keeps displacement and LCG within 0.1', () => {
  const rec = byTitle('HOMO. FULL LOADED DEP.COND.(AT DESIGN)');
  for (const mode of ['hog', 'sag']) {
    const r = compute(model, presetFromBooklet(model, rec), { wave: mode });
    near(r.wave.conservation.displacement, 0, 0.1, `${mode} displacement`);
    near(r.wave.conservation.lcg, 0, 0.1, `${mode} LCG`);
  }
  const hog = compute(model, presetFromBooklet(model, rec), { wave: 'hog' });
  const sag = compute(model, presetFromBooklet(model, rec), { wave: 'sag' });
  assert.ok(Math.max(...hog.wave.bm) > Math.max(...hog.strength.bm), 'crest amidships adds hogging');
  assert.ok(Math.min(...sag.wave.bm) < Math.min(...sag.strength.bm), 'trough amidships adds sagging');
});

test('strength: wave check points use still-water permissible + rule wave load', () => {
  const xs = grid(model);
  const rule = ruleWave(model, xs);
  const zero = new Float64Array(xs.length);
  const still = checkPoints(model, xs, zero, zero);
  const wave = checkPoints(model, xs, zero, zero, rule);
  const mid = (pts) => pts.find((p) => p.frame === 68);
  near(mid(wave).allow.bmSea[0] - mid(still).allow.bmSea[0], lerp(xs, rule.hog, mid(still).x), 1e-6);
  near(mid(wave).allow.bmSea[1] - mid(still).allow.bmSea[1], lerp(xs, rule.sag, mid(still).x), 1e-6);
  assert.ok(mid(wave).allow.sfSea[0] > mid(still).allow.sfSea[0] && mid(wave).allow.sfSea[1] < mid(still).allow.sfSea[1]);
  const rec = byTitle('HOMO. FULL LOADED DEP.COND.(AT DESIGN)');
  const r = compute(model, presetFromBooklet(model, rec), { wave: 'sag' });
  const p = mid(r.wave.points);
  near(p.bmPctSea, (Math.abs(p.bm) / Math.abs(p.allow.bmSea[1])) * 100, 1e-9);
});

test('compute: booklet reference values are exposed for comparison', () => {
  const rec = byTitle('IMO BALLAST COND.');
  const ref = bookletResult(rec);
  const r = compute(model, presetFromBooklet(model, rec));
  near(r.float.displacement, ref.displacement, ref.displacement * 0.001);
  near(r.stability.gom, ref.gom, 0.05);
  assert.ok(r.stability.criteria.every((c) => c.pass));
});

test('condition: Max FSM replaces printed booklet moments and leaves pressed-full tanks at zero', () => {
  const rec = conditions.find((c) => c.id === 'typical-13');
  const cond = presetFromBooklet(model, rec);
  const printed = loadCondition(model, cond).fsm;
  const max = loadCondition(model, { ...cond, fsmMode: 'max' }).fsm;
  // Same tanks without the printed moments, in max mode: the printed values must not leak through.
  const stripped = Object.fromEntries(Object.entries(cond.tanks).map(([id, e]) => [id, { volume: e.volume, sg: e.sg }]));
  near(max, loadCondition(model, { ...cond, tanks: stripped, fsmMode: 'max' }).fsm, 1e-6);
  assert.ok(Math.abs(max - printed) > 1, `max ${max} vs printed ${printed}`);
  const cot = model.tanks.find((t) => t.group === 'cargo');
  const full = { tanks: { [cot.id]: { volume: cot.capacity, sg: 0.85 } } };
  near(loadCondition(model, full).items.find((i) => i.id === cot.id).fsm, 0, 1e-9);
  near(loadCondition(model, { ...full, fsmMode: 'max' }).items.find((i) => i.id === cot.id).fsm, 0, 1e-9);
});

test('strength: a wave case has no harbour percentages', () => {
  const rec = conditions.find((c) => c.id === 'typical-13');
  const res = compute(model, presetFromBooklet(model, rec), { wave: 'sag' });
  assert.ok(res.wave.points.every((p) => p.bmPctPort == null && p.sfPctPort == null && p.allow.bmPort == null));
  assert.ok(res.strength.points.every((p) => p.bmPctPort != null));
  assert.ok(Math.abs(res.wave.balance.lcbError) < 0.1);
});

test('engine: conditions outside the tables carry warnings', () => {
  const rec = conditions.find((c) => c.id === 'typical-37');
  const res = compute(model, presetFromBooklet(model, rec));
  assert.ok(res.warnings.includes('hydrostatics') && res.warnings.includes('strength-balance'));
  assert.equal(res.stability.qualified, false);
  const ok = compute(model, presetFromBooklet(model, conditions.find((c) => c.id === 'typical-13')));
  assert.deepEqual(ok.warnings, []);
});

test('loadLine: scantling departure passes, overloaded ship fails and status sentences warn', () => {
  const rec = conditions.find((c) => c.id === 'typical-16');
  const base = compute(model, presetFromBooklet(model, rec));
  assert.equal(base.loadLine.summerDraft, model.ship.summerDraftExt);
  near(base.loadLine.summerDisplacement, 182538.1, 0.5);
  assert.equal(base.loadLine.ok, true);

  // Overload by adding ballast on top of the scantling full-load departure condition.
  const cond = presetFromBooklet(model, rec);
  for (const id of ['no-1-w-b-t-p', 'no-1-w-b-t-s', 'no-6-w-b-t-p', 'no-6-w-b-t-s']) {
    const t = model.tankById.get(id);
    cond.tanks[id] = { volume: 0.3 * t.capacity, sg: 1.025 };
  }
  const over = compute(model, cond);
  assert.equal(over.loadLine.ok, false);
  assert.equal(over.loadLine.overDisp, true);
  assert.equal(over.loadLine.overDraft, true);

  const sentences = describe(over, 'sea');
  assert.ok(
    sentences.some((s) => s.level === 'err' && /summer load line/i.test(s.text) && /booklet/i.test(s.text)),
    'emits an error sentence naming the summer load line and its booklet source',
  );
  const stab = sentences.find((s) => s.topic === 'stability');
  assert.ok(stab && stab.level !== 'ok' && /overloaded/i.test(stab.text), 'stability status must not read all-green when overloaded');
});

test('condition: empty or pressed-full tanks have zero computed FSM; booklet empty-tank FSM drops once edited', () => {
  const wbt = model.tankById.get('no-6-w-b-t-p');
  assert.equal(tankState(wbt, 0, 1.025, 'actual').fsm, 0);
  assert.equal(tankState(wbt, 0, 1.025, 'max').fsm, 0);
  assert.equal(tankState(wbt, wbt.capacity, 1.025, 'actual').fsm, 0);
  assert.equal(tankState(wbt, wbt.capacity, 1.025, 'max').fsm, 0);

  // Booklet full-load condition carries conservative FSM on empty trim tanks (needed for VALIDATION).
  const cond = presetFromBooklet(model, conditions.find((c) => c.id === 'typical-13'));
  const loaded = loadCondition(model, cond);
  const empty6p = loaded.items.find((i) => i.id === 'no-6-w-b-t-p');
  assert.ok(empty6p && empty6p.weight === 0 && empty6p.fsm === 22456);
  // Once edited (no printed fsm override), an empty tank contributes zero FSM.
  const edited = { ...cond, tanks: { ...cond.tanks, 'no-6-w-b-t-p': { volume: 0, sg: 1.025 } } };
  assert.equal(loadCondition(model, edited).items.find((i) => i.id === 'no-6-w-b-t-p'), undefined);
});
