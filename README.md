# Stability 3D

**Tanker stability and longitudinal strength simulator — offline, in the browser.**

[Open the simulator](https://mrhakan.github.io/stability3d/)

> **Educational use only.** Stability 3D is a teaching tool. It is **not an operational decision tool** and not a class-approved loading computer. Never use it to plan or approve a real loading.

Load the cargo, ballast and consumable tanks of a 156k DWT crude oil tanker and see at once:

- **Drafts and trim** — solved from the booklet's trimmed hydrostatic tables (displacement = W, LCB = LCG).
- **Transverse stability** — KMT, KG, free-surface correction (GGo), GoM, list, the GZ curve from the cross curves, the six IMO 2008 IS Code Part A 2.2 criteria and the booklet's minimum GoM.
- **Longitudinal strength** — weight, buoyancy and load curves, still-water shear force and bending moment against the permissible values at the 15 booklet check frames (at sea and in port).
- **Waves** — the ship balanced statically on a trochoidal wave (λ = L, H = L/20) with the crest or trough amidships, next to the IACS UR S11 rule wave moment.
- **3D view** — hull lofted from the Bonjean sections, sitting at the computed draft, trim and list; tank liquid levels; exaggerated hull-girder deflection; a BM or SF heat map against the permissible values.
- **Learning** — notes behind every “?” button, plain-language status sentences, classic loading mistakes (cargo amidships, ends only, one side only, slack tanks, light forward draft) and a quiz answered by the engine itself.
- **Tools** — a draft survey worked the booklet's way (6.8 and 7.1), ullage to cargo quantity with ASTM volume correction (Tables 54A/54B, 1980), a loading sequence checked at sampled stages in between, and the IS Code weather criterion (with an assumed windage profile, as the booklet has none).
- **Save, share and print** — named conditions kept in the browser, a share link that carries the loading, and a printable A4 report.

It works offline after the first visit (installable PWA).

## The reference ship

All ship data is taken **as printed** from the trim and stability booklet of a 156k DWT crude oil tanker: hydrostatic and cross-curve tables, Bonjean sections, tank sounding and free-surface tables, the lightweight distribution, permissible still-water limits and 81 loading conditions. The vessel is not identified; only extracted numbers are in this repository.

| | |
| --- | --- |
| LOA / LBP | 274.5 m / 264.0 m |
| Breadth / depth (moulded) | 48.0 m / 23.7 m |
| Design / scantling draft | 16.0 m / 17.0 m |
| Summer displacement / deadweight | 182,538 t / 156,597 t |
| Cargo tanks | 6 × 2 cargo oil tanks + 2 slop tanks |

Signs follow the booklet: longitudinal positions from midship, **negative aft**; trim **negative by the stern**; bending moment **positive in hogging**. Units: t, m, t·m, t/m³.

## Validation

Every booklet loading condition is re-calculated and compared with the printed results — see [docs/VALIDATION.md](docs/VALIDATION.md). The rules and methods behind the calculations (IMO 2008 IS Code, MARPOL Annex I Reg. 27, IACS UR S11, free-surface conventions) are summarised with sources in [docs/RULES.md](docs/RULES.md). 73 of 81 conditions agree within 2 % on every checked quantity (drafts, trim, GoM, maximum SF and BM); the eight exceptions are listed there with their reasons and are pinned by the test suite. Why the printed GZ curves of conditions with slack cargo tanks stand higher than the cross curves suggest is analysed in [docs/KN-ANALYSIS.md](docs/KN-ANALYSIS.md).

## Development

No build step: vanilla ES modules and a vendored copy of Three.js.

```sh
npm run serve           # http://127.0.0.1:8080/
npm run check           # repository guards, offline-shell checks and unit tests
npm run test:browser    # Playwright browser flows (needs `npm ci` and Chromium)
npm run validate        # regenerate docs/VALIDATION.md
```

```text
data/          extracted booklet tables (JSON)
src/engine/    calculation engine — pure functions, no DOM, unit-tested
src/app/       data loading, state, wiring
src/ui/        loading panel, tank plan, results, 2D charts
src/scene/     Three.js hull, tanks, water, deflection, heat map
src/edu/       notes, status sentences, scenarios, quiz
tools/         extraction (booklet → JSON), validation, local server
tests/         node:test unit and acceptance tests, Playwright browser test
```

`tools/extract.py` turns the booklet PDF into the JSON in `data/`. The booklet itself is never committed (`raw/` is ignored), and a CI guard rejects any file or commit message that names the vessel, yard or owner.

See [PLAN.md](PLAN.md) for the scope and roadmap.
