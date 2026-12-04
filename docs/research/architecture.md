# Step 3: Architecture plan

Inputs: `khaosan-rules.md` (rules) and `site-data-and-stack.md` (data, stack). Deploy: Vercel. Repo: public GitHub.
Clock: started 2026-12-04 14:00 UTC, **deadline 2026-12-06 14:00 UTC**.

## 1. Shape of the app

```
┌──────────────────────── header: plot name · area (m² / rai-ngan-wah) · zone badge ศ.1 ─────────────────────┐
│ LEFT PANEL (inputs)       │            MAP + 3D (MapLibre + Three.js)              │ RIGHT PANEL (results) │
│ • Draw / edit plot        │  basemap (vector / satellite toggle)                   │ • Rules that apply    │
│ • Edges: road/canal/neigh │  context buildings (measured vs estimated tone)        │   (value + clause)    │
│   + road width (editable) │  sub-area 1 boundary ("rules valid here")              │ • Capacity: which     │
│ • Building type           │  plot outline, edge labels                             │   limit binds         │
│ • Assumptions (floor hts, │  allowed envelope (translucent, stepped/sloped)        │ • Designs A/B/C cards │
│   openings/edge auto/y/n  │  selected design massing (floor lines)                 │ • Checklist per design│
└───────────────────────────┴────────────────────────────────────────────────────────┴───────────────────────┘
```
Everything on the right recomputes on every input change: vertex drag, width edit, type switch. No reload, no "compute" button.

## 2. Code structure

```
pipeline/                     offline, run once, output committed
  build-site-data.ts          OSM json → public/data/*.geojson
src/
  geo/        project.ts      lon/lat ↔ local metres (tangent plane at the site centre)
              poly.ts         area, perimeter, offsets, booleans (clipper2), distances
  site/       loadSite.ts     load buildings, roads, canals, zone boundary, demo plot
              classifyEdges.ts auto-tag each plot edge: road / canal / neighbour (+ user override)
  rules/      zoneS1.ts       data-driven rule table with clause citations (plan ศ.1, ordinance, BMA ordinance)
              buildingTypes.ts condo | apartment | house | shop | office | hotel → use caps, triggers
  engine/     envelope.ts     plot + edges + type → allowed space (bands/slices)
              capacity.ts     max GFA per limit → binding constraint
              designs/*.ts    generators → Design (floors[], roof, metrics)
              check.ts        Design → checklist rows (pass / fail / warn / n.a.)
              compute.ts      single pure entry point: State → Result (memoised)
  scene/      MapView.tsx     MapLibre map, layers, terra-draw
              threeLayer.ts   custom layer: envelope + design meshes
  ui/         panels, cards, checklist, legend, attribution
  state/      store.ts        Zustand: plot, edges, type, assumptions, selectedDesign
tests/        engine unit tests, worked examples, property tests
```
**Principle:** `engine/` is pure TypeScript with no DOM or map dependency, so it's fully unit-testable. The UI only renders `Result`.

## 3. Site data pipeline (offline)
1. **Buildings:** OSM building ways → polygons with `levels`, `height_m`, `estimated: bool`, `kind`.
   - height = levels × 3.3 m (+ 1 m roof allowance) if known.
   - Otherwise median levels of the 8 nearest buildings with known levels, then a type default (house 2, commercial/retail 3, temple: a single 10 m volume).
2. **Roads:** centrelines (drivable plus pedestrian/living_street) with `width_m` and `width_source` (`osm` | `polygon` | `gap_p25` | `manual`). Khaosan uses the polygon value, 14.7 m. Seed table and rule in `site-data-and-stack.md`.
3. **Canals:** centreline plus width from the water area.
4. **Zone boundary:** sub-area 1 polygon built from OSM geometry: Khlong Rop Krung + Phra Sumen Rd (NE), Chao Phraya (NW), Ratchadamnoen Klang (S), Chao Fa Rd (SW). All five were found in the extract.
5. **Demo plot:** OSM way 1510189893 (the vacant 2,023 m² lot).

Output about 1 MB of GeoJSON in `public/data/`, loaded once.

## 4. Inputs → model
- **Plot:** a polygon (lon/lat) from terra-draw, projected to local metres. Validation: simple (no self-intersection), area ≥ 50 m², inside sub-area 1 (warn otherwise), overlap with existing road areas (warn).
- **Edges:** each plot edge gets `kind ∈ {road, canal, neighbour}` plus `roadId` / `width`.
  - Auto-classification: an edge whose midpoint is within (half road width + 3 m) of a road centreline and roughly parallel (< 30°) → road; similarly for canals; otherwise neighbour.
  - The user can click an edge to override, so the brief's "the road it faces" is explicit.
  - A plot with no road edge is valid but flagged "no direct public-road frontage".
