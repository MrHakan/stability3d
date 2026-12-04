// Free-trim floating position from the booklet's trimmed hydrostatic tables.
// Drafts in the tables are moulded, at midship; trim = dF − dA (negative by the stern).

import { bilinear, lerp } from './interp.js';

const dispAt = (h, d, t) => bilinear(h.draft, h.trims, h.tDisp, d, t);
const lcbAt = (h, d, t) => bilinear(h.draft, h.trims, h.tLcb, d, t);
const kmtAt = (h, d, t) => bilinear(h.draft, h.trims, h.tKmt, d, t);

/** Even-keel moulded draft for a displacement. */
export function evenKeelDraft(model, W) {
  const h = model.hydro;
  return lerp(h.disp, h.draft, W);
}

/**
 * Solve D(d, t) = W and LCB(d, t) = LCG for moulded mean draft d and trim t.
 * Returns the floating position plus derived hydrostatic particulars.
 */
export function equilibrium(model, W, LCG) {
  const h = model.hydro;
  const L = model.lbp;
  let d = evenKeelDraft(model, W);
  const mtc0 = lerp(h.draft, h.mtc, d);
  const lcb0 = lerp(h.draft, h.lcb, d);
  let t = (W * (LCG - lcb0)) / (100 * mtc0);
  let converged = false;
  let iterations = 0;
  const ed = 1e-3;
  const et = 1e-3;
  for (; iterations < 40; iterations += 1) {
    const D = dispAt(h, d, t);
    const B = lcbAt(h, d, t);
    const f1 = D - W;
    const f2 = B - LCG;
    if (Math.abs(f1) < 1e-3 && Math.abs(f2) < 1e-6) {
      converged = true;
      break;
    }
    const dDd = (dispAt(h, d + ed, t) - dispAt(h, d - ed, t)) / (2 * ed);
    const dDt = (dispAt(h, d, t + et) - dispAt(h, d, t - et)) / (2 * et);
    const dBd = (lcbAt(h, d + ed, t) - lcbAt(h, d - ed, t)) / (2 * ed);
    const dBt = (lcbAt(h, d, t + et) - lcbAt(h, d, t - et)) / (2 * et);
    const det = dDd * dBt - dDt * dBd;
    let sd = (f1 * dBt - f2 * dDt) / det;
    let st = (dDd * f2 - dBd * f1) / det;
    // Damp very large steps (light conditions far outside the trim range).
    const scale = Math.max(1, Math.abs(st) / 2, Math.abs(sd) / 2);
    sd /= scale;
    st /= scale;
    d -= sd;
    t -= st;
  }
  // Derived particulars at the floating position.
  const dDd = (dispAt(h, d + ed, t) - dispAt(h, d - ed, t)) / (2 * ed);
  const dDt = (dispAt(h, d, t + et) - dispAt(h, d, t - et)) / (2 * et);
  const dBd = (lcbAt(h, d + ed, t) - lcbAt(h, d - ed, t)) / (2 * ed);
  const dBt = (lcbAt(h, d, t + et) - lcbAt(h, d, t - et)) / (2 * et);
  const sink = -dDt / dDd; // change of mean draft per metre of trim at constant displacement
  const lcf = -L * sink; // pivot point of the waterline
  const mtc = (W * (dBt + dBd * sink)) / 100;
  const tpc = dDd / 100;
  const keel = h.keel;
  const draftMoulded = d;
  const draftMid = d + keel; // extreme (keel) draft at midship, as printed in the booklet's conditions
  const draftFwd = draftMid + t / 2;
  const draftAft = draftMid - t / 2;
  return {
    converged,
    iterations,
    draftMoulded,
    draftMid,
    draftFwd,
    draftAft,
    trim: t,
    lcb: lcbAt(h, d, t),
    kmt: kmtAt(h, d, t),
    lcf,
    mtc,
    tpc,
    trimOutsideTables: t < h.trims[0] || t > h.trims[h.trims.length - 1],
    // Draft beyond the tabulated range, or a perpendicular draft below the keel: extrapolated.
    draftOutsideTables: d < h.draft[0] || d > h.draft[h.draft.length - 1] || draftFwd < 0 || draftAft < 0,
  };
}

/** Draft (moulded) at a longitudinal position x (from midship) for a floating position. */
export function draftAtX(model, float, x) {
  return float.draftMoulded + (float.trim * x) / model.lbp;
}

/** Propeller immersion I/D in % (booklet 6.7). trim negative by the stern. */
export function propellerImmersion(model, float) {
  const p = model.propeller;
  const daTip = float.draftAft + (float.trim * p.tipFromAP) / model.lbp;
  return ((daTip - (p.shaftAboveBL - p.diameter / 2)) / p.diameter) * 100;
}
