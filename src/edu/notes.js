// Teaching notes shown by the "?" buttons and in the Learn view. Plain HTML strings, no DOM access.
// Written for this simulator; formulas follow the booklet's calculation method and the IMO / IACS texts.

export const TOPICS = [
  {
    id: 'loading',
    title: 'Loading the ship',
    html: `
<p>The ship's <strong>displacement</strong> Δ is the lightweight plus everything on board (the <strong>deadweight</strong>): cargo, ballast, fuel, lubricating oil, fresh water and constants such as stores and crew.</p>
<p>For every tank the simulator reads the booklet sounding table at the chosen volume to get the weight (volume × density), the centroid (LCG, TCG, VCG) and the transverse moment of inertia of the free surface.</p>
<div class="formula">Δ = Σ wᵢ &nbsp;&nbsp; LCG = Σ wᵢ·xᵢ / Δ &nbsp;&nbsp; KG = Σ wᵢ·zᵢ / Δ &nbsp;&nbsp; TCG = Σ wᵢ·yᵢ / Δ</div>
<p>Cargo tanks are loaded to at most 98 %: the 2 % ullage leaves room for thermal expansion of the oil, and the tank sliders stop there. Ballast and other tanks can be pressed full. The booklet's emergency ballast conditions fill the No.4 cargo tanks completely with sea water; they load as printed. The booklet's typical conditions (ballast, homogeneous full load, segregated loads) are available from the <em>Condition</em> menu; any of them can be edited tank by tank.</p>`,
  },
  {
    id: 'hydrostatics',
    title: 'Displacement, drafts and trim',
    html: `
<p>The hydrostatic tables give, for each draft and trim, the displacement, the longitudinal centre of buoyancy (LCB), the moment to change trim one centimetre (MTC) and the centre of flotation (LCF). The ship floats where buoyancy equals weight and acts on the same vertical line as the centre of gravity.</p>
<div class="formula">Trim (m) = Δ · (LCG − LCB) / (100 · MTC)</div>
<div class="formula">d<sub>F</sub> = d<sub>eq</sub> + (L/2 − LCF)/L · trim &nbsp;&nbsp; d<sub>A</sub> = d<sub>eq</sub> − (L/2 + LCF)/L · trim</div>
<p>Signs follow the booklet: positions are measured from midship and are <strong>negative aft</strong>; trim is <strong>negative by the stern</strong>. The simulator solves draft and trim together from the booklet's trimmed hydrostatic table (trims −4 m to +1 m), so the result already contains the change of LCB with trim.</p>
<p><strong>Summer load line.</strong> The ship may not be loaded deeper than her summer draft (17.019 m extreme, from the booklet's ship data; the Load Line Convention fixes it through the freeboard). The check compares the mid draft and the displacement with the summer draft and the displacement the hydrostatic table gives there. It assumes the ship upright in sea water in the summer zone: list, other zones and dock water are not taken into account, and 5 mm and 1 t are allowed for rounding in the simulator (not a rule figure).</p>
<p><strong>Heavy-weather forward draft.</strong> The booklet requires at least 5.356 m forward in heavy weather to limit bottom slamming. <strong>Propeller immersion</strong> I/D below 100 % means the blade tip leaves the water.</p>`,
  },
  {
    id: 'stability',
    title: 'Transverse stability and the GZ curve',
    html: `
<p>The initial metacentric height corrected for free surface is</p>
<div class="formula">GoM = KMT − KG − Σ FSM / Δ</div>
<p>At larger angles the righting lever comes from the booklet cross curves (KN), read at the ship's draft and trim:</p>
<div class="formula">GZ(θ) = KN(θ) − KGo · sin θ</div>
<p>The IMO 2008 Intact Stability Code, Part A 2.2, requires:</p>
<ul>
<li>area under the GZ curve 0–30° ≥ 0.055 m·rad;</li>
<li>area 0–40° (or to the flooding angle θf if smaller) ≥ 0.090 m·rad;</li>
<li>area 30–40° (or to θf) ≥ 0.030 m·rad;</li>
<li>GZ ≥ 0.20 m at an angle of 30° or more;</li>
<li>maximum GZ at an angle of at least 25°;</li>
<li>initial GoM ≥ 0.15 m.</li>
</ul>
<p>The booklet also gives a minimum GoM (maximum KG) for each draft and trim; the result panel checks it as well. The flooding angle is that of the pump-room fan opening, taken from the booklet table.</p>
<p><strong>Oil tankers: MARPOL Annex I, Reg. 27.</strong> The same criteria must be met at any operating draught under the worst cargo and ballast loading, including intermediate stages of liquid transfer, with the ballast tanks assumed slack. At sea the maximum GZ should preferably lie beyond 30° and never below 25°; in port GoM must be at least 0.15 m. Compliance comes from the ship's approved design and booklet; the simulator only checks the condition on screen against the criteria. In a few light conditions, lightship among them, the maximum GZ lies below 25° here and in the booklet alike.</p>
<p>When G is off the centre line, the curve is drawn toward the side G lies on and starts at −|TCG|; the ship lists to the angle where GZ returns to zero; the areas are then measured from that angle. With a negative GoM the same point is the angle of loll.</p>`,
  },
  {
    id: 'free-surface',
    title: 'Free surface effect',
    html: `
<p>Liquid in a slack tank moves to the low side when the ship heels. Its centre of gravity shifts, which acts as if the ship's centre of gravity had risen by</p>
<div class="formula">GGo = Σ (i<sub>T</sub> · ρ) / Δ</div>
<p>where i<sub>T</sub> is the transverse moment of inertia of the free surface. A pressed-full tank has no free surface; an empty one has none either, though a booklet may still tabulate a moment for it (this one does for some tanks, and the tank row shows it). Following the booklet, cargo and ballast tanks use the actual inertia at their level, and consumable tanks always use their maximum free-surface moment. Tick <em>Max FSM</em> to apply the maximum to every slack tank.</p>
<p>The IMO Intact Stability Code (Part B 3.1) treats a tank filled to 98 % or more as nominally full; for nominally full cargo tanks it corrects the initial GM with the 98 % surface at 5° heel and uses the actual liquid shifting moments for the GZ curve. Tanks whose level changes during the voyage are taken at the largest free-surface moment they can reach, or, during transfers, at the level of each stage. Booklets often tabulate an actual and a maximum moment for each tank, as this one does.</p>
<p>Try the <em>All tanks half full</em> scenario: the same weight with every tank slack gives a much smaller GoM.</p>`,
  },
  {
    id: 'strength',
    title: 'Shear force and bending moment',
    html: `
<p>Along the length, weight w(x) and buoyancy b(x) do not match locally even when they balance in total. The difference is the load q(x) = w − b. Integrating from the aft end:</p>
<div class="formula">SF(x) = ∫ (w − b) dx &nbsp;&nbsp;&nbsp; BM(x) = ∫ SF dx</div>
<p>The weight curve combines the lightweight distribution and every tank's contents spread over its length. Buoyancy comes from the Bonjean section areas at the ship's waterline. Both shear force and bending moment must return to zero at the ends; the small closing error is shown and removed linearly.</p>
<p>The bending moment is <strong>positive in hogging</strong> (middle up, ends down) and negative in sagging. The booklet gives permissible still-water values at 15 check frames, at sea and in port; the hull colour and the percentage labels use them. Above 90 % is shown in amber, above 100 % in red.</p>`,
  },
  {
    id: 'waves',
    title: 'Hogging and sagging in waves',
    html: `
<p>In a wave the buoyancy shifts toward the crests. With a crest amidships the middle gains buoyancy and the ends lose it: <strong>hogging</strong> increases. With a trough amidships the ends are supported and the middle is not: <strong>sagging</strong> increases.</p>
<p><strong>Teaching method.</strong> A trochoidal wave of length λ = L and height H = L/20 is placed with its crest or trough amidships. The ship is balanced statically on it — draft and trim are adjusted until buoyancy equals displacement and acts at the LCG — and SF and BM are integrated again.</p>
<p><strong>Rule method.</strong> IACS UR S11 gives design wave bending moments (in kN·m, converted to t·m with g = 9.81):</p>
<div class="formula">M<sub>w,hog</sub> = 190 · M · C · L² · B · C<sub>b</sub> · 10⁻³ &nbsp;&nbsp; M<sub>w,sag</sub> = −110 · M · C · L² · B · (C<sub>b</sub> + 0.7) · 10⁻³</div>
<div class="formula">C = 10.75 − ((300 − L)/100)<sup>1.5</sup> &nbsp; for 90 ≤ L ≤ 300 m</div>
<p>M is 1.0 between 0.4 L and 0.65 L from the aft end and falls linearly to zero at the ends. The wave shear force F<sub>w</sub> follows the same idea with its own distribution factors F1 and F2. Still-water plus wave load is what the hull girder must resist. The chart shows the rule envelope as a dashed line.</p>
<p><em>Scope note.</em> UR S11 does not formally apply to oil tankers built to the IACS Common Structural Rules (CSR), which use their own wave-load formulas of the same shape. It is used here to teach the method; permissible still-water values always come from the loading manual. The rules behind the simulator are summarised, with sources, in <a href="https://github.com/MrHakan/stability3d/blob/main/docs/RULES.md" target="_blank" rel="noopener">docs/RULES.md</a> in the source repository.</p>`,
  },
  {
    id: 'deflection',
    title: 'Hull deflection and stress colours',
    html: `
<p>Bending makes the hull girder curve: the curvature is M / (E·I). The 3D view integrates the bending moment twice with E = 206 GPa and an assumed midship moment of inertia of 400 m⁴ (a typical figure for this size of tanker, not a booklet value), then exaggerates the result so it can be seen.</p>
<p>The colours show |BM| (or |SF|) as a share of the permissible value at each point along the length — blue is lightly loaded, red is at or over the limit.</p>`,
  },
  {
    id: 'draft-survey',
    title: 'Draft survey',
    html: `
<p>A draft survey weighs the ship by reading her draft marks. Six marks are read — forward, midship and aft, port and starboard — and each pair is averaged so that a list cancels out.</p>
<p><strong>Marks to perpendiculars.</strong> The marks are not at the perpendiculars. On this ship the forward marks are 3.75 m aft of the FP; the aft marks are 12.75 m forward of the AP for readings below 15.8 m (case 2) and at the AP above it (case 1). With the trim between the marks t<sub>m</sub> and the distance between them L<sub>m</sub>, each reading is moved to its perpendicular by its distance × t<sub>m</sub> / L<sub>m</sub>.</p>
<p><strong>Mean of means.</strong> A hogged or sagged hull is allowed for with the quarter-mean:</p>
<div class="formula">d = (d<sub>F</sub> + 6·d<sub>M</sub> + d<sub>A</sub>) / 8</div>
<p>The booklet's form (7.1) then reads the even-keel displacement at d, adds the first trim correction and a deflection correction, and converts from 1.025 t/m³ to the dock water density:</p>
<div class="formula">Δ<sub>trim</sub> = t · TPC · LCF · 100 / LBP &nbsp;&nbsp; Δ<sub>defl</sub> = 3 · (d<sub>M</sub> − d) · TPC · 100 / 4<br>Δ = (Δ<sub>even keel</sub> + Δ<sub>trim</sub> + Δ<sub>defl</sub>) · ρ / 1.025</div>
<p>The form adds Δ<sub>defl</sub> on top of the mean of means, which already weights the midship draft. The yard's own deadweight measurement (booklet reference 1) does not: its printed displacement agrees with the trimmed tables read at d within 5 t, while the form's deflection term would take off about 116 t. The tool shows both.</p>
<p>The trimmed hydrostatic tables give the displacement directly at the draft and trim, and include the second-order effect of trim (the change of LCF with draft) that the single correction leaves out. Over the 81 booklet conditions the 7.1 method stays within 1.2 % of the trimmed tables; the largest difference is in the light ship, trimmed 4 m by the stern.</p>
<p>Cargo on board is the displacement minus the light ship and the <em>deductibles</em> — ballast, bunkers, fresh water, stores and constants, each measured by sounding.</p>`,
  },
  {
    id: 'ullage',
    title: 'Ullage and volume correction',
    html: `
<p>The <strong>ullage</strong> is the empty height from the reference point at the top of the tank down to the liquid. The tank table turns it into the <strong>total observed volume</strong> TOV; free water measured at the bottom is taken off to give the gross observed volume GOV.</p>
<p>Oil expands when warm, so cargo is accounted at 15 °C. The volume correction factor of ASTM/API Tables 54A (crude oil) and 54B (refined products) is</p>
<div class="formula">VCF = exp[−α<sub>15</sub>·Δt·(1 + 0.8·α<sub>15</sub>·Δt)] &nbsp;&nbsp; α<sub>15</sub> = K<sub>0</sub>/ρ<sub>15</sub>² + K<sub>1</sub>/ρ<sub>15</sub></div>
<p>with Δt the tank temperature minus 15 °C, ρ<sub>15</sub> in kg/m³ and K<sub>0</sub>, K<sub>1</sub> depending on the product. In the transition zone of Table 54B (770.5–787.5 kg/m³) the coefficient is α<sub>15</sub> = A + B/ρ<sub>15</sub>². The VCF is rounded to 4 decimals, as in the printed tables. The gross standard volume is GSV = GOV × VCF; with ρ<sub>15</sub> now in t/m³, the weight in vacuum is GSV × ρ<sub>15</sub> and the weight in air, used for cargo documents, is GSV × (ρ<sub>15</sub> − 0.0011).</p>
<p>The simulator uses the table at even keel; on board the ullage is first corrected for trim and list. Cargo tanks are loaded to at most 98 % to leave room for thermal expansion. When a tank with free water is loaded into the simulator, the water is mixed into the oil by mass: the weight is right, but the water really lies at the bottom and is not cargo.</p>`,
  },
  {
    id: 'sequence',
    title: 'Loading sequence (MARPOL Reg. 27)',
    html: `
<p>Checking only the departure condition is not enough: the ship has to stay within her limits at every stage of cargo and ballast work. In port the booklet (3.2, MARPOL Annex I Reg. 27) asks for at least <strong>0.15 m GoM</strong>, corrected for free surface, and the loading manual for shear force and bending moment within the harbour limits at every stage. At sea the IMO intact criteria and the seagoing strength limits apply.</p>
<p>The sequence tool checks each step and a number of sampled stages between them. Between two steps every tank that changes is filled or emptied at the same time, in proportion — a simplification of a real pump plan, where tanks are worked in turn and a tank opened too early can overload the girder in the middle of the operation. A pass covers the sampled stages only.</p>
<p>All slack tanks count with their actual free surface during the operation. Regulation 27 itself is a design assessment of a different, deliberately worst case — every cargo tank at its worst level and maximum free surface in every ballast tank (booklet condition 39) — which this tool does not repeat.</p>`,
  },
  {
    id: 'weather',
    title: 'Weather criterion (severe wind and rolling)',
    html: `
<p>The IS Code (2.3) checks that the ship can withstand a steady beam wind and a gust while rolling. The wind of 504 Pa on the lateral area A above the waterline, with its centre Z above the half-draft, gives the steady heeling lever</p>
<div class="formula">lw1 = P · A · Z / (1000 · g · Δ) &nbsp;&nbsp; lw2 = 1.5 · lw1</div>
<p>Under lw1 the ship heels to φ0, which may not exceed 16° or 80 % of the deck-edge immersion angle. From there she rolls back to windward by</p>
<div class="formula">φ1 = 109 · k · X1 · X2 · √(r · s) &nbsp;&nbsp; r = 0.73 + 0.6 · OG / d &nbsp;&nbsp; T = 2 · C · B / √GM</div>
<p>and the gust lever lw2 acts. Area <em>b</em> under the GZ curve above lw2, up to 50°, the flooding angle or the second intercept, must be at least area <em>a</em> above the curve on the windward side.</p>
<p><strong>The area is an assumption here.</strong> The booklet gives no windage profile, so the hull side above the waterline is calculated and the superstructure area is an assumed teaching value you can change.</p>
<p>OG uses the solid KG and the roll period the GM corrected for free surface, as the Code says. With that estimate every booklet condition passes. The margin is smallest in the light ship (area b only 8 % above a): a stiff ship at a shallow draft has a short roll period and rolls back to windward by over 40°. At loaded drafts above 12 m, b is 3.6 to 6.5 times a. Light, ballast and part-loaded drafts with B/d above 3.5 are outside the range the roll formula was made for, so the result is indicative there.</p>`,
  },
  {
    id: 'kn-booklet',
    title: 'Printed KN and the cross curves',
    html: `
<p>The KN values printed for a loading condition often differ from the cross-curve table read at the same draft and trim — by up to 1.26 m at 70° in the liquid-transfer condition.</p>
<p>The likely reason is free surface. The simulator, like the IS Code, applies it as a uniform correction GGo · sin θ. The printed curves look as if the actual shift of the liquid in each slack cargo tank was computed at each heel. In a wide tank the real shift at large angles is smaller than the uniform correction suggests, so the printed curve stands higher.</p>
<p>Modelling the slack cargo tanks as boxes fits the printed values much better: over 567 printed values from 10° to 70° the RMS difference drops from 0.49 m to 0.08 m, although single values still differ by up to 0.7 m. Reading the table at level trim does not help. This supports the explanation without proving how the yard's program worked; the full comparison is in <a href="https://github.com/MrHakan/stability3d/blob/main/docs/KN-ANALYSIS.md" target="_blank" rel="noopener">docs/KN-ANALYSIS.md</a>.</p>
<p>The booklet's own manual method (7.4) uses the uniform correction, like the simulator. With slack cargo tanks the simulator's GZ is lower than the printed curve at large angles; in some conditions without slack cargo it is slightly higher, so it is not conservative in every case.</p>`,
  },
  {
    id: 'save',
    title: 'Saving, sharing and printing',
    html: `
<p><strong>Save</strong> keeps the loading — every tank volume and density, the constants and the free-surface option — in this browser. Saved conditions stay on this device; nothing is sent anywhere.</p>
<p><strong>Copy link</strong> puts the whole condition into the address: anyone who opens it gets the same loading, also offline once the app is installed. Fills are rounded to 0.001 %.</p>
<p><strong>Print</strong> gives a one-page report of the loading, the floating position, the IMO criteria and the strength check — or a PDF with your browser's “Save as PDF”.</p>
<p>A saved or shared condition goes through the same 98 % limit as the sliders. Only volumes still equal to the booklet condition they came from are kept as printed.</p>`,
  },
  {
    id: 'method',
    title: 'About the data and the method',
    html: `
<p>The data — hydrostatic and cross-curve tables, Bonjean sections, tank sounding tables, lightweight distribution, permissible limits and the reference conditions — is taken as printed from the trim and stability booklet of a 156k DWT crude oil tanker. Nothing is re-derived.</p>
<p>Every booklet loading condition is re-calculated and compared with the printed results in <a href="https://github.com/MrHakan/stability3d/blob/main/docs/VALIDATION.md" target="_blank" rel="noopener">docs/VALIDATION.md</a>. Drafts, trim and GoM agree closely; maximum shear force and bending moment are within 2 % for almost all conditions.</p>
<p>The Bonjean table stops at the perpendiculars. The buoyancy outside them (stern overhang, bulb) is restored as two short end blocks that keep the displacement and LCB of the hydrostatic table — the block length is the one fitted parameter of the model.</p>
<p><strong>This simulator is for education only. It is not an operational decision tool and not a class-approved loading computer.</strong></p>`,
  },
];

export const topicById = (id) => TOPICS.find((t) => t.id === id);
