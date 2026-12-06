# Hand-off: research & planning → build

Written at the end of the first (research and planning) session, 2026-12-04 ~15:00 UTC; open points closed the same hour; plan revised after an external review ~16:00 UTC (D17–D25); second review ~17:00 UTC (V1–V11, proposals P1–P4, below). **About 46 h left; deadline 2026-12-06 14:00:34 UTC.**

## Status
| Step | Status | Output |
|---|---|---|
| 0. Connect to MCP server, read brief, start clock | ✅ done 14:00 UTC | `docs/brief.md` (secrets removed) |
| 1. Research the rules for Khaosan Road | ✅ done | `research/khaosan-rules.md` |
| 2. Site data + stack | ✅ done | `research/site-data-and-stack.md`, `research/data/`, `research/scripts/`, `research/img/` |
| 3. Architecture plan | ✅ done (re-checked, reviewed, fixtures verified) | `research/architecture.md` |
| 4. Build: M1–M3 and most of M4 (scaffold, pipeline, engine, designs A/A-low/B/C, independent checker, map, panels, property test, Playwright smoke, Vercel) | ✅ done Dec 4 ~19:45 UTC (version one) | https://khaosan-envelope.vercel.app, PR from `claude/project-thread-4x2ovx`; see "Build session" below |
| 5. Candidate's manual test and feature feedback, then M5 write-up and submission | ⏭ **next** | |

