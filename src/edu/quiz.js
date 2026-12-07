// Quiz questions generated from random loadings and answered by the engine itself. No DOM.

import { compute } from '../engine/index.js';
import { evenKeelDraft } from '../engine/hydrostatics.js';
import { lerp } from '../engine/interp.js';
import { scenarioBase } from './scenarios.js';

/** Small seeded PRNG so a question can be reproduced from its seed. */
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const pick = (r, list) => list[Math.floor(r() * list.length)];

/** A random but plausible loading pattern. */
function randomLoading(model, conditions, r) {
  const b = scenarioBase(model, conditions);
  const pattern = pick(r, ['middle', 'ends', 'even', 'aft', 'fwd', 'side']);
  const weight = (n) => {
    switch (pattern) {
      case 'middle': return n >= 3 && n <= 5 ? 1 : 0.1;
      case 'ends': return n === 1 || n === 6 ? 1 : 0.15;
      case 'aft': return n >= 4 ? 1 : 0.2;
      case 'fwd': return n <= 3 ? 1 : 0.2;
      default: return 0.75;
    }
  };
  // Round to UI precision (0.001 SG, 0.1 % fill) so share links round-trip with identical displacement.
  const sg = Math.round((0.8 + r() * 0.15) * 1000) / 1000;
  for (let n = 1; n <= 6; n += 1) {
    for (const side of ['p', 's']) {
      const t = model.tankById.get(`no-${n}-c-o-t-${side}`);
      let f = Math.min(0.98, weight(n) * (0.7 + r() * 0.3));
      if (pattern === 'side' && side === 's') f = r() * 0.2;
      f = Math.min(0.98, Math.round(f * 1000) / 1000);
      b.tanks[t.id] = { volume: f * t.capacity, sg };
    }
  }
  if (pattern === 'ends' || pattern === 'fwd') {
    const f = Math.round(r() * 1000) / 1000;
    b.tanks['f-p-t-c'] = { volume: model.tankById.get('f-p-t-c').capacity * f, sg: 1.025 };
  }
  return { pattern, condition: { tanks: b.tanks, constants: b.constants } };
}

const QUESTION_TYPES = ['hogsag', 'trim', 'hogsag', 'wave', 'list'];

/**
 * Build one question.
 * @returns {{ seed, prompt, options: string[], answer: number, explain: string, condition, topic }}
 */
export function makeQuestion(model, conditions, seed = Math.floor(Math.random() * 1e9)) {
  const r = rng(seed);
  let { pattern, condition } = randomLoading(model, conditions, r);
  let type = pick(r, QUESTION_TYPES);
  if (type === 'list' && pattern !== 'side') type = 'trim';
  const res = compute(model, condition);
  const mid = res.strength.points.reduce((a, p) => (Math.abs(p.x) < Math.abs(a.x) ? p : a));
  const dwt = res.float.deadweight;
  const lead = `The ship carries ${Math.round(dwt).toLocaleString('en-GB')} t deadweight with the cargo shown in the tank plan.`;
  switch (type) {
    case 'trim': {
      const byStern = res.float.trim < 0;
      // Compare LCG with the LCB the ship would have on an even keel; at the final trim they coincide.
      const lcb0 = lerp(model.hydro.draft, model.hydro.lcb, evenKeelDraft(model, res.float.displacement));
      return {
        seed, condition, topic: 'hydrostatics',
        prompt: `${lead} Does she trim by the head or by the stern?`,
        options: ['By the head', 'By the stern'],
        answer: byStern ? 1 : 0,
        explain: `LCG ${res.float.lcg.toFixed(2)} m against the even-keel LCB ${lcb0.toFixed(2)} m: G lies ${byStern ? 'aft' : 'forward'} of B, so she trims until B moves under G — ${Math.abs(res.float.trim).toFixed(2)} m by the ${byStern ? 'stern' : 'head'}.`,
      };
    }
    case 'list': {
      const stbd = res.list > 0;
      return {
        seed, condition, topic: 'stability',
        prompt: `${lead} Port and starboard tanks are loaded differently. To which side does she list?`,
        options: ['Port', 'Starboard', 'Upright'],
        answer: Math.abs(res.list) < 0.2 ? 2 : stbd ? 1 : 0,
        explain: `TCG ${res.loaded.tcg.toFixed(3)} m with GoM ${res.stability.gom.toFixed(2)} m gives a list of ${Math.abs(res.list ?? 0).toFixed(1)}° to ${stbd ? 'starboard' : 'port'} — where the righting lever KN − KGo·sin θ − TCG·cos θ returns to zero (about tan θ = TCG / GoM for small angles).`,
      };
    }
    case 'wave': {
      const hog = compute(model, condition, { wave: 'hog' });
      const sag = compute(model, condition, { wave: 'sag' });
      // Largest absolute moment anywhere along the length in each case.
      const absMax = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      const mh = absMax(hog.wave.bm);
      const ms = absMax(sag.wave.bm);
      const worse = mh > ms ? 0 : 1;
      return {
        seed, condition, topic: 'waves',
        prompt: `${lead} A ship-length wave is coming. Which puts the larger bending moment on the hull?`,
        options: ['Crest amidships (hogging)', 'Trough amidships (sagging)'],
        answer: worse,
        explain: `Largest bending moment with the crest amidships: ${Math.round(mh).toLocaleString('en-GB')} t·m; with the trough amidships: ${Math.round(ms).toLocaleString('en-GB')} t·m. A crest adds hogging and a trough adds sagging, so the wave that adds to the still-water moment (here ${mid.bm >= 0 ? 'hogging' : 'sagging'} amidships) usually governs.`,
      };
    }
    default: {
      const hogging = mid.bm >= 0;
      return {
        seed, condition, topic: 'strength',
        prompt: `${lead} In still water, is the hull girder hogging or sagging amidships?`,
        options: ['Hogging', 'Sagging'],
        answer: hogging ? 0 : 1,
        explain: `Bending moment at Fr ${mid.frame} is ${Math.round(mid.bm).toLocaleString('en-GB')} t·m (${hogging ? 'positive = hogging' : 'negative = sagging'}). ${hogging ? 'Typically weight is concentrated toward the ends relative to buoyancy.' : 'Typically weight is concentrated amidships relative to buoyancy.'}`,
      };
    }
  }
}
