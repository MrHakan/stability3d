// Draft survey: draft-mark readings → drafts at the perpendiculars → displacement (booklet 6.8 and 7.1).
// Draft marks read extreme drafts (from the underside of the keel); the hydrostatic tables are moulded.

import { bilinear, lerp } from './interp.js';

/**
 * Draft-mark positions (booklet 6.8.1). The forward marks stand 3.75 m aft of the FP and the
 * midship marks at midship. Two sets of aft marks: case 2 (aft readings 2–15.8 m) 12.75 m forward
 * of the AP, 247.50 m from the forward marks; case 1 (15.2–19 m) at the AP, 260.25 m from them.
 */
export const DRAFT_MARKS = {
  fwdToFP: 3.75,
  midToMidship: 0,
  cases: {
    1: { aftToAP: 0, between: 260.25, range: [15.2, 19] },
    2: { aftToAP: 12.75, between: 247.5, range: [2, 15.8] },
  },
};

/** Aft-mark case for a mean aft reading: case 1 only once the aft reading reaches 15.8 m. */
export function markCase(aftReading) {
  return aftReading >= DRAFT_MARKS.cases[2].range[1] ? 1 : 2;
}

const mean = (p, s) => (p + s) / 2;

/**
 * Mark readings (extreme drafts) → drafts at AP, midship and FP (booklet 6.8: Dda, Ddm, Ddf).
 * Apparent trim is aft − fwd at the marks (positive by the stern), as in the booklet's own survey.
 */
export function perpendicularDrafts(marks, caseNo = markCase(marks.aft)) {
  const c = DRAFT_MARKS.cases[caseNo];
  if (!c) throw new Error(`Unknown draft-mark case: ${caseNo}`);
  const apparentTrim = marks.aft - marks.fwd;
  const slope = apparentTrim / c.between; // draft change per metre going aft
  const corr = {
    aft: slope * c.aftToAP,
    mid: slope * DRAFT_MARKS.midToMidship,
    fwd: -slope * DRAFT_MARKS.fwdToFP,
  };
  return {
    caseNo,
    between: c.between,
    apparentTrim,
    corr,
    aft: marks.aft + corr.aft,
    mid: marks.mid + corr.mid,
    fwd: marks.fwd + corr.fwd,
  };
}

/**
 * Full survey following the booklet's table of displacement calculation (7.1).
 * readings: { fwdP, fwdS, midP, midS, aftP, aftS } extreme drafts in m; density in t/m³;
 * caseNo: 1, 2 or omitted for automatic choice.
 *
 * Trim (⑥) uses the app convention: fwd − aft, negative by the stern. Deflection (⑦) is the
 * booklet's ⓑ − ⑤ (+ sagging). ⑫ = 3·⑦·⑧·100/4 as the form prints it, on top of the 1-6-1 mean of
 * means ⑤ (which itself already weights the midship draft).
 * Two answers are given: the booklet's form (even-keel table, first trim correction ⑪ and ⑫), and
 * the trimmed hydrostatic table read directly at ⑤ and the trim — the way the yard's own deadweight
 * measurement was worked (its printed result agrees with the trimmed tables, not with ⑫).
 */
export function draftSurvey(model, readings, { density = model.rho, caseNo } = {}) {
  const h = model.hydro;
  const keel = h.keel;
  const L = model.lbp;
  const marks = {
    fwd: mean(readings.fwdP, readings.fwdS),
    mid: mean(readings.midP, readings.midS),
    aft: mean(readings.aftP, readings.aftS),
  };
  const perp = perpendicularDrafts(marks, caseNo ?? markCase(marks.aft));
  const a = perp.aft;
  const b = perp.mid;
  const c = perp.fwd;
  const meanOfMeans = (a + 6 * b + c) / 8; // ⑤ extreme
  const trim = c - a; // ⑥
  const deflection = b - meanOfMeans; // ⑦ (+ sagging, − hogging)
  const d = meanOfMeans - keel; // moulded draft for the tables
  const tpc = lerp(h.draft, h.tpc, d); // ⑧
  const lcf = lerp(h.draft, h.lcf, d); // ⑨
  const evenKeel = lerp(h.draft, h.disp, d); // ⑩
  const trimCorr = (trim * tpc * lcf * 100) / L; // ⑪
  const deflCorr = (3 * deflection * tpc * 100) / 4; // ⑫ as printed in 7.1
  const atStd = evenKeel + trimCorr + deflCorr; // ⑬
  const scale = density / model.rho;
  const trimmedStd = bilinear(h.draft, h.trims, h.tDisp, d, trim);
  const outside =
    d < h.draft[0] || d > h.draft[h.draft.length - 1] || trim < h.trims[0] || trim > h.trims[h.trims.length - 1];
  return {
    marks,
    perp,
    meanOfMeans,
    draftMoulded: d,
    trim,
    deflection,
    tpc,
    lcf,
    evenKeel,
    trimCorr,
    deflCorr,
    atStd,
    density,
    displacement: atStd * scale, // ⑮ booklet 7.1
    trimmed: {
      atStd: trimmedStd,
      displacement: trimmedStd * scale,
      lcb: bilinear(h.draft, h.trims, h.tLcb, d, trim),
    },
    outsideTables: outside,
  };
}

/** Deadweight and cargo from a survey displacement: Δ − lightship − deductibles (ballast, bunkers, stores…). */
export function surveyCargo(model, displacement, deductibles = 0) {
  const deadweight = displacement - model.lightship.weight;
  return { deadweight, deductibles, cargo: deadweight - deductibles };
}

/**
 * Mark readings a surveyor would see on the simulated ship (rigid hull, no hog or sag):
 * extreme drafts at the forward, midship and aft marks, the same on both sides.
 */
export function markReadings(model, float, caseNo) {
  const L = model.lbp;
  const at = (x) => float.draftMid + (float.trim * x) / L; // x from midship, forward positive
  const aftCase = (cn) => DRAFT_MARKS.cases[cn];
  const draftAt = (cn) => at(-L / 2 + aftCase(cn).aftToAP);
  const cn = caseNo ?? markCase(draftAt(2));
  const fwd = at(L / 2 - DRAFT_MARKS.fwdToFP);
  const mid = at(DRAFT_MARKS.midToMidship);
  const aft = draftAt(cn);
  return { caseNo: cn, fwdP: fwd, fwdS: fwd, midP: mid, midS: mid, aftP: aft, aftS: aft };
}