- **Building type:** condo, apartment, detached house, shop/retail, office, hotel.
- **Assumptions (editable, with defaults):**
  - floor-to-floor: residential 3.0 m; commercial 3.6 m; ground floor 3.5 m
  - roof allowance: 1.0 m parapet (flat) or Thai pitched roof (≈ 2.5 m to ridge)
  - "openings on this neighbour edge": **auto** (default) / yes / no. Auto = each design decides per façade: blank wall where the boundary is close, windows where there is room (candidate's decision, 2026-12-04)
  - average unit size (condo): 35 m² → unit count and parking

## 5. Allowed space (envelope) algorithm

**Representation:** a stack of horizontal **slices** every Δz = 0.25 m from 0 to H_max. Each slice is a (multi)polygon, the region where any point at that height is legal. Adjacent identical slices merge into **bands** (most of the envelope is 3–5 bands). Slicing handles the sloped 2:1 plane on any concave plot, with ≤ 0.13 m horizontal error at Δz = 0.25 m. The rendered surface is lofted between slice outlines, so it reads as a slope, not stairs.

The slice at height z = plot − ⋃ (forbidden strips), where:

| Constraint | Forbidden region at height z | Source |
|---|---|---|
| Road setback | strip along each **road edge**, depth s(w, class): class 1 (all buildings): w < 6 → 3 − w/2 m from the edge. Class 2 (building > 2 storeys or > 8 m, commercial, large; exempt: residential ≤ 3 storeys / ≤ 10 m / ≤ 1,000 m²): w < 10 → 6 − w/2; 10–20 → w/10; > 20 → 2 m. Assumes the plot edge is the right-of-way line, so the centreline sits w/2 beyond it. | BMA 50 |
| Canal strip | along a **canal edge**: 3 m (canal < 10 m wide) or 6 m (≥ 10 m), all heights | Plan 40 |
| Openings | along neighbour edges set to **yes**: 2 m for storeys 1–2 and ≤ 9 m; **3 m from storey 3 upward OR above 9 m, whichever starts lower**. With default floor heights (ground 3.5 m, upper 3.0 m), storey 3 starts at z = 6.5 m, so 3 m applies above 6.5 m. The threshold follows the floor-height assumptions. Edges on **auto** or **no** carry no openings strip in the envelope (a blank wall may stand at the clearance line); the 2 m / 3 m lines are drawn as dashed "windows allowed beyond here" guides, and each design's façades are checked against them. | BMA 54 |
| Clearance | along **all edges**: 1 m (building height ≤ 15 m) or 2 m (> 15 m) | BMA 55 |
| 2:1 plane | points p where 2·(dist(p, centreline_r) + w_r/2) < z, for every public road r within 60 m (conservative: all roads, not only the nearest) | BMA 49 |
| Height | nothing above H_max = 16 m (measured from road level, highest point incl. roof) | Ordinance cl. 5(17) |

The two **building-level regimes** are computed as separate envelopes, because they depend on the whole building:
- the road-setback class (1 vs 2)
- the clearance (≤ 15 m vs > 15 m)

The UI shows the envelope of the regime that holds the selected design, with a toggle to compare. Default view: the "tallest allowed" regime for the chosen type.

**Ground level:** a flat site at road level (Khaosan is flat; no DEM). Stated as an assumption.

## 6. Capacity and the binding constraint
For type T on plot area A, report each limit and take the minimum:

| Limit | Formula |
|---|---|
| FAR (not houses) | 3 × A |
| Use cap | condo/apartment 1,000 m² (plan 31(11)); office 300 m² (ordinance 5(12)); shop 1,000 m² (plan 31(12)); the ordinance's 300 m² cap is for department stores (5(13)) and is **not** applied to an ordinary shop (candidate's decision after checking, 2026-12-04); house: none; hotel: **not permitted** (ordinance 5(4)) |
| Open space | footprint ≤ A − max(OSR 10 % × GFA, BMA 52: 30 % × A residential / 10 % non-residential) |
| Envelope | Σ over floors of the slice area at the floor's top (floors stacked until H_max incl. roof) |

**Binding constraint** = the limit that gives the smallest GFA, highlighted in the UI. Demo lot, condo: "Use cap 1,000 m², not FAR (6,069 m²), open-space-limited envelope (4 × 1,416 = 5,664 m²) or raw envelope (7,312 m² at 4 storeys with openings on auto; 6,207 m² with windows on every edge)". Verified numbers are in §14.

