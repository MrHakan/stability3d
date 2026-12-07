// Unit tests for saving, sharing and restoring loading conditions.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildModel } from '../../src/engine/index.js';
import { presetFromBooklet } from '../../src/engine/presets.js';
import { createStore, matchesBooklet, parseTankSg } from '../../src/app/store.js';
import {
  CURRENT_KEY,
  FORMAT,
  STORAGE_KEY,
  clearCurrent,
  decodeShare,
  deleteRecord,
  encodeShare,
  SEQUENCE_KEY,
  listSaved,
  listSequence,
  loadCurrent,
  SHARE_VERSION,
  restore,
  saveCurrent,
  saveSequence,
  saveRecord,
  snapshot,
} from '../../src/app/persist.js';
import { compute } from '../../src/engine/index.js';
import { reportHtml, worstStrength } from '../../src/ui/report.js';
import { TOPICS, topicById } from '../../src/edu/notes.js';
import { SCENARIOS, buildScenario } from '../../src/edu/scenarios.js';
import { makeQuestion } from '../../src/edu/quiz.js';
import { loadConditions, loadData } from '../engine/load-data.mjs';

const model = buildModel(loadData());
const conditions = loadConditions();
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (±${tol})`);

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
}

function loadedStore(id = 'typical-13') {
  const store = createStore(model, conditions);
  store.loadPreset(id);
  return store;
}

test('persist: snapshot → restore round trip keeps tanks, densities, printed FSM and constants', () => {
  const store = loadedStore();
  store.setTankSg('no-1-c-o-t-p', 0.871);
  const snap = snapshot(store.state, 'Voyage 12 departure', '2026-12-05T10:00:00.000Z');
  assert.equal(snap.format, FORMAT);
  assert.equal(snap.presetId, 'typical-13');
  const back = restore(model, JSON.parse(JSON.stringify(snap)), conditions);
  assert.equal(back.name, 'Voyage 12 departure');
  // A different cargo in a tank printed above 98 % is no longer the booklet's tank: the store caps it
  // at once, so the record already holds 98 %.
  assert.equal(back.capped, 0);
  assert.deepEqual(back.dropped, []);
  for (const [id, t] of Object.entries(snap.tanks)) {
    if (id === 'no-1-c-o-t-p') continue;
    near(back.tanks[id].volume, t.volume, 1e-9, id);
    assert.equal(back.tanks[id].sg, t.sg);
    assert.equal(back.tanks[id].fsm, t.fsm);
  }
  assert.equal(back.tanks['no-1-c-o-t-p'].sg, 0.871);
  near(back.tanks['no-1-c-o-t-p'].volume, 0.98 * model.tankById.get('no-1-c-o-t-p').capacity, 1e-9);
  assert.equal(back.tanks['no-1-c-o-t-p'].fsm, undefined);
  assert.equal(back.constants.length, store.state.constants.length);
});

// Saving or sharing must not change the stability verdict: printed FSM (also of empty tanks) comes back.
for (const id of ['typical-04', 'typical-39', 'typical-13']) {
  test(`persist: ${id} keeps GoM and the IMO verdict through save and share`, () => {
    const store = loadedStore(id);
    const before = compute(model, store.condition());
    const snap = JSON.parse(JSON.stringify(snapshot(store.state, id)));
    for (const rec of [snap, decodeShare(model, encodeShare(model, snap))]) {
      const s2 = createStore(model, conditions);
      s2.loadRecord(restore(model, rec, conditions));
      const after = compute(model, s2.condition());
      near(after.stability.gom, before.stability.gom, 0.002, `${id} GoM`);
      assert.equal(after.stability.allPass, before.stability.allPass, `${id} verdict`);
      near(after.float.displacement, before.float.displacement, before.float.displacement * 0.0002, `${id} Δ`);
    }
  });
}

test('persist: a density re-entered by hand stays computed FSM through save (no printed FSM comes back)', () => {
  const store = loadedStore('typical-39');
  for (const [id, t] of Object.entries({ ...store.state.tanks })) if (t.volume > 0) store.setTankSg(id, t.sg);
  const before = compute(model, store.condition());
  const s2 = createStore(model, conditions);
  s2.loadRecord(restore(model, JSON.parse(JSON.stringify(snapshot(store.state, 'x'))), conditions));
  const after = compute(model, s2.condition());
  near(after.stability.gom, before.stability.gom, 0.002);
  assert.equal(after.stability.allPass, before.stability.allPass);
  const shared = createStore(model, conditions);
  shared.loadRecord(restore(model, decodeShare(model, encodeShare(model, snapshot(store.state, 'x'))), conditions));
  near(compute(model, shared.condition()).stability.gom, before.stability.gom, 0.002);
});

test('persist: share keeps booklet fills above 100 % and refuses malformed tuples', () => {
  for (const c of conditions) {
    const store = loadedStore(c.id);
    const before = compute(model, store.condition());
    const s2 = createStore(model, conditions);
    s2.loadRecord(restore(model, decodeShare(model, encodeShare(model, snapshot(store.state, c.id))), conditions));
    const after = compute(model, s2.condition());
    near(after.float.displacement, before.float.displacement, 0.05, `${c.id} Δ`);
  }
  const bad = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '');
  const v = SHARE_VERSION;
  assert.throws(() => decodeShare(model, bad({ v, t: [null] })), /Damaged/);
  assert.throws(() => decodeShare(model, bad({ v, t: [['no-1-c-o-t-p', 'x', 0.85]] })), /Damaged/);
  assert.throws(() => decodeShare(model, bad({ v, t: [['no-1-c-o-t-p', 50, 0.85, 4]] })), /Damaged/, 'undefined flag bit');
  assert.throws(() => decodeShare(model, bad({ v, t: [], c: [7] })), /Damaged/);
  assert.throws(() => decodeShare(model, bad({ v, t: [], c: [['Deck load', 10000]] })), /Damaged/, 'truncated constant');
  assert.throws(() => decodeShare(model, bad({ v: 1, t: [['no-1-c-o-t-p', 50, 0.85]] })), /Damaged/, 'pre-flag format');
  const unknown = restore(model, decodeShare(model, bad({ v, t: [['nope', 50, 1]] })), conditions);
  assert.deepEqual(unknown.dropped, ['nope']);
  // typical-39 keeps its printed FSM and its Fail verdict through a link.
  const s39 = loadedStore('typical-39');
  const via = createStore(model, conditions);
  via.loadRecord(restore(model, decodeShare(model, encodeShare(model, snapshot(s39.state, 'x'))), conditions));
  assert.equal(compute(model, via.condition()).stability.allPass, false);
  near(compute(model, via.condition()).stability.gom, compute(model, s39.condition()).stability.gom, 0.002);
});

test('store: a new density caps a printed fill above 98 % at once, and opened records keep their name until edited', () => {
  const store = loadedStore('typical-10');
  const id = Object.keys(store.state.tanks).find((k) => {
    const t = model.tankById.get(k);
    return t.group === 'cargo' && store.state.tanks[k].volume > 0.98 * t.capacity + 1e-6;
  });
  assert.ok(id, 'typical-10 has a cargo tank printed above 98 %');
  store.setTankSg(id, 0.85);
  near(store.state.tanks[id].volume, 0.98 * model.tankById.get(id).capacity, 1e-9);
  const s2 = createStore(model, conditions);
  s2.loadRecord(restore(model, JSON.parse(JSON.stringify(snapshot(store.state, 'Voyage A'))), conditions));
  assert.equal(s2.state.recordName, 'Voyage A');
  assert.equal(s2.state.recordClean, true);
  s2.setTankFill(id, 50);
  assert.equal(s2.state.recordClean, false);
  s2.loadPreset('typical-04');
  assert.equal(s2.state.recordName, null);
});

test('persist: a record cannot bring its own FSM, an unknown preset, or wild constants', () => {
  const store = loadedStore('typical-13');
  const snap = JSON.parse(JSON.stringify(snapshot(store.state, 'x')));
  const id = Object.keys(snap.tanks).find((k) => snap.tanks[k].fsm > 0);
  snap.tanks[id].fsm = 1;
  assert.notEqual(restore(model, snap, conditions).tanks[id].fsm, 1, 'printed FSM comes from the booklet');
  const free = restore(model, { ...snap, presetId: null }, conditions);
  assert.equal(free.tanks[id].fsm, undefined, 'no booklet condition, no printed FSM');
  assert.equal(restore(model, { ...snap, presetId: 'scn-nope' }, conditions).presetId, null);
  assert.equal(restore(model, { ...snap, presetId: 'scn-sag' }, conditions, ['scn-sag']).presetId, 'scn-sag');
  const wild = restore(model, { ...snap, constants: [{ name: 'x', weight: 1e300, lcg: 0, vcg: 0 }, { name: 'y', weight: 10, lcg: 1e9, vcg: 0 }, { name: 'ok', weight: 10, lcg: 5, vcg: 20 }] }, conditions);
  assert.deepEqual(wild.constants.map((c) => c.name), ['ok']);
  const code = btoa(JSON.stringify({ v: SHARE_VERSION, t: [['no-1-c-o-t-p', 50, 0.85]], c: [['a', 1, 2, 3, 0], ['b', 1e9, 0, 0, 0]] })).replace(/=+$/, '');
  const rec = decodeShare(model, code);
  assert.deepEqual(Object.keys(rec.tanks), ['no-1-c-o-t-p']);
  const r = restore(model, rec, conditions);
  assert.equal(r.constants.length, 1);
  assert.equal(r.droppedConstants, 1, 'reported, not silent');
});

test('persist: restored fills obey the 98 % cargo cap and unknown tanks are dropped', () => {
  const cot = model.tankById.get('no-2-c-o-t-p');
  const wbt = model.tankById.get('no-2-w-b-t-p');
  const rec = {
    format: FORMAT,
    version: 1,
    name: 'Overfilled',
    tanks: {
      'no-2-c-o-t-p': { volume: cot.capacity, sg: 0.85, fsm: 123 },
      'no-2-w-b-t-p': { volume: wbt.capacity, sg: 1.025 },
      'no-such-tank': { volume: 10, sg: 1 },
      'slop-tank-p': { volume: 'lots', sg: 1 },
    },
    constants: [{ name: 'Stores', weight: 200, lcg: -100, vcg: 15 }, { name: 'bad' }],
  };
  const r = restore(model, rec);
  near(r.tanks['no-2-c-o-t-p'].volume, 0.98 * cot.capacity, 1e-9);
  assert.equal(r.tanks['no-2-c-o-t-p'].fsm, undefined, 'a capped tank loses its printed FSM');
  near(r.tanks['no-2-w-b-t-p'].volume, wbt.capacity, 1e-9);
  assert.equal(r.capped, 1);
  assert.deepEqual(r.dropped.sort(), ['no-such-tank', 'slop-tank-p']);
  assert.equal(r.constants.length, 1);
  assert.equal(r.constants[0].tcg, 0);
  for (const bad of [null, {}, { format: FORMAT, version: 2, tanks: {} }, { format: 'x', version: 1, tanks: {} }]) {
    assert.throws(() => restore(model, bad), /Not a Stability 3D loading condition/);
  }
});

test('persist: booklet volumes over the cap load as printed only while they match the booklet', () => {
  // The emergency-ballast condition fills NO.4 cargo tanks to 100 %; a lube tank reads 101 %.
  const store = loadedStore('typical-10');
  const snap = snapshot(store.state, 'Emergency ballast');
  const same = restore(model, snap, conditions);
  assert.equal(same.capped, 0);
  near(same.tanks['no-4-c-o-t-p'].volume, snap.tanks['no-4-c-o-t-p'].volume, 1e-9);
  const orphan = restore(model, { ...snap, presetId: null }, conditions);
  assert.ok(orphan.capped >= 2, 'without the booklet condition the cap applies');
  const s2 = createStore(model, conditions);
  s2.loadRecord(same);
  near(s2.fillOf('no-4-c-o-t-p'), store.fillOf('no-4-c-o-t-p'), 1e-9);
  s2.loadRecord({ ...same, presetId: null });
  near(s2.fillOf('no-4-c-o-t-p'), 98, 1e-9);
});

test('persist: store.loadRecord and setTankVolume cap cargo at 98 %', () => {
  const store = createStore(model, conditions);
  const cot = model.tankById.get('no-4-c-o-t-s');
  store.loadRecord({ presetId: null, tanks: { 'no-4-c-o-t-s': { volume: cot.capacity, sg: 0.9, fsm: 5 } }, constants: [], fsmMode: 'max' });
  near(store.fillOf('no-4-c-o-t-s'), 98, 1e-9);
  assert.equal(store.state.tanks['no-4-c-o-t-s'].fsm, undefined);
  assert.equal(store.state.fsmMode, 'max');
  store.setTankVolume('no-4-c-o-t-s', cot.capacity * 2, 0.8123);
  near(store.fillOf('no-4-c-o-t-s'), 98, 1e-9);
  assert.equal(store.state.tanks['no-4-c-o-t-s'].sg, 0.8123);
  store.setTankVolume('no-4-c-o-t-s', 1000, 0);
  near(store.state.tanks['no-4-c-o-t-s'].volume, 1000, 1e-9);
  assert.equal(store.state.tanks['no-4-c-o-t-s'].sg, 0.8123, 'density kept when none is given');
  store.setTankVolume('no-4-c-o-t-s', -5, 0.9);
  near(store.state.tanks['no-4-c-o-t-s'].volume, 1000, 1e-9, 'negative volume ignored');
});

test('persist: saved list in storage — newest first, same name replaces, delete, damaged store', () => {
  const storage = memoryStorage();
  assert.deepEqual(listSaved(storage), []);
  const store = loadedStore();
  saveRecord(storage, snapshot(store.state, 'A', '2026-12-01T00:00:00Z'));
  saveRecord(storage, snapshot(store.state, 'B', '2026-12-03T00:00:00Z'));
  saveRecord(storage, snapshot(store.state, 'A', '2026-12-04T00:00:00Z'));
  assert.deepEqual(
    listSaved(storage).map((r) => r.name),
    ['A', 'B'],
  );
  deleteRecord(storage, 'A');
  assert.deepEqual(
    listSaved(storage).map((r) => r.name),
    ['B'],
  );
  storage.setItem(STORAGE_KEY, '{not json');
  assert.deepEqual(listSaved(storage), []);
});

test('persist: share code round trip (fills to 0.01 %, densities, constants, unicode name)', () => {
  const store = loadedStore('typical-20');
  const snap = snapshot(store.state, 'Çıkış – yük ✓');
  const code = encodeShare(model, snap);
  assert.match(code, /^[A-Za-z0-9_-]+$/, 'URL-safe');
  const back = decodeShare(model, code);
  assert.equal(back.name, 'Çıkış – yük ✓');
  assert.equal(back.presetId, 'typical-20');
  for (const [id, t] of Object.entries(snap.tanks)) {
    const cap = model.tankById.get(id).capacity;
    near(back.tanks[id].volume, t.volume, cap * 0.00005 + 1e-9, id);
    near(back.tanks[id].sg, t.sg, 0.00005, id);
  }
  assert.equal(back.constants.length, snap.constants.length);
  const r = restore(model, back, conditions);
  assert.equal(r.capped, 0);
  for (const [id, t] of Object.entries(store.state.tanks)) if (r.tanks[id]) assert.equal(r.tanks[id].fsm, t.fsm, `${id} printed FSM`);
  assert.throws(() => decodeShare(model, '%%%'), /Damaged share link/);
  assert.throws(() => decodeShare(model, btoa('{"v":2}')), /Damaged share link/);
});

test('persist: sequence steps are kept in order; a damaged store reads as empty', () => {
  const storage = memoryStorage();
  assert.deepEqual(listSequence(storage), []);
  const store = loadedStore('typical-04');
  const a = snapshot(store.state, 'Ballast');
  const b = snapshot({ presetId: 'typical-13', ...store.presetCondition('typical-13'), fsmMode: 'actual' }, 'Loaded');
  saveSequence(storage, [a, b]);
  assert.deepEqual(
    listSequence(storage).map((r) => r.name),
    ['Ballast', 'Loaded'],
  );
  assert.equal(listSequence(storage)[1].presetId, 'typical-13');
  storage.setItem(SEQUENCE_KEY, 'nope');
  assert.deepEqual(listSequence(storage), []);
  assert.deepEqual(listSequence(null), []);
  assert.equal(store.presetCondition('no-such'), null);
});

test('report: lists every loaded tank, the criteria and the strength verdict', () => {
  const store = loadedStore('typical-13');
  const r = compute(model, store.condition());
  const html = reportHtml(model, r, { name: 'Full <load>', limits: 'sea', version: '0.3.0', date: new Date('2026-12-05T10:00:00Z') });
  assert.match(html, /Full &lt;load&gt;/, 'name escaped');
  assert.match(html, /2026-12-05 10:00 UTC/);
  assert.match(html, /Educational use only/);
  const tanks = r.loaded.items.filter((i) => i.kind === 'tank' && i.weight > 0);
  assert.equal((html.match(/<tr><th scope="row">No\. \d cargo oil tank/g) ?? []).length, tanks.filter((i) => /^NO\.\d C\.O\.T/.test(i.name)).length);
  for (const c of r.stability.criteria) assert.ok(html.includes(c.label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')), c.label);
  const w = worstStrength(r.strength.points, 'sea');
  assert.equal(w.bmPct, Math.max(...r.strength.points.map((p) => p.bmPctSea)));
  assert.ok(html.includes(`${Math.round(w.bmPct)} %`));
  assert.ok(!/https?:\/\//.test(reportHtml(model, r)), 'no absolute URL unless given');
});

test('notes: the tool topics exist and every help id in the tools view resolves', () => {
  for (const id of ['draft-survey', 'ullage', 'sequence', 'weather', 'kn-booklet', 'save']) assert.ok(topicById(id), id);
  assert.equal(new Set(TOPICS.map((t) => t.id)).size, TOPICS.length, 'unique ids');
});

test('store: density parser and setTankSg reject out-of-range, zero, negative, blank and non-numeric inputs', () => {
  for (const ok of ['0.6', '0.887', '1.025', '1.6', '0,92']) {
    assert.equal(parseTankSg(ok).ok, true, ok);
  }
  for (const bad of ['2.5', '0.5', '0', '-1', '', '   ', 'abc', NaN, null]) {
    const r = parseTankSg(bad);
    assert.equal(r.ok, false, String(bad));
    assert.ok(r.reason.length > 0);
  }
  const store = loadedStore('typical-16');
  const beforeSg = store.state.tanks['no-1-c-o-t-p'].sg;
  const beforeVol = store.state.tanks['no-1-c-o-t-p'].volume;
  for (const bad of [2.5, 0.5, 0, -1, NaN, Infinity]) {
    assert.equal(store.setTankSg('no-1-c-o-t-p', bad), false, String(bad));
    assert.equal(store.state.tanks['no-1-c-o-t-p'].sg, beforeSg);
    assert.equal(store.state.tanks['no-1-c-o-t-p'].volume, beforeVol);
  }
  assert.equal(store.setTankSg('no-1-c-o-t-p', 0.91), true);
  assert.equal(store.state.tanks['no-1-c-o-t-p'].sg, 0.91);
});

test('store: emptying and refilling a cargo tank preserves its density', () => {
  const store = loadedStore('typical-16');
  near(store.state.tanks['no-2-c-o-t-p'].sg, 0.887, 1e-9);
  store.setTankFill('no-2-c-o-t-p', 0);
  assert.equal(store.state.tanks['no-2-c-o-t-p'].volume, 0);
  near(store.state.tanks['no-2-c-o-t-p'].sg, 0.887, 1e-9);
  store.setTankFill('no-2-c-o-t-p', 98);
  near(store.state.tanks['no-2-c-o-t-p'].sg, 0.887, 1e-9, 'density kept after empty and refill');
  // Group fill 0 % → 98 % also preserves the cargo density.
  store.setGroupFill('cargo', 0);
  store.setGroupFill('cargo', 98);
  near(store.state.tanks['no-3-c-o-t-p'].sg, 0.887, 1e-9, 'group empty and refill keeps density');
});

test('store & persist: matchesBooklet survives Max FSM toggle and unedited booklet share round trip', () => {
  const store = loadedStore('typical-13');
  assert.equal(matchesBooklet(model, conditions, store.state), true);
  store.set('fsmMode', 'max');
  assert.equal(matchesBooklet(model, conditions, store.state), false);
  store.set('fsmMode', 'actual');
  assert.equal(matchesBooklet(model, conditions, store.state), true);

  for (const id of ['typical-13', 'typical-10']) {
    const src = loadedStore(id);
    const rec = decodeShare(model, encodeShare(model, snapshot(src.state, id)));
    const rx = createStore(model, conditions);
    rx.loadRecord(restore(model, rec, conditions, SCENARIOS.map((s) => s.id)));
    assert.equal(matchesBooklet(model, conditions, rx.state), true, `${id} matches booklet after share`);
  }
  store.setTankFill('no-1-c-o-t-p', 50);
  assert.equal(matchesBooklet(model, conditions, store.state), false);
});

test('persist: working draft saves, loads and clears cleanly', () => {
  const storage = memoryStorage();
  assert.equal(loadCurrent(storage), null);
  const store = loadedStore('typical-13');
  store.setTankFill('no-1-c-o-t-p', 0);
  saveCurrent(storage, snapshot(store.state, 'Draft'));
  const loaded = loadCurrent(storage);
  assert.equal(loaded.name, 'Draft');
  clearCurrent(storage);
  assert.equal(loadCurrent(storage), null);
  storage.setItem(CURRENT_KEY, '{broken');
  assert.equal(loadCurrent(storage), null);
});

test('persist: unedited scenarios and quiz loadings round-trip via share link with zero capped tanks and matching displacement', () => {
  const scenarioIds = SCENARIOS.map((s) => s.id);
  for (const s of SCENARIOS) {
    const store = createStore(model, conditions);
    store.loadScenario(buildScenario(model, conditions, s.id));
    const before = compute(model, store.condition());
    const code = encodeShare(model, snapshot(store.state, s.label));
    const r = restore(model, decodeShare(model, code), conditions, scenarioIds);
    assert.equal(r.capped, 0, `${s.id} must not report capped tanks`);
    assert.equal(r.name, s.label);
    const rx = createStore(model, conditions);
    rx.loadRecord(r);
    const after = compute(model, rx.condition());
    near(after.float.displacement, before.float.displacement, 0.1, `${s.id} displacement`);
  }

  for (const seed of [1, 42, 12345]) {
    const q = makeQuestion(model, conditions, seed);
    const store = createStore(model, conditions);
    store.loadScenario({ id: 'quiz', name: 'Quiz loading', tanks: q.condition.tanks, constants: q.condition.constants });
    const before = compute(model, store.condition());
    const code = encodeShare(model, snapshot(store.state, store.state.recordName));
    const r = restore(model, decodeShare(model, code), conditions, scenarioIds);
    assert.equal(r.capped, 0, `quiz seed ${seed} must not report capped tanks`);
    assert.equal(r.name, 'Quiz loading');
    const rx = createStore(model, conditions);
    rx.loadRecord(r);
    const after = compute(model, rx.condition());
    near(after.float.displacement, before.float.displacement, 0.1, `quiz seed ${seed} displacement`);
  }
});
