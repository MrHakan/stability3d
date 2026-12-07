# Rules behind the simulator

A short guide to the rules and textbook methods the simulator teaches, with sources. Primary texts were read directly; anything marked *[unverified]* could not be checked against a source and is given as common practice. This is background for an educational tool, not a statement of class or flag requirements for any ship.

## How the simulator uses them

| Topic | In the simulator | Rule or method |
| --- | --- | --- |
| Intact stability | GoM with free surface, GZ from the booklet cross curves, six criteria | IMO 2008 IS Code Part A 2.2; MARPOL Annex I Reg. 27 for tankers |
| Minimum GoM | Booklet table per draft and trim | As printed in the booklet |
| Free surface | Actual moment for cargo and ballast, maximum for consumables, *Max FSM* option | IS Code Part B 3.1 and the booklet's tables |
| Still-water strength | SF and BM along the length, % of the booklet's permissible values at 15 check frames | Loading manual; IACS UR S1 |
| Wave (teaching method) | Static balance on a trochoid, λ = L, H = L/20, crest or trough amidships | Textbook standard calculation |
| Wave (rule method) | Still-water permissible plus UR S11 wave moment and shear | IACS UR S11 (see scope note) |

Not modelled: the weather criterion (IS Code 2.3), damage stability, torsion and dynamic wave loads.

## 1. Hull-girder wave loads: IACS UR S11

Current revision: Rev.10, December 2020 [1][2]. S11 applies to steel ships of L ≥ 90 m in unrestricted service [1].

**Scope note.** S11 "does not apply to CSR Bulk Carriers and Oil Tankers" [1]. A modern double-hull tanker of this size is built to the Common Structural Rules, which use their own formulas of the same shape (below). The simulator uses S11 to teach the method and always takes permissible still-water values from the loading manual.

**Sign convention.** Downward loads are positive and integrated forward from the aft end of L [1]. Ms(+) is hogging; Fs(+) acts downward on the aft face of an element and upward on its forward face (Fig. 1 of [1]).

```
Mw(+) = +190 · M · C · L² · B · Cb · 10⁻³          [kN·m]  hogging
Mw(−) = −110 · M · C · L² · B · (Cb + 0.7) · 10⁻³  [kN·m]  sagging
C = 10.75 − ((300 − L)/100)^1.5   for 90 ≤ L ≤ 300 m
C = 10.75                          for 300 ≤ L ≤ 350 m
C = 10.75 − ((L − 350)/150)^1.5   for 350 ≤ L ≤ 500 m
M (x/L from aft end of L): 0 at 0 → 1.0 at 0.4 → 1.0 at 0.65 → 0 at 1.0 (linear)

Fw(+) = +30 · F1 · C · L · B · (Cb + 0.7) · 10⁻²   [kN]
Fw(−) = −30 · F2 · C · L · B · (Cb + 0.7) · 10⁻²   [kN]
K = 190·Cb / (110·(Cb + 0.7))
F1: 0 at 0 → 0.92·K over 0.2–0.3 → 0.7 over 0.4–0.6 → 1.0 over 0.7–0.85 → 0 at 1.0
F2: 0 at 0 → 0.92   over 0.2–0.3 → 0.7 over 0.4–0.6 → K   over 0.7–0.85 → 0 at 1.0
```

The formulas and the M, F1 and F2 breakpoints come from the S11 text and Figs. 2–4 [1]; values between breakpoints are linear. S11 names the wave shear force Fw (CSR: Qwv).

**Definitions.** L is the rule length of UR S2: on the summer load waterline at the scantling draught, from the fore side of the stem to the after side of the rudder post (or the rudder stock centre), not less than 96 % of the extreme waterline length and need not be greater than 97 % of it [3]. B is the greatest moulded breadth amidships at the scantling draught [1][3]. Cb is the moulded block coefficient at the scantling draught, not less than 0.6 [1][3]. The simulator takes L = LBP = 264 m, an approximation for teaching.

**Reference tanker** (L ≈ 264 m, B = 48 m, Cb ≈ 0.83): C ≈ 10.534; Mw(+) ≈ +5.56 × 10⁶ kN·m; Mw(−) ≈ −5.93 × 10⁶ kN·m; K ≈ 0.937; 30·C·L·B·(Cb + 0.7)·10⁻² ≈ 61,270 kN. Converted to t·m and t with g = 9.81 in one place in the code (`src/engine/units.js`).