## 7. Design generators (≥ 2 that pass, per type)
Each generator → `Design { floors: {poly, z0, z1, use}[], roof, metrics }`. All floor plates are clipped to the envelope slice at that floor's **top** height (conservative).

| Scheme | Idea | Typical result on Khaosan |
|---|---|---|
| **A. Compact block** | max footprint (envelope ∩ open-space limit), as few floors as needed to reach the target GFA | low and wide; e.g. condo 3 floors, which stays in setback class 1. BMA 50 exempts residential "≤ 3 storeys **or** ≤ 10 m" and ≤ 1,000 m²; 3 storeys at 10.5 m incl. parapet qualifies by storey count. That reading is an assumption to state. |
| **B. Courtyard** | footprint = slice minus a central courtyard (inner offset); good for cross-ventilation and a typical Bangkok shophouse-courtyard type | 4 floors around a planted court |
| **C. Slim bar + garden** | rectangle along the plot's principal axis (min-area bounding rectangle) clipped to the envelope, up to H_max; frees a large garden for the permeable 50 % | 5 floors ≤ 16 m, biggest open space |

**Openings per façade (edges on auto):** each generator marks every façade segment `openings: true|false`. A façade gets windows only where it stands ≥ 2 m (storeys 1–2, ≤ 9 m) or ≥ 3 m (storey 3+ or above 9 m) from the neighbour boundary it faces; closer façades are blank. Every design must keep openings on at least one façade per floor (road side, courtyard or garden), or it fails. Edges set to yes/no by the user override this.

