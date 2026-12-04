# Stability and Longitudinal Strength Simulator — Plan

## Aim and scope

A browser-based stability and longitudinal strength simulator driven by the booklet data of a real Suezmax tanker. The user fills tanks; the simulator immediately computes draft/trim, GM, GZ, SF and BM, shows the limits and visualises the result on a 3D ship.

**In scope:** hydrostatics, transverse stability (including free-surface correction), IMO intact criteria, still-water SF/BM, hogging and sagging in waves, permissible limits, 3D view, a teaching layer linked to course notes.

**Out of scope:** damage stability, torsion, dynamic wave loads (seakeeping), any claim to be a class-approved loading computer. The simulator is for education, not an operational decision tool.

## Sources

Calculations rest on the reference ship's trim and stability booklet; formulas and explanations on course notes and standard texts.

| Source | Used for |
| --- | --- |
| Trim & stability booklet of the reference tanker (≈540 pages, including longitudinal strength) | Main particulars, lightweight, tank arrangement, hydrostatic tables, permissible SWBM/SWSF, typical loading conditions |
| Frame spacing table and minimum GoM / maximum KG per trim | Taken from the booklet |
| Course notes on ship construction, stability, cargo handling | Teaching layer, scenarios and quiz |
| Barrass & Derrett, *Ship Stability for Masters and Mates* | SF/BM integration method, balance on a wave, worked examples |
| IMO 2008 IS Code, IACS UR S11, MARPOL Annex I | Criteria and rule loads |

The ship's name, hull number and yard do not appear in the interface or the repository. The ship is called the “156k DWT reference tanker”; the raw booklet is never committed — only extracted numerical data (JSON).

## Reference tanker

| Parameter | Value | Note |
| --- | --- | --- |
| LOA / LBP | 274.5 m / 264.0 m | |
| B / D | 48.0 m / 23.7 m | Moulded |
| Design / scantling draft | 16.0 m / 17.0 m | Summer draft (ext.) 17.019 m |
| Summer displacement / DWT | 182,538 t / 156,597 t | Sea water 1.025 t/m³ |
| Lightweight | 25,894.26 t, LCG −10.295 m | Booklet lightweight distribution |
| Frame spacing | 850 mm aft, 4,800 mm cargo region, 800 mm forward | Fr −5 … 118 |
| Cargo tanks | 6 × COT (P/S) + slop (P/S), 3 segregations | No. 4 COT is the emergency ballast tank |
| Heavy-weather minimum forward draft | 5.356 m | Slamming warning |

**Permissible limits at sea:** SWBM amidships (Fr 61–82) 450,000 t·m hogging and 365,000 t·m sagging, reducing towards the ends; SWSF up to 11,250 t at bulkheads. Harbour values are higher. The full table has 15 check frames from Fr 30.5 to 96 and is drawn as an envelope in the charts.

**Signs (as in the booklet):** LCG/LCB/LCF from midship, negative aft; trim negative by the stern. The application never changes this convention.

## Calculation engine

Pure JavaScript functions. Input: the loading condition (tank volumes and densities). Output: one result object that the UI and the 3D scene read.

1. **Condition totals:** lightweight + every tank (volume × density). W, LCG, VCG, TCG from the moment sums.
2. **Draft and trim:** from the trimmed hydrostatic table, solving displacement = W and LCB = LCG together; drafts at the perpendiculars about the LCF.
   Trim (m) = W · (LCG − LCB) / (100 · MTC)
3. **Transverse stability:** KM from the table; free-surface correction from the tank FSM tables. Compared with the booklet's minimum GoM / maximum KG table.
   GoM = KM − KG − ΣFSM / W
4. **GZ curve and IMO criteria:** GZ = KN − KGo · sin θ from the cross curves; areas by integration. Checked: area 0–30° ≥ 0.055 m·rad, 0–40° ≥ 0.090, 30–40° ≥ 0.030, GZ(30°) ≥ 0.20 m, maximum GZ at ≥ 25°, GoM ≥ 0.15 m.
5. **Longitudinal strength (still water):**
   1. The length is divided into stations; results are reported at the 15 check frames of the limit table.
   2. Weight curve w(x): lightweight distribution plus each tank's contents spread over its length.
   3. Buoyancy curve b(x): Bonjean section area × ρ at the trimmed waterline.
   4. Load q = w − b; SF is its integral and BM the integral of SF. The small residual at the ends is removed and the closing error is shown.
   5. SWBM and SWSF at each check frame as a percentage of the permissible value: amber from 90 %, red from 100 %; at sea and in port separately.
6. **Waves (hogging/sagging):** two methods side by side.
   - *Teaching method:* trochoidal wave λ = LBP, H = LBP/20, crest amidships for hogging and trough amidships for sagging. The ship is balanced statically on the wave (draft and trim iterated so that W and LCG are kept).
   - *Rule method:* the IACS UR S11 wave bending moment added to the still-water moment. Formulas are in kN·m and converted to t·m in one place.