**CSR (bulk carriers and oil tankers).** Pt 1 Ch 4 Sec 4 §3 keeps the same shape: Mwv-h = 0.19 · fnl-vh · fm · fp · Cw · L² · B · CB [kN·m] with fm equal to M above, and Qwv = 0.52 · fq · fp · Cw · L · B · CB [kN] where fq has plateaus of 0.92 (aft), 0.7 (midship) and 1.0 (forward) and the end plateaus carry the nonlinear factors — for example 1.0·fnl-vs forward for positive and 0.92·fnl-vs aft for negative shear (§3.2.1) [4]. For strength assessment fnl-vh = 1.0 and fp = fps [4]. fnl-vs = 0.58·(CB + 0.7)/CB ≥ 1.0, which reproduces S11's 110·(Cb + 0.7) *[unverified]*. CSR uses its own L and CB, and UR S1 applies in addition [3][9].

## 2. Intact stability

**IMO 2008 IS Code (MSC.267(85)), Part A 2.2** — all loading conditions, free surface included [5]:

- area under the GZ curve to 30° ≥ 0.055 m·rad; to 40° (or θf if smaller) ≥ 0.090 m·rad; between 30° and 40° (or θf) ≥ 0.030 m·rad;
- GZ ≥ 0.20 m at an angle of 30° or more;
- maximum GZ at an angle of at least 25°;
- initial GoM ≥ 0.15 m.

**Weather criterion, Part A 2.3** (not modelled) [5]: lw1 = P·A·Z / (1000·g·Δ) with P = 504 Pa, gust lever lw2 = 1.5·lw1; steady heel φ0 ≤ min(16°, 80 % of deck-edge immersion); roll to windward φ1 = 109 · k · X1 · X2 · √(r·s); area b ≥ area a with φ2 = min(φf, 50°, φc).

**MARPOL Annex I Reg. 27 (MEPC.117(52))** — oil tankers of 5,000 dwt and above delivered on or after 1 February 2002 [6]:

- the criteria must be met at any operating draught "under the worst possible conditions of cargo and ballast loading, consistent with good operational practice, including intermediate stages of liquid transfer operations"; "under all conditions the ballast tanks shall be assumed slack";
- in port: GoM ≥ 0.15 m; at sea: the 2.2 area and GZ criteria, maximum GZ "preferably exceeding 30° but not less than 25°", GoM ≥ 0.15 m;
- compliance is by design; operational procedures are accepted only for combination carriers.

Later amendments to Reg. 27 were not checked *[unverified]*. Reg. 28(6) requires an approved intact and damage stability instrument on oil tankers; the Administration may waive it in the cases listed in Reg. 3.6, for example when stability is verified remotely by an approved method [7].

## 3. Static balance on a trochoidal wave

Sources: Rawson & Tupper, *Basic Ship Theory* Vol. 1, Ch. 6 "The ship girder" [10]; Barrass & Derrett, *Ship Stability for Masters and Mates*, Ch. 50–51 [11]. Only the tables of contents were checked; the steps below are the standard method *[unverified]*.

1. **Wave.** Trochoid with λ = L and H = L/20 (crest to trough): R = λ/2π, r = H/2, x = R·θ − r·sin θ, z = r·cos θ. Crest amidships for hogging, trough amidships for sagging.
2. **Stations.** 20–40 stations with Bonjean data (section area against local draught).
3. **Trial position.** For a trial mean draught and trim, the local waterline at each station is Tm + trim·(x − xref)/L + η(x). Integrate the section areas for buoyancy b(x), Δ = ρ·∫b and LCB.
4. **Balance.** Solve Δ − W = 0 and LCB − LCG = 0 with Newton or secant steps on (Tm, trim), seeded with TPC and MCTC.
5. **Strength curves.** q(x) = w(x) − b(x), SF(x) = ∫q dx from aft, BM(x) = ∫SF dx. The residuals at the forward end are the closure check. The wave part is BM_wave − BM_still.
6. **Limits.** Quasi-static: no ship motions and no Smith (orbital pressure) effect. H = L/20 is a convention, not a sea state.

Loading manuals give still-water SF and BM at class-approved read-out points against permissible values [9]. Seagoing and harbour limits and a "% of permissible" display are common practice *[unverified]*. Sign conventions differ between books and makers; the simulator labels hogging as positive, as the booklet does.

## 4. Free surface

FSM [t·m] = i_T [m⁴] · ρ [t/m³]; for a rectangular tank i_T = l·b³/12; GoM = GM − ΣFSM/Δ [11].

**IS Code Part B 3.1** [5]:

- free-surface effects apply below 98 % filling; a tank at 98 % or more is "nominally full" and needs no correction, except that for nominally full cargo tanks the initial GM is corrected with the 98 % surface inertia at 5° heel, while the GZ curve uses the actual liquid shifting moments;
- fixed-level tanks (cargo, ballast) use the actual filling;
- variable-level tanks (consumables, and cargo or ballast during transfers) use the maximum value attainable between the filling limits, or the filling level of each stage when transfer stages are calculated;
- for consumables at least one transverse pair or one centreline tank per liquid type is assumed slack, the worst one;
- small tanks with FSM/Δmin < 0.01 m at 30° may be ignored.

