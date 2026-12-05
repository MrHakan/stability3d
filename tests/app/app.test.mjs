// Unit tests for the DOM-free application modules: scenarios, sentences, quiz, geometry, labels, store.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildModel, compute } from '../../src/engine/index.js';
import { presetFromBooklet } from '../../src/engine/presets.js';
import { presetLabel } from '../../src/app/labels.js';
import { createStore, defaultSgFor, maxFillFor } from '../../src/app/store.js';
import { siteFiles } from '../../tools/site.mjs';
import { existsSync } from 'node:fs';
import { SCENARIOS, buildScenario } from '../../src/edu/scenarios.js';
import { describe } from '../../src/edu/sentences.js';
import { makeQuestion, rng } from '../../src/edu/quiz.js';
import { TOPICS, topicById } from '../../src/edu/notes.js';
import { deckOutline, deflection, hullSections, tankBoxes } from '../../src/scene/geometry.js';
import { loadConditions, loadData } from '../engine/load-data.mjs';

const model = buildModel(loadData());
const conditions = loadConditions();
const run = (id, opts) => compute(model, buildScenario(model, conditions, id), opts);
const midBm = (r) => r.strength.points.find((p) => p.frame === 68).bm;

test('scenarios: every scenario builds a valid condition', () => {
  for (const s of SCENARIOS) {
    const c = buildScenario(model, conditions, s.id);
    assert.ok(Object.keys(c.tanks).length > 0, s.id);
    for (const id of Object.keys(c.tanks)) assert.ok(model.tankById.has(id), `${s.id}: unknown tank ${id}`);
    const r = compute(model, c);
    assert.ok(Number.isFinite(r.stability.gom) && r.float.converged, s.id);
  }
});

test('scenarios: each loading mistake shows the effect it teaches', () => {
  assert.ok(midBm(run('scn-sag')) < 0, 'cargo amidships sags');
  assert.ok(midBm(run('scn-hog')) > 0, 'cargo at the ends hogs');
  assert.ok(Math.abs(run('scn-list').list) > 2, 'one side only lists');
  const slack = run('scn-slack');
  assert.ok(slack.stability.ggo > 0.5, `slack tanks give a large GGo (${slack.stability.ggo})`);
  const fwd = run('scn-light-fwd');
  assert.equal(fwd.heavyWeather.ok, false, 'ballast aft only leaves the forward draft too small');
  assert.ok(fwd.float.trim < 0, 'trimmed by the stern');
});

test('scenarios: every lesson stays inside the booklet tables (no extrapolated verdicts)', () => {
  for (const s of SCENARIOS) assert.deepEqual(run(s.id).warnings, [], s.id);
});

test('sentences: describe sagging and hogging correctly', () => {
  const sag = describe(run('scn-sag')).find((s) => s.topic === 'strength');
  assert.match(sag.text, /sagging/);
  const hog = describe(run('scn-hog')).find((s) => s.topic === 'strength');
  assert.match(hog.text, /hogging/);
  const list = describe(run('scn-list'));
  assert.ok(list.some((s) => /lists .* to (port|starboard)/.test(s.text)));
  const levels = new Set(describe(run('scn-slack')).map((s) => s.level));
  for (const l of levels) assert.ok(['ok', 'warn', 'err', 'info'].includes(l));
});

test('sentences: wave mode names the wave', () => {
  const rec = conditions.find((c) => c.id === 'typical-13');
  const r = compute(model, presetFromBooklet(model, rec), { wave: 'hog' });
  assert.match(describe(r)[0].text, /wave crest amidships/);
});

test('quiz: questions are reproducible from their seed and answered by the engine', () => {
  const a = makeQuestion(model, conditions, 12345);
  const b = makeQuestion(model, conditions, 12345);
  assert.equal(a.prompt, b.prompt);
  assert.equal(a.answer, b.answer);
  const kinds = new Set();
  for (let seed = 1; seed <= 40; seed += 1) {
    const q = makeQuestion(model, conditions, seed);
    assert.ok(q.answer >= 0 && q.answer < q.options.length, `seed ${seed}`);
    assert.ok(q.explain.length > 20);
    assert.ok(topicById(q.topic), `topic ${q.topic}`);
    kinds.add(q.options.join('|'));
  }
  assert.ok(kinds.size >= 3, 'several question types appear');
});

test('quiz: rng is deterministic and in [0, 1)', () => {
  const r1 = rng(7);
  const r2 = rng(7);
  for (let i = 0; i < 100; i += 1) {
    const v = r1();
    assert.equal(v, r2());
    assert.ok(v >= 0 && v < 1);
  }
});

test('notes: every topic has a title and body; help ids used in the page exist', () => {
  for (const t of TOPICS) assert.ok(t.title && t.html.length > 100, t.id);
  for (const id of ['loading', 'hydrostatics', 'stability', 'strength', 'waves', 'free-surface']) assert.ok(topicById(id), id);
});

test('notes: educational-use statement is present', () => {
  assert.match(topicById('method').html, /not an operational decision tool/);
});

test('geometry: hull sections stay within half breadth and grow towards the deck', () => {
  const sec = hullSections(model);
  const B2 = model.breadth / 2;
  for (const h of sec.half) for (const v of h) assert.ok(v >= 0 && v <= B2 + 1e-9);
  const mid = sec.half[Math.floor(sec.half.length / 2)];
  assert.ok(mid[mid.length - 1] > B2 * 0.95, 'midship section is full breadth at the deck');
  const outline = deckOutline(model);
  assert.equal(outline.ys[outline.ys.length - 1], 0, 'stem closes');
});