## Decision log (what was decided and why)
| # | Decision | Why |
|---|---|---|
| D1 | Area: Khaosan Road (Talat Yot, Phra Nakhon) | Candidate's choice (visited Bangkok); a dense heritage area makes the rules interesting |
| D2 | Model the **2013** comprehensive plan, not the 2026 draft | The draft closed objections 9 Nov 2026 and is expected to take effect around late 2027, so it isn't law yet |
| D3 | Zone **ศ.1** | The official map is geo-blocked from the research environment; ศ.1 is the stricter of ศ.1/ศ.2. Candidate confirmed. |
| D4 | Khaosan is in **sub-area 1** of the Outer Rattanakosin ordinance 2530 | ✅ Confirmed on the map annexed to the official Gazette text (`research/data/bb30.pdf`) and by OSM geometry (boundary: canal/Phra Sumen, river, Ratchadamnoen Klang, Chao Fa Rd) |
| D5 | Ordinance still in force | Not in the BMA 2023 repeal ordinance (11 repealed); no amendment in the ASA index of BMA area ordinances. Official Gazette scan read in full (clauses 1–13 + map). |
| D6 | Hotels: not permitted for new buildings | Ordinance cl. 5(4), no size threshold. Existing Khaosan hotels: pre-1987 buildings and uses may continue (cl. 10–13); small lodgings may fall outside the Hotel Act (unverified); some may not comply |
| D7 | OSM only for buildings; Overture ML footprints rejected | The imagery overlay shows ML false positives on a vacant lot and a car park (`research/img/overture_ml_false_positives.jpg`) |
| D8 | Heights: OSM levels where present (22 %), otherwise kNN estimate, shown visibly as estimated | Only 1 building has `height`; Overture adds no heights |
| D9 | Road widths: polygon width, else floor(p25 building gap), else manual ⚠️; user-editable | No `width` tags on key roads; Khaosan validated (polygon 14.7 m vs p25 15.9 m vs median 23.3 m) |
| D10 | No runtime calls to Thai government servers | They geo-block foreign IPs (403 / connection reset) |
| D11 | Stack: Vite+React+TS, MapLibre+OpenFreeMap, terra-draw, a sync Clipper port, MapLibre fill-extrusion (Three.js dropped to optional, D17); Vercel | Candidate confirmed React and Vercel (hosts other projects there) |
| D12 | Envelope as 0.25 m slices → bands; building-level regimes computed separately (now three: R1–R3, see D25) | Handles the 2:1 plane on any concave plot; rules that depend on the whole building can't be per-slice. Slices are for 2D clipping only, never lofted |
| D13 | **Shop cap 1,000 m²** (plan 31(12)); the ordinance's 300 m² (5(13)) applies to department stores only | Candidate checked and decided, 2026-12-04 |
| D13b | **Openings decided per side** (edge setting auto / yes / no, default auto): blank walls may stand at the clearance line; façades with windows must be 2 / 3 m back; every floor needs ≥ 1 façade with openings | Candidate's decision, 2026-12-04. Keeps narrow plots buildable. Envelope and checklist changes in `architecture.md` §4, §5, §7, §8 |
| D13c | **2:1 rule applied to every public road within 60 m** (not only the nearest) | Candidate's decision, 2026-12-04. Conservative: can only shrink the envelope. In practice it binds only on lanes under about 4 m (D21) |
| D15 | Designs are free-standing buildings, never row units | Ordinance 5(10) bans new rowhouses/shophouses (ห้องแถว ตึกแถว); BMA 55 clearance already keeps designs off the side boundaries. Added as a checklist row |
| D14 | ~~Default demo plot = the vacant lot with an assumed access strip~~ **superseded by D22** | |
| D16 | Road widths: Ratchadamnoen Klang 60 m (kept), Phra Athit 12 m (was 10) | Esri imagery check with a 1 m gauge (`research/img/roadwidth_*.jpg`); neither changes a setback class |
| D17 | **3D rendering with MapLibre `fill-extrusion`** (envelope bands, design floors, context); Three.js custom layer only as optional M4 polish | Candidate's decision after the review. The 2:1 slope rarely appears (D21), so true slopes aren't needed; removes the riskiest integration (float precision, shared WebGL state, depth order, GPU leaks) |
| D18 | **OSM pipeline:** `osmtogeojson` (multipolygon buildings), drop `building:part`, public-road whitelist (no driveways, parking aisles, footways, `area=yes` rings), dual carriageways merged into one centreline | Review R1, checked against the extract: 9 building relations, 11 parts, 44 driveways, 47 parking aisles, 485 footways, Ratchadamnoen Klang in 15 one-way pieces |
| D19 | **Clause 50 exemption read strictly:** residential ≤ 3 storeys **and** ≤ 10 m **and** ≤ 1,000 m² | Review R7.1: don't rely on the ambiguous "or"; Scheme A stays legal under either reading |
| D20 | **Clause 51 corner splay** modelled; applied when **at least one** corner road is 3–8 m wide and the angle < 135° | Review R8.1 (rule was in the notes but missing from the plan); text is ambiguous on one vs both roads, so the conservative reading |
| D21 | **Finding:** with the 16 m cap and the clause 50 setbacks, the 2:1 rule binds only on lanes under about 4 m, as a chamfer under 1 m | Worked out while reviewing R4; it's evaluated but not the main visual |
| D22 | **Default demo = the Khaosan × Tanao corner site** (588.1 m², three road frontages: Khaosan, Tanao, Soi Damnoen Klang Nuea; five existing buildings assumed assembled). The vacant lot is preset 2, shown honestly as **landlocked** (no assumed access strip) | Candidate's decision after the review (R10): setbacks visibly cut the envelope on first load. Fixtures in `architecture.md` §14a; imagery `research/img/demo_plot_corner.jpg` |
| D23 | **ศ.1 / ศ.2 switch** in the UI; no "no 16 m cap" scenario | Review R11: turns the one unconfirmed fact into a feature; a no-cap mode would show something that isn't law |
| D24 | **Schedule:** M1 de-risk → M2 engine → M3 vertical slice (submittable, Dec 5 12:00 UTC) → 8 h rest → M4 depth → M5 write-up block → submit by Dec 6 10:00–12:00 UTC | Candidate adopted review R13 |
| D25 | **Engine corrections from the review:** capsule (round-end) edge strips for exact distances at reflex corners (R3); sync pure-JS Clipper port (R3); road-facing test in edge classification (R2); setbacks measured from the plot's road edge (R7.3); coupled open-space capacity + honest planted zone + one GFA convention (R6); computed floor count (R7.2); front-anchored, guarded generators that may return `infeasible` (R9); one residential type (R9.3); BMA 53 measured on the building (R8.2); façade-facing openings check (R8.5); three regimes R1–R3 (R12) | All in `architecture.md` §3–§11 |
| D26 | BMA 52(7) rear walkway (shop, office): 2 m along every neighbour edge | Candidate accepted P1, 2026-12-04: conservative where a corner plot has no single rear |
| D27 | Scheme A low-rise variant may use a 3.0 m ground floor to stay ≤ 10 m (class 1 setbacks) | Candidate accepted P2: otherwise the clause 50 exemption never applies at the defaults |
| D28 | Planted share = 50 % of the open space provided (A − F); the checklist also shows the OSR-required figure | Candidate accepted P3: the literal text, stricter |
| D29 | Houses keep the 1 m clearance (no BMA 55/56 exemption for houses ≤ 300 m²) | Candidate accepted P4: conservative, stated in the write-up |

