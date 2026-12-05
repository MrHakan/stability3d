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
<p>where i<sub>T</sub> is the transverse moment of inertia of the free surface. A pressed-full or empty tank has no free surface. Following the booklet, cargo and ballast tanks use the actual inertia at their level, and consumable tanks always use their maximum free-surface moment. Tick <em>Max FSM</em> to apply the maximum to every slack tank.</p>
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
<p><em>Scope note.</em> UR S11 does not formally apply to oil tankers built to the IACS Common Structural Rules (CSR), which use their own wave-load formulas of the same shape. It is used here to teach the method; permissible still-water values always come from the loading manual. The rules behind the simulator are summarised, with sources, in <code>docs/RULES.md</code> in the source repository.</p>`,
  },
  {
    id: 'deflection',
    title: 'Hull deflection and stress colours',
    html: `
<p>Bending makes the hull girder curve: the curvature is M / (E·I). The 3D view integrates the bending moment twice with E = 206 GPa and an assumed midship moment of inertia of 400 m⁴ (a typical figure for this size of tanker, not a booklet value), then exaggerates the result so it can be seen.</p>
<p>The colours show |BM| (or |SF|) as a share of the permissible value at each point along the length — blue is lightly loaded, red is at or over the limit.</p>`,
  },
  {
    id: 'method',
    title: 'About the data and the method',
    html: `
<p>The data — hydrostatic and cross-curve tables, Bonjean sections, tank sounding tables, lightweight distribution, permissible limits and the reference conditions — is taken as printed from the trim and stability booklet of a 156k DWT crude oil tanker. Nothing is re-derived.</p>
<p>Every booklet loading condition is re-calculated and compared with the printed results in <code>docs/VALIDATION.md</code>. Drafts, trim and GoM agree closely; maximum shear force and bending moment are within 2 % for almost all conditions.</p>
<p>The Bonjean table stops at the perpendiculars. The buoyancy outside them (stern overhang, bulb) is restored as two short end blocks that keep the displacement and LCB of the hydrostatic table — the block length is the one fitted parameter of the model.</p>
<p><strong>This simulator is for education only. It is not an operational decision tool and not a class-approved loading computer.</strong></p>`,
  },
];

export const topicById = (id) => TOPICS.find((t) => t.id === id);