Booklets that tabulate an "actual" and a "maximum" moment per tank, or take consumables at 50 %, follow common practice rather than a Code rule *[unverified]*. For tankers, Reg. 27 also makes all ballast tanks slack [6].

## 5. What class-approved tanker loading computers show

**IACS UR L5** [8]: deadweight and lightship data; trim; draughts at the marks and perpendiculars; Δ, VCG, LCG, TCG; downflooding angle and opening; a criteria table (limit, attained, pass/fail); a clear warning when trim, draught, density, filling or heel limits are exceeded. Because Reg. 28(6) also requires damage stability, a tanker needs a Type 2 or Type 3 instrument [7][8]. The annex lists the inputs (hydrostatics, KN, compartment data with FSM) and tolerances: FSM ±2 %; draughts and GMt ±1 % or 5 cm; GZ ±5 % or 5 cm.

**IACS UR S1** [9]: SF and BM at read-out points against approved limits; Category I ships of 100 m and over need an approved loading instrument.

The simulator shows several of these items for teaching but is **not** a loading instrument in this sense.

## 6. Summer load line check

The results panel compares the condition with the summer load line: the mid (extreme) draft against the booklet's summer draft, 17.019 m, and the displacement against the displacement the booklet's hydrostatic table gives at that draft (read at 17.000 m moulded, 182,538 t). The summer draft itself comes from the freeboard assigned under the International Convention on Load Lines, 1966 [12]; the simulator takes it from the booklet's ship data and does not compute a freeboard.

- **Allowance:** a draft up to 0.005 m and a displacement up to 1 t over the limit still pass. This is a simulator rounding allowance (the equilibrium solver and the table read agree to about this), not a rule figure, and the panel says so.
- **Limits:** the ship is taken upright in sea water (1.025 t/m³) in the summer zone. A list (for example the *One side only* scenario) is not taken into account, nor are the other load lines (tropical, winter, fresh water) or the dock water allowance.
- In wave mode the check uses the still-water draft, labelled as such.

## Sources

1. [IACS UR S11, Longitudinal Strength Standard, Rev.10 (Dec 2020)](https://iacs.s3.af-south-1.amazonaws.com/wp-content/uploads/2022/05/18115332/ur-s11rev10.pdf)
2. [IACS Unified Requirements, S series (current revisions)](https://iacs.org.uk/resolutions/unified-requirements/ur-s)
3. [IACS UR S2 Rev.2 (Jun 2019), Definition of ship's length L and block coefficient Cb (member-society reproduction)](https://turkloydu.org/pdf-files/iacs-karar-ve-csr-degisimleri/iacs-es-gereklilikleri/UR_S2_Rev2_TR_EN.pdf)
4. [IACS CSR BC & OT (Jan 2019), Pt 1 Ch 4 Sec 4 §3, Dynamic hull girder loads (rules mirror)](https://imorules.com/GUID-96FD2E82-26B5-4A39-89D5-D4E0F6D47320.html)
5. [IMO Res. MSC.267(85), International Code on Intact Stability, 2008](https://wwwcdn.imo.org/localresources/en/KnowledgeCentre/IndexofIMOResolutions/MSCResolutions/MSC.267%2885%29.pdf)
6. [IMO Res. MEPC.117(52), revised MARPOL Annex I (Reg. 27)](https://wwwcdn.imo.org/localresources/en/KnowledgeCentre/IndexofIMOResolutions/MEPCDocuments/MEPC.117%2852%29.pdf)
7. [IMO Res. MEPC.248(66), MARPOL Annex I Reg. 28(6), stability instrument](https://wwwcdn.imo.org/localresources/en/KnowledgeCentre/IndexofIMOResolutions/MEPCDocuments/MEPC.248%2866%29.pdf)
8. [IACS UR L5 Rev.4 (Jun 2020), Onboard computers for stability calculations](https://iacs.s3.af-south-1.amazonaws.com/wp-content/uploads/2022/02/17101147/ur-l5rev4.pdf)
9. [IACS UR S1 Rev.7, Requirements for loading conditions, loading manuals and loading instruments (member-society reproduction, Jan 2024)](https://turkloydu.org/pdf-files/turk-loydu-kurallari/Requirements/TL-R-S-JAN%202024.pdf)
10. [Rawson & Tupper, *Basic Ship Theory*, 5th ed., contents](https://sciencedirect.com/science/article/pii/B9780750653985X50006)
11. [Barrass & Derrett, *Ship Stability for Masters and Mates*, 6th ed., publisher preview](https://api.pageplace.de/preview/DT0400.9780080460086_A23515868/preview-9780080460086_A23515868.pdf)
12. [IMO, International Convention on Load Lines, 1966](https://www.imo.org/en/About/Conventions/Pages/International-Convention-on-Load-Lines.aspx)