## Second review (2026-12-04 ~17:00 UTC)
Every rule clause the engine uses was re-read in the Thai texts in `research/data/text/`, and the corner-site fixtures were re-run (shapely, local transverse Mercator): R1 489.2, R2 387.1, R3 348.5 m² against 488.8 / 386.7 / 348.1 in §14a, all within 0.1 %, so the fixtures stand. Changes are tagged (V*n*) in `architecture.md` and `khaosan-rules.md`.

| # | Finding | Change |
|---|---|---|
| V1 | The brief says "each rule visibly changes" the allowed space; the plan showed the envelope and guide lines but never which rule removed what | Per-rule forbidden regions keep a `ruleId`, drawn as coloured ground hatching, with a hover highlight and "m² this rule costs" in the rules list (§1). Cheap: the strips are already computed one by one |
| V2 | Fixture check: corner-site slices re-run independently (R1 489.2 / R2 387.1 / R3 348.5 m² vs §14a 488.8 / 386.7 / 348.1), all within 0.1 %; every clause cited by the engine (plan 31, 32, 36, 40; BMA 49–56; ordinance 5) re-read in the Thai text | None: the fixtures and the clause numbers stand |
| V3 | **Inconsistency:** the docs said the ศ.1/ศ.2 switch changes only FAR and OSR. Plan 32(12) also lets a shop reach **2,000 m²** with ≥ 16 m frontage on a ≥ 16 m road (clause 36(3)), and Ratchadamnoen Klang, Phra Sumen and Chakrabongse frontages are inside sub-area 1 | §4, §6, §10, §13; rules §2 |
| V4 | **Gap:** BMA 52(7) requires commercial buildings (def. 106 covers shop and office) to keep an uncovered **2 m rear walkway**; not in the plan. Also, shop and office are always class 2 under 50 ¶2, so regime R1 can't apply to them | New envelope row (2 m on every neighbour edge, P1), checklist row, fixture (corner-site shop slice 371.6 m²) |
| V5 | **Rendering risk:** translucent `fill-extrusion` hides layers drawn after it, and Scheme A's walls are coplanar with the envelope (z-fighting) | Layer order fixed (context → design → envelope), display-only 0.05 m outset; added to the M1 spike's acceptance |
| V6 | **Performance:** 64 slices × 3 regimes per drag frame is wasteful when distances only change at a few heights | Compute at breakpoint heights; 0.25 m slices only where a 2:1 road passes the pre-filter |
| V7 | **Dead branch:** Scheme A's class 1 path needs ≤ 3 storeys **and** ≤ 10 m, but the defaults give 3.5 + 3.0 + 3.0 + 1.0 = 10.5 m, so it never fires. With a 3.0 m ground floor (10.0 m) the corner site gets a legal 3-storey block of 3 × 411.7 = 1,235 m² ≥ the cap | Low-rise variant in Scheme A (P2), new fixture row |
| V8 | **Wrong summary:** the checklist said landlocked plots always need the BMA 52(6) front open space; the text **exempts residential ≤ 3 storeys**, and requires a ≥ 6 m internal road to a public way for the rest | Checklist row rewritten: on preset 2, ≤ 3-storey residential passes, 4 storeys fails |
| V9 | **Submission risk:** nothing checked early that transcript links open without sign-in, or that the server accepts the four links | M1: share and open the first transcript in a private window. M3: skeleton doc + first `submit_application` (resubmission allowed) |
| V10 | **Test timing:** the property test (the closest thing to "we will try to break it") was scheduled in M4, after most code exists | Moved to M3 |
| V11 | **Data/doc drift:** `demo_plot.geojson` still said "assumes the developer controls a frontage strip" (superseded by D22); preset edges store road names in `kind` (`"Tanao"`, `"Soi"`), not the `kind: road` + `roadId` schema of §4; `site-data-and-stack.md` §3 listed items already closed by the architecture | Note fixed; pipeline must map preset edge names to `{kind: "road", roadId}`; stale open items marked closed |