7. **Sign check:** SF and BM signs calibrated against the booklet's printed MAX S.F. and MAX B.M.

**Validation:** the booklet's typical conditions (light ship, ballast, homogeneous full load, segregated loads) are entered as printed. Draft, trim, GoM, maximum SF and maximum BM must be within 2 % of the booklet values.

## Interface and 3D

Three areas: loading panel on the left, 3D ship in the centre, charts and criteria on the right or below. Every change updates everything immediately.

**Loading panel**
- Clickable tank plan: COT 1–6 P/S, slops, WBTs, FO/DO, FW; fill slider and density input per tank.
- Booklet conditions as presets (light ship, normal/heavy/emergency ballast, homogeneous full load, segregations), editable.
- Loading mistakes: middle tanks only (sagging), end tanks only (hogging), one side only (list).

**Charts (2D canvas)**
- Weight, buoyancy and load curves on one axis.
- SF and BM with permissible sea and harbour envelopes as shaded bands; percentages at the check frames.
- Still water / wave crest / wave trough toggle.
- GZ curve with the IMO areas shaded; criteria table in green/red.
- Summary card: displacement, drafts, trim, list, GoM, propeller immersion, forward draft against 5.356 m.

**3D scene (Three.js)**
- Parametric tanker hull; translucent tank compartments with liquid level and colour.
- Wave surface; length, height and position adjustable; λ = LBP highlighted as the critical case.
- The ship sits at the computed draft, trim and list; in wave mode crest or trough amidships.
- Deflection derived from the BM curve, applied to the hull with adjustable exaggeration.
- Stress heat map along the hull: |BM| / permissible BM from blue to red; a separate SF view.

**Teaching layer**
- A “?” button on every panel opening the relevant note and formula.
- Status sentences generated from the results, e.g. “Cargo concentrated amidships, SWBM at 92 % of the sagging limit”.
- Quiz: “is this loading hogging or sagging?”-type questions.

## Architecture

Vanilla ES modules and Three.js, no build step. Published on GitHub Pages as an offline PWA. The booklet is converted to JSON once; everything else is fed by a single calculation engine.

The loading panel sends the condition to the engine, the engine returns one result object, and the other three areas only read that object — so 2D, 3D and the teaching layer can be developed independently.

```text
stability3d/
├── raw/                  # booklet PDF (git-ignored)
├── tools/extract.py      # PDF → JSON
├── tools/validate.mjs    # booklet conditions → docs/VALIDATION.md
├── data/                 # ship, frames, hydrostatics, kn, bonjean, tanks, lightship, limits, conditions …
├── src/
│   ├── engine/           # condition, hydrostatics, stability, strength, wave
│   ├── app/              # data loading, state, wiring, PWA
│   ├── ui/               # loading panel, tank plan, charts, results
│   ├── scene/            # Three.js hull, water, deflection, heat map
│   └── edu/              # notes, scenarios, status sentences, quiz
├── tests/                # condition validation, unit tests, browser test
├── sw.js + manifest.json # PWA
└── index.html
```

## Roadmap

Each stage must pass its acceptance test before the next one closes. Physics first, visuals second.

1. **v0.0 Data extraction:** booklet tables to JSON (hydrostatics, Bonjean, KN, tank capacity/FSM, lightweight distribution, limits, typical conditions). *Acceptance:* ten random values per table checked against the PDF, zero deviation.
2. **v0.1 Engine + 2D:** loading panel, summary card, SF/BM and GZ charts, IMO check. *Acceptance:* draft, trim, GoM, maximum SF and maximum BM of the typical booklet conditions within 2 %.
3. **v0.2 3D and waves:** wave scene, ship at draft and trim, hogging/sagging balance, deflection and heat map. *Acceptance:* 60 FPS at full load on a MacBook; W and LCG kept within 0.1 in the wave balance.
4. **v0.3 Teaching layer:** notes, status sentences, loading-mistake scenarios, quiz, PWA/offline. *Acceptance:* works fully with the network off; at least one note link per panel.

## Rules

- The ship's name, hull number, yard and company never appear in code, UI or commit messages. Only extracted numerical JSON is in the repository.
- A booklet value is never re-derived; it is taken as printed (like the minimum GoM table).
- Signs as in the booklet: negative aft.
- The engine never touches the DOM; every function has a unit test.
- Units: t, m, t·m, t/m³. Rule formulas in kN·m are converted in one place.

## Definition of done

- [x] All booklet tables in JSON; the validation table passes
- [x] Typical-condition test set within the 2 % band (known exceptions documented in docs/VALIDATION.md)
- [x] 3D scene shows hogging/sagging and the heat map
- [x] Offline PWA published on GitHub Pages
- [x] README states that the simulator is educational and not an operational decision tool
