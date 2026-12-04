// The only place where rule-formula units are converted.
// The app works in t, m, t·m and t/m³ throughout; class rule formulas
// (IACS UR S11) are written in kN and kN·m.

/** Standard gravity used by IACS rule formulas, m/s². */
export const GRAVITY = 9.81;

/** kN·m → t·m */
export const kNmToTm = (value) => value / GRAVITY;

/** kN → t */
export const kNToT = (value) => value / GRAVITY;

export const DEG = Math.PI / 180;