Also noted, no change needed: the plan's commercial and office caps are "operating area" (พื้นที่ประกอบการ) in the law; applying them to GFA is conservative (assumption 14). Plan clause 40 strictly binds only land mapped ล.2/ล.3 on the open-space map; applying the canal strip to any canal plot is conservative. The OSM API `map.json` returns relations whose members may be cut at the bbox edge; `osmtogeojson` may drop or close them oddly, so check the 9 building relations after the pipeline runs. Pin `terra-draw-maplibre-gl-adapter` to a version built for the pinned MapLibre major. M1 to M3 is about 20 hours before the first rest block; a short sleep between M2 and M3 costs less than a tired M3.

**Decisions P1–P4: the candidate accepted all four recommended options, 2026-12-04 16:47 UTC (logged as D26–D29).**
| # | Question | Decided |
|---|---|---|
| P1 | Where does the 2 m rear walkway (BMA 52(7)) go on a corner plot with no single rear? | Every neighbour edge (conservative). Alternative: only the neighbour edge farthest from the main road |
| P2 | May Scheme A use a 3.0 m ground floor to stay ≤ 10 m and get class 1 setbacks? | Yes, and the card says so. Otherwise the clause 50 exemption is never used at the defaults |
| P3 | Planted share: 50 % of the open space **provided** (A − F), or of the **required** open space? | Provided (the literal text "ของพื้นที่ว่าง", stricter); the checklist row shows both numbers |
| P4 | Houses ≤ 300 m² may have blank walls < 1 m from the boundary (BMA 55 ¶1, 56). Model it? | No; keep 1 m (conservative, one line in the write-up) |

## Corrections made during the re-check (keep them in mind)
- BMA cl. 54 openings: **3 m applies from storey 3 upward OR above 9 m**, whichever starts lower (default floors: from 6.5 m). Fixed in `architecture.md` §5.
- The demo-lot envelope example was illustrative and wrong (≈ 4,900 m²). The computed value was 6,207 m² (4 storeys, windows on every edge, mitred insets); now 6,213.4 m² exact, and 7,312.8 m² with openings on auto. The verified fixtures are in `architecture.md` §14.
- Road-width seed table made consistent with the stated rule (`site-data-and-stack.md`).
- **Review fixes (2026-12-04 ~16:00):** rectangular edge strips would have broken at inward corners (now capsules); the vacant-lot insets were mitred (exact values in §14b, ≤ 0.15 % larger); 5 floors at default heights is 16.5 m, over the cap (floor count now computed); a pipeline that read every `highway` way would have made driveways and footways into public roads and doubled Ratchadamnoen Klang.
- **Ordinance clause numbers:** the Silpakorn web transcription has 18 items in clause 5; the official Gazette text has 17. Correct citations: hotel **5(4)**, rowhouses **5(10)**, office **5(12)**, department store **5(13)**, height **5(17)**. All docs now use the official numbers; the transcription file carries a warning header.

## Open items (carry into the build)
1. ⚠️ ศ.1 vs ศ.2: still unconfirmed, but **low impact** (the limits that bind, use caps and the 16 m height, are the same in both). Optional: the candidate can check LandsMaps or the BMA city-plan map from their own browser.
2. ✅ Sub-area 1: closed (official map), see D4.
3. ✅ Manual road widths: closed, see D16.
4. ✅ Readings, demo plot and review items: decided by the candidate (D13, D13b, D13c, D17, D22–D24).
5. ⚠️ Soi Damnoen Klang Nuea width 5 m is a building-gap estimate (5.4–7.0 m); check on imagery during M1 if time.
6. ⚠️ Pick and pin the synchronous Clipper port at scaffold time; record it in CLAUDE.md.
6b. ✅ P1–P4 accepted by the candidate (D26–D29).
7. Not modelled (state in write-up): parking layout (the space count is checked since v2), fire code, EIA, FAR bonuses, the 2027 draft plan, plan clause 40's 2 m strip on listed roads.

## Submission checklist (from the brief §5–6), for later
One public doc with 7 parts in order:
1. Live link (Vercel)
2. Repo (this, public)
3. One-pager (**candidate writes**)
4. Transcripts: this research session first, plus 1–2 more research/planning sessions, and a note on what the AI missed (**candidate writes the note**). Check each link in a private window (V9)
5. Setup answers (**candidate**)
6. Best project link
7. About you, plus résumé link

Then `submit_application` via the MCP server with the candidate's details. The server opens doc_url, live_url, repo_url and resume_url, and rejects sign-in-walled links. Plan to submit by ~12:00 UTC Dec 6.