test('geometry: tank boxes lie inside the hull envelope', () => {
  for (const t of model.tanks) {
    for (const b of tankBoxes(model, t)) {
      assert.ok(b.x1 > b.x0 && b.y1 > b.y0 && b.z1 > b.z0, t.id);
      assert.ok(b.x0 >= model.ends.aft - 1 && b.x1 <= model.ends.fwd + 1, `${t.id} x`);
      assert.ok(Math.abs(b.y0) <= model.breadth / 2 + 1e-9 && Math.abs(b.y1) <= model.breadth / 2 + 1e-9, `${t.id} y`);
    }
  }
});

test('geometry: deflection is zero at the perpendiculars and follows the BM sign', () => {
  const r = run('scn-hog');
  const xs = r.strength.x;
  const ap = model.stations[0].x;
  const fp = model.stations[model.stations.length - 1].x;
  const w = deflection(xs, r.strength.bm, ap, fp);
  const at = (x) => w[xs.findIndex((v) => v >= x)];
  assert.ok(Math.abs(at(ap)) < 1e-3 && Math.abs(at(fp)) < 1e-3);
  assert.ok(at(0) > 0, 'hogging lifts the middle relative to the ends');
  const s = run('scn-sag');
  assert.ok(deflection(xs, s.strength.bm, ap, fp)[xs.findIndex((v) => v >= 0)] < 0, 'sagging drops the middle');
});

test('labels: booklet titles become readable English labels', () => {
  assert.equal(presetLabel('NORMAL BALLAST DEP. COND.'), 'Normal ballast — departure');
  assert.equal(presetLabel('HOMO. FULL LOADED ARR.COND.(AT DESIGN)'), 'Homogeneous full loaded (design draft) — arrival');
  assert.equal(presetLabel('IMO BALLAST COND.'), 'IMO ballast');
  assert.match(presetLabel('SEG.1+2 LOADED HALF COND.'), /^Segregation 1\+2 loaded — half voyage$/);
  for (const c of conditions) assert.ok(presetLabel(c.title).length > 3, c.title);
});

test('store: cargo tanks are loaded to at most 98 %, other tanks to 100 %', () => {
  const store = createStore(model, conditions);
  assert.equal(maxFillFor(model.tankById.get('no-3-c-o-t-p')), 98);
  assert.equal(maxFillFor(model.tankById.get('slop-tank-p')), 98);
  assert.equal(maxFillFor(model.tankById.get('no-3-w-b-t-p')), 100);
  store.setTankFill('no-3-c-o-t-p', 100);
  assert.ok(Math.abs(store.fillOf('no-3-c-o-t-p') - 98) < 1e-9);
  store.setTankFill('slop-tank-s', 99.5);
  assert.ok(Math.abs(store.fillOf('slop-tank-s') - 98) < 1e-9);
  store.setTankFill('no-3-w-b-t-p', 100);
  assert.ok(Math.abs(store.fillOf('no-3-w-b-t-p') - 100) < 1e-9);
  store.setGroupFill('cargo', 100);
  for (const t of model.tanks.filter((x) => x.group === 'cargo')) assert.ok(Math.abs(store.fillOf(t.id) - 98) < 1e-9, t.id);
  store.setGroupFill('ballast', 100);
  for (const t of model.tanks.filter((x) => x.group === 'ballast')) assert.ok(Math.abs(store.fillOf(t.id) - 100) < 1e-9, t.id);
  // Booklet conditions load as printed: the emergency ballast cases press No.4 cargo tanks full of sea water.
  store.loadPreset('typical-10');
  assert.ok(store.fillOf('no-4-c-o-t-p') > 99.9);
  // Scenarios and quiz conditions stay within the cargo limit.
  for (const { id: sid } of SCENARIOS) {
    const scn = buildScenario(model, conditions, sid);
    for (const [id, e] of Object.entries(scn.tanks)) {
      const t = model.tankById.get(id);
      if (t.group === 'cargo') assert.ok((e.volume / t.capacity) * 100 <= 98 + 1e-9, `${sid} ${id}`);
    }
  }
});

test('store: editing tanks emits and keeps densities', () => {
  const store = createStore(model, conditions);
  let events = 0;
  store.on(() => {
    events += 1;
  });
  store.loadPreset('typical-04');
  const id = 'no-3-c-o-t-p';
  store.setTankFill(id, 50);
  assert.equal(store.state.tanks[id].sg, defaultSgFor(model.tankById.get(id)));
  assert.ok(Math.abs(store.fillOf(id) - 50) < 1e-9);
  store.setTankSg(id, 0.9);
  assert.equal(store.state.tanks[id].sg, 0.9);
  // A chosen density survives emptying and refilling the tank.
  store.setTankFill(id, 0);
  store.setTankFill(id, 60);
  assert.equal(store.state.tanks[id].sg, 0.9);
  store.setGroupFill('cargo', 98);
  assert.ok(Math.abs(store.fillOf('no-1-c-o-t-s') - 98) < 1e-9);
  store.emptyAll();
  assert.equal(store.fillOf(id), 0);
  assert.equal(events, 7);
  const r = compute(model, store.condition(), store.options());
  assert.ok(r.float.displacement > model.lightship.weight * 0.99);
});

test('site: the published file list is the precache list, all present, nothing else', () => {
  const files = siteFiles();
  assert.ok(files.includes('index.html') && files.includes('sw.js') && files.includes('src/app/main.js'));
  for (const f of files) {
    assert.ok(existsSync(new URL(`../../${f}`, import.meta.url)), `${f} missing`);
    assert.ok(!/^(raw|tests|tools|docs|\.github|node_modules)\//.test(f), `${f} must not be published`);
  }
});
