# Hand-off: research & planning → build

Written at the end of the first (research and planning) session, 2026-12-04 ~15:00 UTC; open points closed the same hour. **About 47 h left; deadline 2026-12-06 14:00:34 UTC.**

## Status
| Step | Status | Output |
|---|---|---|
| 0. Connect to MCP server, read brief, start clock | ✅ done 14:00 UTC | `docs/brief.md` (secrets removed) |
| 1. Research the rules for Khaosan Road | ✅ done | `research/khaosan-rules.md` |
| 2. Site data + stack | ✅ done | `research/site-data-and-stack.md`, `research/data/`, `research/scripts/`, `research/img/` |
| 3. Architecture plan | ✅ done (re-checked, fixtures verified) | `research/architecture.md` |
| 4. Build: milestone 1 (scaffold, Vercel shell, data pipeline, map + 3D context, plot drawing) | ⏭ **next** | |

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
| D11 | Stack: Vite+React+TS, MapLibre+OpenFreeMap, terra-draw, clipper2, Three.js; Vercel | Candidate confirmed React and Vercel (hosts other projects there) |
| D12 | Envelope as 0.25 m slices → bands; two building-level regimes (setback class; ≤ 15 m vs > 15 m) | Handles the sloped 2:1 plane on any concave plot; rules that depend on the whole building can't be per-slice |
| D13 | **Shop cap 1,000 m²** (plan 31(12)); the ordinance's 300 m² (5(13)) applies to department stores only | Candidate checked and decided, 2026-12-04 |
| D13b | **Openings decided per side** (edge setting auto / yes / no, default auto): blank walls may stand at the clearance line; façades with windows must be 2 / 3 m back; every floor needs ≥ 1 façade with openings | Candidate's decision, 2026-12-04. Keeps narrow plots buildable. Envelope and checklist changes in `architecture.md` §4, §5, §7, §8 |
| D13c | **2:1 rule applied to every public road within 60 m** (not only the nearest) | Candidate's decision, 2026-12-04. Conservative: can only shrink the envelope |
| D15 | Designs are free-standing buildings, never row units | Ordinance 5(10) bans new rowhouses/shophouses (ห้องแถว ตึกแถว); BMA 55 clearance already keeps designs off the side boundaries. Added as a checklist row |
| D16 | Road widths: Ratchadamnoen Klang 60 m (kept), Phra Athit 12 m (was 10) | Esri imagery check with a 1 m gauge (`research/img/roadwidth_*.jpg`); neither changes a setback class |
| D14 | Default demo plot = the real vacant lot behind Khaosan's south side (OSM way 1510189893, 2,022.9 m²), with the Khaosan-facing edge marked "frontage via assumed access strip" (visible label); plus a second preset of a real street-front plot | A real developable, irregular site; landlocked, so a frontage assumption is needed. Candidate confirmed, 2026-12-04 |

## Corrections made during the re-check (keep them in mind)
- BMA cl. 54 openings: **3 m applies from storey 3 upward OR above 9 m**, whichever starts lower (default floors: from 6.5 m). Fixed in `architecture.md` §5.
- The demo-lot envelope example was illustrative and wrong (≈ 4,900 m²). The computed value is **6,207 m²** (4 storeys). The verified fixtures are in `architecture.md` §14.
- Road-width seed table made consistent with the stated rule (`site-data-and-stack.md`).
- **Ordinance clause numbers:** the Silpakorn web transcription has 18 items in clause 5; the official Gazette text has 17. Correct citations: hotel **5(4)**, rowhouses **5(10)**, office **5(12)**, department store **5(13)**, height **5(17)**. All docs now use the official numbers; the transcription file carries a warning header.

## Open items (carry into the build)
1. ⚠️ ศ.1 vs ศ.2: still unconfirmed, but **low impact** (the limits that bind, use caps and the 16 m height, are the same in both). Optional: the candidate can check LandsMaps or the BMA city-plan map from their own browser.
2. ✅ Sub-area 1: closed (official map), see D4.
3. ✅ Manual road widths: closed, see D16.
4. ✅ Readings and demo plot: decided by the candidate (D13, D13b, D13c, D14).
5. Not modelled (state in write-up): parking layout, fire code, EIA, FAR bonuses, the 2027 draft plan.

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
docs/research/data/            OSM extract, Overture parquet (rejected, kept for evidence), legal PDFs (bb30.pdf = official ordinance 2530), demo_plot.geojson
docs/research/data/text/       extracted Thai legal texts (grep-able; the 2544 text has PDF vowel-mark loss)
docs/research/scripts/         audit.py (data quality), roadwidth.py (gap-based width estimate)
docs/research/img/             OSM-over-imagery and road-width checks (imagery © Esri, Maxar, Earthstar Geographics)
```

## Opening prompt for the next (coding) session
> Read CLAUDE.md and docs/HANDOFF.md, then docs/research/architecture.md. Build milestone 1: scaffold Vite + React + TS, deploy the empty shell to Vercel, write `pipeline/build-site-data.ts` from the OSM extract (buildings with kNN heights, roads with seeded widths, canals, sub-area 1 boundary, demo plot), render the MapLibre map with 3D context buildings, and add terra-draw plot drawing. Stop and show me before starting the envelope engine.