## Candidate moments worth noting for the transcript note (facts only; the note itself is the candidate's to write)
- Assumed initially that a 1987 ordinance applied; it was only confirmed by reading the 2023 repeal list.
- The ordinance bans hotels, yet Khaosan is full of them: a contradiction surfaced and resolved by assumption.
- OSR is divided by *floor area*, not land area.
- Overture "more buildings" looked like an upgrade; the imagery overlay showed false positives.
- Median building gap overstated Khaosan's width (23.3 m vs 14.7 m).
- Clause 54 simplified wrongly in the first architecture draft (caught in the re-check).
- An external review of the plan (run by the candidate) caught real geometry and data bugs (reflex corners, dual carriageways, driveways as roads, 5 floors over the cap). It also overstated some claims, which were checked against the data before adopting.
- The AI found that the 2:1 rule almost never binds here (16 m cap + setbacks), which undercut the original reason for choosing Three.js; the candidate switched to `fill-extrusion`.
- The first default demo plot had no road frontage, so setbacks never showed; the candidate switched to a three-road corner site.
- The secondary-source transcription of the ordinance had the clause 5 numbering off by one; caught only by reading the official Gazette scan.
- The AI defaulted to the conservative 300 m² shop cap (treating any shop as a "department store"); the candidate checked and set 1,000 m².
- A second review re-read the clauses and found the plan had missed BMA 52(7) (rear walkway for shops and offices), mis-summarised the 52(6) exemption, said the ศ.2 switch changes only FAR/OSR when it also changes the shop cap on ≥ 16 m roads, and had a Scheme A branch that the default floor heights made unreachable.
- The AI's first default assumed windows on every side, which would make typical 4–5 m Khaosan plots unbuildable above the ground floor; changed to per-side openings.

## File index
```
CLAUDE.md                      agent bootstrap (auto-loaded by Claude Code)
docs/brief.md                  assignment brief, verbatim (secrets removed)
docs/HANDOFF.md                this file
docs/research/khaosan-rules.md         rules + clauses + sources
docs/research/site-data-and-stack.md   data audit, road widths, stack
docs/research/architecture.md          build plan + verified fixtures (§14)
docs/research/data/            OSM extract, Overture parquet (rejected, kept for evidence), legal PDFs (bb30.pdf = official ordinance 2530),
                               demo_plot_corner.geojson (preset 1, default), demo_plot.geojson (preset 2, vacant lot)
docs/research/data/text/       extracted Thai legal texts (grep-able; the 2544 text has PDF vowel-mark loss)
docs/research/scripts/         audit.py (data quality), roadwidth.py (gap-based width estimate)
docs/research/img/             OSM-over-imagery and road-width checks (imagery © Esri, Maxar, Earthstar Geographics)
```

## Opening prompt for the next (coding) session
> Read CLAUDE.md and docs/HANDOFF.md, then docs/research/architecture.md. Build milestone M1 (de-risk), architecture §12: scaffold Vite + React + TS; deploy the empty shell to Vercel; write `pipeline/build-site-data.ts` from the OSM extract per §3 (osmtogeojson, drop building:part, kNN heights, public-road whitelist with seeded widths, Ratchadamnoen Klang merged into one centreline, canals, sub-area 1 boundary, both presets); render the MapLibre map (OpenFreeMap liberty with its building layers hidden, maxBounds) with fill-extrusion context buildings; spike the envelope rendering with fill-extrusion on preset 1 (one translucent band plus one stack of design floors with floor slabs); add terra-draw plot drawing and the left-panel edge list. Pick and pin a synchronous pure-JS Clipper port. Stop and show me before starting the envelope engine (M2).

## Build session (2026-12-04, 17:00–19:45 UTC, version one)
Built by one coordinating session and five parallel agents (pipeline, engine, designs + checker, map, panels) against a shared contract (`src/types.ts`, `src/rules/zone.ts`, `src/geo/poly.ts`). Paused 17:18–18:50 UTC on the account's usage limit.

**Results:** 136 Vitest tests pass (engine, §14 fixtures within 0.3 %, pipeline, designs, checker, compute, property test: 200 random + 100 real-road plots × 4 types, 0 checker fails); Playwright smoke test passes; production build deployed.

