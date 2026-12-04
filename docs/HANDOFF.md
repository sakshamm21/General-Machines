# Hand-off: research & planning → build

Written at the end of the first (research and planning) session, 2026-12-04 ~15:00 UTC; open points closed the same hour; plan revised after an external review ~16:00 UTC (D17–D25). **About 46 h left; deadline 2026-12-06 14:00:34 UTC.**

## Status
| Step | Status | Output |
|---|---|---|
| 0. Connect to MCP server, read brief, start clock | ✅ done 14:00 UTC | `docs/brief.md` (secrets removed) |
| 1. Research the rules for Khaosan Road | ✅ done | `research/khaosan-rules.md` |
| 2. Site data + stack | ✅ done | `research/site-data-and-stack.md`, `research/data/`, `research/scripts/`, `research/img/` |
| 3. Architecture plan | ✅ done (re-checked, reviewed, fixtures verified) | `research/architecture.md` |
| 4. Build: M1 de-risk (scaffold, Vercel shell, pipeline, map + context, fill-extrusion spike, plot drawing, edge list), Dec 4 16:00–22:00 UTC | ⏭ **next** | |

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
7. Not modelled (state in write-up): parking layout, fire code, EIA, FAR bonuses, the 2027 draft plan, plan clause 40's 2 m strip on listed roads.

## Submission checklist (from the brief §5–6), for later
One public doc with 7 parts in order:
1. Live link (Vercel)
2. Repo (this, public)
3. One-pager (**candidate writes**)
4. Transcripts: this research session first, plus 1–2 more research/planning sessions, and a note on what the AI missed (**candidate writes the note**)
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