Target GFA = min(binding capacity, the user's optional target). Generators shrink the footprint (inset) or drop floors until `check()` passes. If none can pass, the card says why (e.g. "plot too small: envelope empty above 3 m").

Hotel: no designs; the card explains the ordinance ban and what the plan alone would allow (≤ 50 rooms).

## 8. Checklist (per design)
Each row: **status · measured value · limit · clause · one-line explanation**.

| Check | Rule |
|---|---|
| Use permitted | Ordinance 5 (hotel 5(4)); plan 31 |
| GFA ≤ use cap | Plan 31; ordinance 5(12), 5(13) |
| FAR ≤ 3 | Plan 31 |
| Open space ≥ 10 % of GFA; planted ≥ 50 % of open space | Plan 31 |
| Open space ≥ 30 % / 10 % of land | BMA 52 |
| Height ≤ 16 m incl. roof | Ordinance 5(17) |
| Free-standing building, not row units (no new ห้องแถว/ตึกแถว) | Ordinance 5(10) |
| 2:1 plane at every floor-plate vertex | BMA 49 |
| Road setback by width class | BMA 50 |
| Every façade with openings is ≥ 2 / 3 m from the neighbour boundary it faces; blank façades only need the clearance; ≥ 1 façade with openings per floor | BMA 54 |
| All-round clearance 1 / 2 m | BMA 55 |
| Canal planted strip | Plan 40 |
| Frontage > 1/8 perimeter, within 20 m of the road; or "landlocked" warning | BMA 53 |
| Large building (≥ 15 m and > 1,000 m², or > 2,000 m²) → warning: extra requirements not modelled | BMA def. 101 |
| Parking: units ≥ 60 m² → 1 space each; count shown, layout not modelled | BMA 83–84 |

The checker is **independent of the generators**: it re-measures the final geometry, so generator bugs show up as fails rather than being hidden.

## 9. Live updates and performance
- `compute(state)` is pure and memoised per input slice (plot, edges, type, assumptions). On vertex drag it's throttled to one run per animation frame.
- Cost estimate: ≤ 64 slices × a few clipper ops on a plot of < 30 vertices, a few ms. Move to a Web Worker only if profiling says so.
- Context buildings stay in a static MapLibre `fill-extrusion` layer. Only the plot's Three.js meshes are rebuilt.
- Budget: 60 fps orbiting on a laptop; first load < 3 s (lazy-load the satellite tiles).

## 10. "We will try to break it": edge cases to handle
- Self-intersecting, tiny, sliver or extremely concave plots → validation message, empty-envelope message.
- A plot across a road, over the river, or outside sub-area 1 → warnings.
- Road width edits across the class thresholds (6 / 10 / 20 m) → setbacks visibly jump.
- Switching type → the binding constraint changes; hotel → not permitted.
- Corner plots with two road edges; landlocked plots.
- Undo/redo for plot edits (cheap with Zustand); reset to the demo plot.

## 11. Tests
- **Unit:** setback per width class; 2:1 heights; OSR and open-space maths; Thai unit conversion.
- **Worked examples (fixtures):** a rectangle on a 15 m road; an 800 m² condo case (GFA 1,000, open space 240 m²); the demo lot.
- **Property test:** for 200 random valid polygons × types, every generated design passes `check()`, and its GFA equals the sum of its floor-plate areas.
- **Smoke:** Playwright loads the page, draws a plot, takes a screenshot.

## 12. Milestones (deadline 2026-12-06 14:00 UTC)
| By (UTC) | Milestone |
|---|---|
| Dec 4 ~22:00 | Repo scaffold, Vercel deploy of the empty shell, site-data pipeline, map + 3D context, plot drawing |
| Dec 5 ~08:00 | Envelope engine + tests; envelope rendering; rules panel |
| Dec 5 ~18:00 | Capacity + 3 generators + checklist; live updates end to end |
| Dec 6 ~04:00 | Edge cases, performance, visual polish, satellite toggle, attribution |
| Dec 6 ~10:00 | User writes the doc (one-pager, setup, about); collect transcripts |
| Dec 6 ~12:00 | Submit via MCP (2 h buffer); resubmission allowed until the deadline |

## 13. Assumptions to state in the write-up
1. Zone ศ.1 (map not verifiable from here; low impact, because the use caps that bind are the same in ศ.1 and ศ.2).
2. Plot edges on roads are the right-of-way line; road widths are estimated from building gaps or polygons (editable).
3. Flat site at road level.
4. Hotels: banned for new construction in sub-area 1 (ordinance 5(4)). Existing hotels: buildings and uses from before 1987 may continue (ordinance cl. 10–13), small lodgings may fall outside the Hotel Act, and some may not comply.
5. A shop is not a "department store": the shop type is capped at 1,000 m² (plan 31), not the ordinance's 300 m² (5(13)). Candidate's decision.
6. Openings are decided per façade (blank walls near the boundary, windows where there is room); the user can force any edge to yes/no. Candidate's decision.
7. All roads within 60 m apply the 2:1 rule (conservative vs the literal "nearest road"). Candidate's decision.
8. Demo plot: the vacant lot is assumed to get access to Khaosan Road through the shophouse strip in front of it (labelled on screen). Candidate's decision.
9. Not modelled: parking layout, fire code, EIA, the plan's FAR bonuses, building-control details below envelope level, the 2027 draft plan.

## 14. Verified numbers: demo lot (OSM way 1510189893), computed with shapely in local metres
Use these as test fixtures; the app's engine should reproduce them to within ±1 %.

| Quantity | Value |
|---|---|
| Plot area / perimeter | **2,022.9 m²** (1 rai 1 ngan 5.7 sq wah) / 199.1 m; 8 vertices; valid polygon |
| Inset 1 m / 2 m / 3 m (mitred) | 1,827.9 / 1,641.1 / 1,462.5 m² |
| FAR cap (3 × A) | 6,069 m² |
| Envelope, 4 storeys (3.5 + 3 × 3.0 = 12.5 m, + 1 m parapet = 13.5 m); storeys 1–2 inset 2 m, 3–4 inset 3 m | **6,207 m²** (raw, before open-space limits) |
| Envelope, 5 storeys (3.5 + 4 × 2.8 = 14.7 m, + 1 m = 15.7 m; clearance 2 m because > 15 m) | 7,670 m² |
| Same, **openings on auto** (blank walls allowed; clearance only): 4 storeys = 4 × inset 1 m; 5 storeys = 5 × inset 2 m | 7,311.6 m² / 8,205.5 m² (derived from the verified insets) |
| ↑ The two rows above them are the "all edges = yes" case; keep them as fixtures for that toggle | |
| Condo: required open space max(10 % × 1,000, 30 % × A) | 607 m² → footprint ≤ 1,416 m² |
| Condo binding limit | **use cap 1,000 m²** |
| Khaosan centreline: min distance to lot | 17.7 m → 2:1 limit 2 × (17.7 + 7.5) = 50.5 m, so it doesn't bind (16 m cap binds) |
| Frontage | none in OSM (lot is about 10 m behind Khaosan's south shophouse row). Demo default: the Khaosan-facing edge is marked "frontage via assumed access strip" (visible label); setbacks and the 2:1 plane are still measured to the real Khaosan road line. Without that mark: "landlocked" warning |

Demo plot ring (lon, lat), closed:
`[[100.4968775,13.7583556],[100.4970478,13.7583142],[100.4972147,13.7585158],[100.497289,13.7584793],[100.4974152,13.7586667],[100.4970132,13.7588523],[100.4968246,13.7586099],[100.4969495,13.7584969],[100.4968775,13.7583556]]`