| # | Decision during the build | Why |
|---|---|---|
| B1 | Geometry: clipper2-ts 2.0.1 (pure TS Clipper2), 0.1 mm precision; union/normalise must pass the precision (the 2-arg `unionD` rounds to 1 cm) | Open item 6; the 1 cm rounding was found by the property test |
| B2 | `compute()` runs in a Web Worker, latest state wins | A full compute with four designs and checklists takes 25–40 ms, too slow for 60 fps dragging on the main thread |
| B3 | Road-overlap warning only when the plot reaches > 1.5 m into the modelled right-of-way | Widths are gap estimates and OSM centrelines sit 1–2 m off; the default preset raised three false warnings |
| B4 | Main roads missing from the width table: floor of the p25 building gap if ≤ 25 m over ≥ 20 samples, else the 4 m default ⚠️. **Chao Fa, Bowon Niwet and Sip Sam Hang** fell back to 4 m and need an imagery check | Same method as the research table; above 25 m the gap spans compounds |
| B5 | Generators inset every envelope band by 2.5 cm | Round strip ends are drawn up to 2 cm inside the true distance (arc tolerance); the independent checker caught designs 1.98 m from a 2 m line |
| B6 | Landlocked plots: residential capped at 3 storeys (52(6) exemption); shop and office are infeasible with the reason shown | V8: the 6 m access road can't be modelled |
| B7 | ศ.2 shop frontage test adds up all edges on the same ≥ 16 m road | A frontage drawn as two collinear edges is still one frontage |
| B8 | House designs default to 400 m² GFA (target GFA input overrides) | Houses have no FAR or use cap, so "max capacity" isn't a realistic house |
| B9 | Existing buildings whose centre lies inside the plot are hidden on the map | The site is assumed cleared |
| B10 | `building:levels` wins over `height` in the pipeline (only Phra Sumen Fort differs: 2 levels vs 32 m) | One inconsistent tag |

**Known issues / next:** real-GPU frame rate not measured (the sandbox renders with SwiftShader); width edits add one undo step per keystroke; the sandbox can't load the basemap or Esri tiles, so check visuals on the live site.

## UI simplification (2026-12-05, version two of the interface)
Sak asked for a simpler view with only the essentials and a more streamlined flow. The engine is unchanged; only the interface moved.

| # | Decision | Why |
|---|---|---|
| U1 | One sidebar with three numbered steps (pick a plot, choose a building, see what fits) next to the map; the right panel, its Summary/Rules/Designs tabs, the phone tab bar and the footer are gone | One reading order from input to answer, and the map gets the width the right panel used |
| U2 | Presets and building types are chips; the plot line shows area, Thai units and the roads the plot faces, with "Edit sides" opening the per-side editor inline | The road a plot faces is a core input, so its summary stays visible while the detailed editor stays out of the way |
| U3 | The result is the floor-area headline plus what limits it ("Compare every limit" opens the rest), then a compact design list with a verdict each, then the selected design's numbers and checklist | Designs can be compared at a glance; the long checklist no longer pushes the other designs off screen |
| U4 | Rules that apply and Settings (zone ศ.1/ศ.2, envelope view, floor heights, roof, net-to-gross and flat mix (unit size before v2), target area) are folds at the bottom | Reference and fine-tuning, not needed for a first answer |
| U5 | Header keeps only the name, undo/redo and About; Clear was dropped (undo or a preset does the same) | Fewer controls competing with the map |
| U6 | Map: legend starts collapsed, side numbers only show while the sides editor is open or a side is hovered, overlapping edge labels hide the lower-priority one, compact attribution on narrow maps | Fixes the two known map issues from the build (legend over phones, overlapping labels) |


## Version two (2026-12-05, from the gap review against the brief)
The brief was compared with version one; gaps and plan: https://claude.ai/artifact/F1ByckrZxMMmND47FaXMoc. Sak chose to add a separate-buildings design (release 2). Release 1:

| # | Decision | Why |
|---|---|---|
| W1 | Main roads the gap method can't measure get a lane-count estimate: 3 m per lane + 5 m for kerbs and footways, from OSM `lanes`, else the class median; slip roads (`_link`) and sois keep 4 m ⚠️ | 127 of 147 roads sat at the 4 m placeholder. Calibrated on Tanao (2 lanes, 11 m), Dinso (3, 14 m), Chakrabongse (4, 17 m). A gap estimate on sois overstated them (Trok Khian Niwat 13 m), so they stay at 4 m and remain editable |
| W2 | Flats are counted on net area: plate × net-to-gross (75 %), filled with studio 28 / 1-bed 35 / 2-bed 55 m² at 30 / 50 / 20 % (largest remainder per floor against the running target). All editable | "GFA ÷ unit size" overstated flats by about a third and gave one size |
| W3 | Parking per BMA 83–85: one space per flat ≥ 60 m², per flat; shop/office ≥ 300 m² usable, 1 per 60 m², rounded up. The stricter reading (every flat once any is ≥ 60 m²) is reported next to it | The default 2-bed (55 m²) stays under the trigger, so the default condo needs no spaces; the user sees what a larger mix costs |
| W4 | Each design shows a floor-by-floor schedule (plate, net, flats per type) that adds up to the headline GFA | The brief asks for numbers a developer can check |
| W5 | Share link: the full input state in the URL hash (`#s=`, versioned base64url JSON), restored on load; the Share button copies it | Reviewers can open exactly the case being discussed |
| W6 | Undo: edits to the same field within 1.2 s are one undo step | Typing a road width used to add one step per keystroke |
| W7 | `?perf` overlay: map frame rate, compute median/p95, GPU name | The sandbox renders with SwiftShader, so the frame rate has to be measured on a real laptop |

Release 2 (2026-12-05, same day):

| # | Decision | Why |
|---|---|---|
| W8 | Design D · Separate buildings for residential and office: the plot is cut into 2–4 strips of equal area square to the main road, one building per strip; shown only when it beats one capped building | Sak chose it on the plan's decision card. The condo cap (plan 31(11)) and office cap (ord. 5(12)) are worded per building; FAR/OSR count all buildings (plan cl. 4). Shops excluded: their cap counts operating area |
| W9 | Each strip's envelope is the strip's own envelope ∩ the whole plot's; the cut line is an internal side (BMA 55 clearance and BMA 54 windows, no 52(7) walkway) | A strip only sees its pieces of the plot edges; near a cut, a point can be closer to the same edge's continuation (found by the property test: canal and setback fails on star and U plots) |
| W10 | Windows between buildings: as if a boundary ran between them, ≥ req + the other's clearance from its walls, ≥ 2 × req from its windows. Generator re-splits façades against the other buildings and every plot side; the checker re-measures | BMA 54 measures from a land boundary, which doesn't exist inside one plot; conservative reading, stated in the About box and `khaosan-rules.md` |
| W11 | The checker finds buildings from the plates itself (ground-floor components; upper parts go to the one they overlap most) and applies cap, setback class, clearance, frontage, large building, flats and parking per building; new rows `separation` (BMA 55 ¶3, pass/fail) and `capreading` (warning) | Keeps the checker independent of the generator's own building list |
| W12 | Compute in two phases: base (plot, envelopes, capacity, rules, ~2 ms) at once, designs after the input has been still for 60 ms; only the latest input is computed. Designs panel dims ("Updating…") and the stale massing hides meanwhile | Sak's laptop: 21 fps, 97 ms median compute (Firefox, masked GPU). The envelope now follows a drag at frame rate |
| W13 | Map pixel ratio capped at 1.5 (`?dpr=N` overrides) | High-DPI screens drew ~1.8× the fill work for little visible gain |
| W14 | Engine guards: settings clamped to the Settings ranges inside the engine; outlines over 5 ha refused | Break-it battery: an upper-storey height of 0 m looped forever (out of memory) when the engine was called directly; a 1.5 km outline took 10 s |
| W15 | Break-it tests: `tests/breakit.test.ts` (20 engine cases: bow-tie, slivers, 200-corner circle, far-away plot, concave plots × all types, widths 0 / negative / 1,000 m, all-road / all-canal / all-"no" sides, extreme settings and flat mixes, missing fields, hostile and oversized links) and `e2e/breakit.spec.ts` (6 browser cases: garbage typed in every number field, broken and hostile links, a self-crossing plot and undo, rapid clicking, phone size, design D from the headline) | "We will try to break it" |
| W16 | After the freeze, on Sak's report "I can't see D": when the use cap binds and D isn't offered, the design list shows a "D · Not offered" row and the headline a line saying why (a shop's cap counts operating area on the whole plot, a target floor area that fits one building, too little room for a second building, or the split holds no more than one building). D now also tries a front-to-back cut when a deep, narrow plot can't be split side by side (back buildings ≤ 3 storeys under the 52(6) exemption). New unit tests and a browser case | D was live but only appeared for condo/office plots with room for it, with no word otherwise, so a reviewer on a shop or a deep plot saw nothing |
