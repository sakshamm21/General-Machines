# Step 3: Architecture plan

Inputs: `khaosan-rules.md` (rules) and `site-data-and-stack.md` (data, stack). Deploy: Vercel. Repo: public GitHub.
Clock: started 2026-12-04 14:00 UTC, **deadline 2026-12-06 14:00 UTC**.

Revised 2026-12-04 ~16:00 UTC after an external review of this plan. Tags like **(R3)** point to the review item that caused a change; the decision log is in `docs/HANDOFF.md` (D17–D25).

Second review 2026-12-04 ~17:00 UTC (clauses re-read in the Thai texts, corner-site numbers re-run). Tags like **(V3)** point to items in `docs/HANDOFF.md` → "Second review"; decisions P1–P4 were accepted as D26–D29.

## 1. Shape of the app

```
┌──────────────────── header: plot name · area (m² / rai-ngan-wah) · zone badge ศ.1 [ศ.2] ─────────────────────┐
│ LEFT PANEL (inputs)       │            MAP + 3D (MapLibre fill-extrusion)          │ RIGHT PANEL (results) │
│ • Presets / draw / edit   │  basemap (vector / satellite toggle)                   │ • Rules that apply    │
│ • Edge list: kind, road,  │  context buildings (measured vs estimated tone)        │   (value + clause)    │
│   width, openings a/y/n   │  sub-area 1 boundary ("rules valid here")              │ • Capacity: which     │
│ • Building type           │  plot outline, edge labels, setback guide lines        │   limit binds         │
│ • Assumptions (floor hts, │  allowed envelope (translucent bands)                  │ • Designs A/B/C cards │
│   target GFA)             │  selected design massing (floor by floor)              │ • Checklist per design│
└───────────────────────────┴────────────────────────────────────────────────────────┴───────────────────────┘
```
Everything on the right recomputes on every input change: vertex drag, width edit, type switch. No reload, no "compute" button.

**Interaction (R5):** the map is for drawing and dragging vertices only (terra-draw owns map clicks). Edges are tagged from the **left-panel edge list**: hovering a row highlights that edge on the map; each row sets kind (road / canal / neighbour), the road and its width, and openings (auto / yes / no). While a vertex is being dragged, the design massing fades to ~20 % opacity so the ground handles stay visible.

**Each rule visibly changes it (V1).** The brief asks that "each rule visibly changes" the allowed space, so every forbidden region the engine subtracts keeps a `ruleId` (BMA 50 setback on Khaosan, BMA 55 clearance, BMA 54 windows, BMA 51 splay, BMA 52(7) rear walkway, plan 40 canal strip, 2:1, 16 m cap). The map draws them as ground-level hatched fills, one colour per rule; hovering a rule row in the right panel highlights the area it removes; and the rules list shows **what each rule costs** in m² of footprint (area removed by that rule alone, and the order they're applied in). The engine already computes each strip separately, so this is cheap, and it is the clearest answer to the brief.

**Presets (R10, D22):** 1 = the Khaosan × Tanao corner site (default, §14a); 2 = the vacant lot behind Khaosan, landlocked (§14b); "draw your own" from scratch.

## 2. Code structure

```
pipeline/                     offline, run once, output committed
  build-site-data.ts          OSM json → osmtogeojson → public/data/*.geojson
src/
  geo/        project.ts      lon/lat ↔ local metres (tangent plane at the site centre)
              poly.ts         area, perimeter, offsets, booleans (sync pure-JS Clipper), distances
  site/       loadSite.ts     load buildings, roads, canals, zone boundary, presets
              classifyEdges.ts auto-tag each plot edge: road / canal / neighbour (+ user override)
  rules/      zone.ts         data-driven rule table with clause citations (ศ.1 default, ศ.2 switch; ordinance; BMA)
              buildingTypes.ts residential (condo/apartment) | house | shop | office | hotel → use caps, triggers
  engine/     envelope.ts     plot + edges + type → allowed space (slices → bands, per regime)
              capacity.ts     max GFA per limit (coupled open space) → binding constraint
              designs/*.ts    generators → Design (floors[], facades[], openSpace, plantedZone, roof, metrics)
              check.ts        Design → checklist rows (pass / fail / warn / info / n.a.)
              compute.ts      single pure entry point: State → Result (memoised); may return "infeasible" + reason
  scene/      MapView.tsx     MapLibre map, layers, terra-draw
              massing.ts      Result → GeoJSON for fill-extrusion (envelope bands, design floors)
  ui/         panels, edge list, cards, checklist, legend, attribution
  state/      store.ts        Zustand: plot, edges, type, zone, assumptions, selectedDesign
tests/        engine unit tests, worked examples, property tests, Playwright smoke
```
**Principle:** `engine/` is pure TypeScript with no DOM or map dependency, so it's fully unit-testable. The UI only renders `Result`.

## 3. Site data pipeline (offline) (R1)
1. **Buildings:** run the OSM extract through `osmtogeojson`, so `type=multipolygon` relations (9 building relations in the extract, e.g. City Hall, the Supreme Court) and their holes come out right. Keep `building=*` footprints; **drop `building:part`** (11 ways) to avoid double extrusions.
   - Attributes: `levels`, `height_m`, `estimated: bool`, `kind`.
   - height = levels × 3.3 m (+ 1 m roof allowance) if known; otherwise the median levels of the 8 nearest buildings with known levels, then a type default (house 2, commercial/retail 3, temple: a single 10 m volume).
2. **Roads: public-road whitelist.** Only these count as public roads (ถนนสาธารณะ) for setbacks, the 2:1 rule and auto-classification:
   - `highway` = primary, secondary, tertiary (+ `_link`), unclassified, residential, living_street
   - named `highway=pedestrian` **lines** (never `area=yes` rings)
   - `highway=service` with `service=alley`, or named, and `access` not private/no
   - **Excluded:** footway, path, steps, cycleway, construction, `service=driveway` (44) and `parking_aisle` (47), `access=private`, unnamed untagged `service` ways, and every `area=yes` polygon (area polygons are used only to measure width, e.g. Khaosan's 14.7 m). Many real sois are unnamed `service` ways or footways; the user can tag such an edge as a road by hand.
   - **Dual carriageways:** Ratchadamnoen Klang (15 one-way pieces) and any other road mapped as two one-way carriageways are collapsed into **one logical centreline** (the midline between the carriageways) carrying the full right-of-way width (60 m). Never give each carriageway the full width.
   - Attributes: `width_m`, `width_source` (`osm` | `polygon` | `gap_p25` | `manual`). Seed table in `site-data-and-stack.md`.
3. **Canals:** centreline plus width from the water area.
4. **Zone boundary:** sub-area 1 polygon from OSM geometry: Khlong Rop Krung + Phra Sumen Rd (NE), Chao Phraya (NW), Ratchadamnoen Klang (S), Chao Fa Rd (SW).
5. **Presets:** `docs/research/data/demo_plot_corner.geojson` (default) and `demo_plot.geojson` (vacant lot), copied with their edge tags.
6. Round output coordinates to 6 decimals (about 0.1 m) for context data; keep 7 for presets.

Output about 1 MB of GeoJSON in `public/data/`, loaded once.

## 4. Inputs → model
- **Plot:** a polygon (lon/lat) from terra-draw, projected to local metres and normalised to counter-clockwise winding. Validation: simple (no self-intersection), area ≥ 50 m², inside sub-area 1 (warn otherwise), overlap with road areas (warn).
- **Edges:** each plot edge gets `kind ∈ {road, canal, neighbour}` plus `roadId` / `width`.
  - **Auto-classification (R2):** an edge is a road edge for road r only if all of these hold:
    - its midpoint is within (w_r / 2 + 3 m) of r's centreline
    - it is roughly parallel to r (< 30°)
    - its **outward normal faces the road** (n · v_toRoad > 0)
    - the segment from the edge midpoint to the nearest point on r does **not cross the plot's interior**

    The same rules apply for canals; anything else is a neighbour edge.
  - The user can override every edge from the edge list, so the brief's "the road it faces" is explicit.
  - A plot with no road edge is valid but flagged "no direct public-road frontage" (BMA 52(6)/53).
- **Building type (R9):** residential (condo / apartment, อาคารอยู่อาศัยรวม; identical rules, so one type), detached house, shop, office, hotel (not permitted, explained).
- **Assumptions (editable, with defaults):**
  - floor-to-floor: ground 3.5 m; residential upper 3.0 m; commercial upper 3.6 m
  - roof allowance: 1.0 m parapet (flat) or Thai pitched roof (≈ 2.5 m to ridge)
  - openings per neighbour edge: **auto** (default) / yes / no (D13b)
  - average unit size (residential): 35 m² → unit count and parking
  - optional target GFA (defaults to the legal capacity)
- **GFA convention (R6):** GFA = the sum of the areas of all enclosed floor plates, circulation included; open roof terraces, parapets and parking layout excluded. Stated in the UI and the write-up.
- **Zone switch (R11, D23):** ศ.1 (default) / ศ.2. It changes FAR (3 → 4) and OSR (10 % → 7.5 %), and **one use cap (V3):** in ศ.2 a shop may reach 2,000 m² if the plot has a side ≥ 16 m on a road with ≥ 16 m right-of-way (plan 32(12) with the clause 36(3) access test). In sub-area 1 that means Ratchadamnoen Klang (60 m), Phra Sumen (23 m) and Chakrabongse (17 m) frontages. The office cap stays 300 m² (the ordinance binds), residential stays 1,000 m², hotels stay banned.

## 5. Allowed space (envelope) algorithm

**Representation:** a stack of horizontal **slices** every Δz = 0.25 m from 0 to H_max = 16 m. Each slice is a (multi)polygon, the region where any point at that height is legal. Adjacent identical slices merge into **bands**. Slices are only used for 2D clipping and area integration; they are never lofted (R4).

The slice at height z = plot − ⋃ (forbidden regions), where:

| Constraint | Forbidden region at height z | Source |
|---|---|---|
| Road setback | along each **road edge**, distance s(w, class) **from that plot edge** (the plot edge is the right-of-way line by definition, so the user's drawing wins over our width-model geometry). Class 1 (all buildings): w < 6 → 3 − w/2. Class 2 (building > 2 storeys or > 8 m, commercial, large; exempt: residential ≤ 3 storeys **and** ≤ 10 m **and** ≤ 1,000 m², strict reading, D19): w < 10 → 6 − w/2; 10–20 → w/10; > 20 → 2 m | BMA 50 |
| Corner splay | at a vertex between two road edges with interior angle < 135° where **at least one** of the two roads is 3–8 m wide (conservative reading, D20): the triangle cut by a 4 m line at equal angles to both road lines; all heights | BMA 51 |
| Canal strip | along a **canal edge**: 3 m (canal < 10 m wide) or 6 m (≥ 10 m), all heights | Plan 40 |
| Openings | along neighbour edges set to **yes**: 2 m for storeys 1–2 and ≤ 9 m; **3 m from storey 3 upward OR above 9 m, whichever starts lower** (default floors: from z = 6.5 m). Edges on **auto** or **no** carry no openings strip (a blank wall may stand at the clearance line); the 2 m / 3 m lines are drawn as dashed "windows allowed beyond here" guides | BMA 54 |
| Clearance | along **all edges**: 1 m (building ≤ 15 m) or 2 m (> 15 m). (Houses ≤ 300 m² are exempt and may put a blank wall < 1 m from the boundary, BMA 55 ¶1 / 56; the tool keeps 1 m for houses too, conservative.) | BMA 55 |
| Rear walkway (shop, office) **(V4)** | commercial buildings (อาคารพาณิชย์ = commerce or business services, so both shop and office) need an uncovered walkway ≥ 2 m behind the building. A 3-road corner has no single "rear", so the tool applies 2 m along **every neighbour edge** (conservative reading); all heights | BMA 52(7) |
| 2:1 plane | points p where z > 2 · (distance from p to the opposite right-of-way line of road r), for every public road r within 60 m (D13c). For a road edge the opposite line is the plot edge pushed out by w; for other roads it is centreline + w/2. **Pre-filter:** only roads with d_min < H_max/2 − w/2 can bind | BMA 49 |
| Height | nothing above H_max = 16 m, measured from road level to the highest point incl. parapet or ridge | Ordinance 5(17); BMA def. 5(7) |

**Edge strips are capsules, not rectangles (R3).** Each edge's forbidden region is the edge *segment* buffered by its distance d with **round ends**. At a convex corner the round end falls outside the plot and disappears; at a reflex (inward) corner it removes exactly the points closer than d to the corner vertex. Rectangular strips leave a gap there: a point 0.5 m × 0.5 m from the inner corner is only 0.71 m from the boundary, and the independent checker would fail our own designs. Implementation: Clipper offset of open paths with round ends, integer scale 1e4 (0.1 mm), arc tolerance 0.02 m, round joins (no mitre spikes).

**Geometry library (R3):** a **synchronous, pure-JS** Clipper port, so `compute(state)` stays a pure sync function (no WASM init). Candidates to verify on npm at scaffold time: a Clipper2 TypeScript port, or Clipper1's `clipper-lib` (has `ClipperOffset` with round open ends). Pick one, pin the version, and record it in CLAUDE.md.

**The 2:1 rule almost never binds here (R4, D21).** At the setback line the limit is 2 × (setback + w): class 2 on a road under 10 m gives 2 × (6 − w/2 + w) = 12 + w, so it is below 16 m only if w < 4 m, and then only as a chamfer under 1 m deep. Class 1 buildings are ≤ 8 m (or ≤ 10 m residential) and stay under the limit on any road ≥ 2 m. On Khaosan and every named road it never binds; the 16 m cap and the setbacks do. The engine still evaluates it (a user can type a 3 m soi width), but it's the exception, not the main visual.

**Building-level regimes (R12):** three are possible (class 1 can't exceed 15 m):

| Regime | Setbacks | Clearance |
|---|---|---|
| R1 | class 1 (≤ 2 storeys and ≤ 8 m, or exempt residential); **never for shop or office**, which are อาคารพาณิชย์ and always class 2 (V4) | 1 m |
| R2 | class 2, building ≤ 15 m | 1 m |
| R3 | class 2, building > 15 m | 2 m |

Each is computed as its own envelope; the UI shows the regime of the selected design, with a toggle to compare. When R2 gives more area than R3 (the "15 m cliff": going above 15 m doubles the clearance), the capacity card says so.

**Compute at breakpoint heights, not every 0.25 m (V6).** Without the 2:1 plane, every edge distance is constant between a few heights: 6.5 m / 9 m (windows), 15 m (clearance), each floor top, and 16 m. So compute one slice per interval between breakpoints, and add 0.25 m slices only inside the height range where a 2:1 road passes the pre-filter. That's usually 3–5 polygon operations instead of 64, per regime, which keeps vertex dragging smooth and the property test fast.

**Ground level:** a flat site at road level (Khaosan is flat; no DEM). Stated as an assumption.

**Rendering (R4, R5, D17):** MapLibre `fill-extrusion` for everything 3D:
- **Context buildings:** opaque, tone by measured vs estimated height.
- **Envelope:** each band is a feature with `fill-extrusion-base` = z0 and `fill-extrusion-height` = z1, in a translucent layer. Where the 2:1 plane binds, the 0.25 m slices show as fine terraces, which reads as a slope at map scale.
- **Selected design:** one feature per floor (z0 to z1 − 0.15 m) over a thin dark slab, so floor lines read without line geometry.
- **Plot outline, edge colours, setback and window guide lines:** ground-level line layers.

**Layer order and coplanar faces (V5).** Translucent `fill-extrusion` draws a depth pre-pass first, so anything drawn *after* it and behind its front faces disappears. Order the layers: context buildings → design floors → envelope (translucent, last). Scheme A fills the envelope exactly, so their walls are coplanar and will z-fight; render the envelope 0.05 m outset and 0.05 m taller than the engine geometry (display only), or fade the envelope to an outline-like low opacity while a design is selected. The M1 spike must show both cases (design inside envelope, and design flush with it) before the engine work starts.

No custom WebGL layer, so none of the float-precision, shared-state, depth-order or GPU-memory risks. Limitations accepted: opacity is per layer, and there are no 3D outlines. A Three.js custom layer is optional M4 polish only, and if added follows the R5 contract: local-metre meshes around a Float64 origin, matrices combined in JS Float64, `renderer.resetState()` every frame, opaque then translucent draw order, `.dispose()` on replaced geometry, and a pinned MapLibre version (the v4 vs v5 `render` signature).
- **Basemap:** OpenFreeMap `liberty` with its own building layers hidden (both the 2D fill and the 3D extrusion; check the layer ids at scaffold time). Set `maxBounds` around the extract bbox and `minZoom` ≈ 14.5, so nobody pans into an unmodelled void.

## 6. Capacity and the binding constraint (R6)
For type T on plot area A, with N floors (N from 1 to the most that fit under H_max at the floor heights), compute each limit and take the minimum; report the best N:

| Limit | Formula |
|---|---|
| FAR (not houses) | 3 × A (ศ.2: 4 × A) |
| Use cap | residential 1,000 m² (plan 31(11)); office 300 m² (ordinance 5(12)); shop 1,000 m² (plan 31(12); the ordinance's 300 m² is for department stores, 5(13), D13), **2,000 m² in ศ.2 with ≥ 16 m frontage on a ≥ 16 m road** (plan 32(12), 36(3), V3); house: none; hotel: **not permitted** (ordinance 5(4)). The plan caps shop and office by "operating area" (พื้นที่ประกอบการ), not total floor area; the tool applies the cap to GFA, which is conservative |
| Open space, both conditions | footprint F ≤ (1 − r₅₂) × A, with r₅₂ = 30 % residential / 10 % other (BMA 52); **and** A − F ≥ 10 % × GFA (plan OSR; 7.5 % in ศ.2; not houses). For N equal floors: F ≤ min((1 − r₅₂) A, A / (1 + 0.10 N)) |
| Envelope | Σ over floors of the slice area at the floor's top, in the regime that height implies |

**Binding constraint** = the limit that gives the smallest GFA, highlighted in the UI.
- Corner site (§14a), residential: "use cap 1,000 m², not envelope (4 × 386.7 = 1,547 m²) or FAR (1,764 m²)".
- House: no FAR or OSR, so the envelope and the 30 % open space are the only limits; the card says this plainly. The target GFA input lets the user set a realistic house size.

## 7. Design generators (≥ 2 that pass, per type) (R7, R9)
Each generator → `Design { floors: {poly, z0, z1, use}[], facades: {segment, floor, openings}[], openSpace, plantedZone, roof, metrics }`. Floor plates are clipped to the envelope slice at that floor's **top** height (conservative).

- **Floor count is computed, not fixed (R7.2):** maxFloors = floor((H_max − roof − ground) / upper) + 1. At the defaults (3.5 / 3.0 / 1.0 m) that is 4 residential floors (13.5 m). 5 floors need upper floors ≤ 2.875 m.
- **Front-anchored (R9.1):** a footprint starts at the main road edge's setback line and grows into the plot. The depth is binary-searched until the area meets the target footprint, leaving the rear as garden. This also satisfies BMA 53, which is measured on the building (§8). Uniform inset shrinking is not used (it puts a small building in the middle of the lot, far from the road).
- **Guards (R9.2):** wing depth ≥ 4.0 m; courtyard ≥ 3.5 m across; keep only the largest connected component; drop slivers < 25 m² or < 3.5 m wide.
- **Infeasible is an answer:** if nothing fits, the generator returns `infeasible` with a reason (e.g. "plot too narrow: envelope is 2.1 m wide above 6.5 m"), and the card shows it.

| Scheme | Idea | Fallback |
|---|---|---|
| **A. Compact block** | front-anchored, max footprint (envelope ∩ open-space limit), as few floors as reach the target GFA. If it can stay ≤ 3 storeys **and** ≤ 10 m (incl. parapet) as residential ≤ 1,000 m², it uses class 1 setbacks, which hold under either reading of the clause 50 "or" (D19). **(V7)** At the default heights 3 storeys are 3.5 + 3.0 + 3.0 + 1.0 = **10.5 m**, so this branch never fires; the low-rise variant uses a 3.0 m ground floor (3 × 3.0 + 1.0 = 10.0 m) and says so on the card. On the corner site that gives F ≤ 411.7 m² (BMA 52 30 %) × 3 = 1,235 m² ≥ the 1,000 m² cap, so it is a real, lower and wider alternative to the 4-storey class 2 block | none needed |
| **B. Court** | front wing on the road + rear wing, with a planted court between (≥ 3.5 m deep), joined on one side (U or L) | if the court doesn't fit: front block + side court (L) so it stays different from A |
| **C. Bar + garden** | a bar along the main road edge, 8–12 m deep, as many floors as allowed, largest garden behind (best for the 50 % planted share) | narrower bar, fewer floors |

**Openings per façade (edges on auto):** each façade segment is marked `openings: true|false`. A façade gets windows only where it is ≥ 2 m (storeys 1–2, ≤ 9 m) or ≥ 3 m (storey 3+ or above 9 m) from the neighbour boundary it **faces**. Closer façades are blank. Window zones on front and rear façades stop 2 / 3 m short of the side boundaries (R8.5). Every floor keeps openings on at least one façade (road side, court or garden).

**Planted zone (R6):** open space = plot − ground footprint. The planted zone = open space − a 3 m access path from the main road edge to the entrance − any parking strip. It is a real polygon that the checker measures.

Hotel: no designs; the card explains the ordinance ban and what the plan alone would allow (≤ 50 rooms).

## 8. Checklist (per design)
Each row: **status · measured value · limit · clause · one-line explanation**. Status is pass / fail / warn / info; a requirement the tool doesn't model is shown as **info**, never as a fake pass.

| Check | Rule |
|---|---|
| Use permitted | Ordinance 5 (hotel 5(4)); plan 31 |
| GFA ≤ use cap | Plan 31; ordinance 5(12) |
| FAR ≤ 3 (ศ.2: 4) | Plan 31 / 32 |
| Open space ≥ 10 % of GFA (ศ.2: 7.5 %) | Plan 31 / 32 |
| Planted zone ≥ 50 % of the open space, measured on `plantedZone`. Reading decided (D28): 50 % of the open space **provided** (A − F); the row also shows the OSR-required figure. The text says "ร้อยละห้าสิบของพื้นที่ว่าง" (50 % of *the open space*), which can mean the open space provided (A − F, stricter) or the OSR-required amount; the plan so far used the required amount | Plan 31 |
| Open space ≥ 30 % / 10 % of land | BMA 52 |
| Height ≤ 16 m to the highest point (parapet / ridge) | Ordinance 5(17); BMA def. 5(7) |
| Free-standing building, not row units (no new ห้องแถว/ตึกแถว) | Ordinance 5(10) |
| 2:1 plane at every floor-plate vertex at the floor's top | BMA 49 |
| Road setback by width class, measured from each road edge | BMA 50 |
| Corner splay kept free at qualifying corners | BMA 51 |
| Each façade with openings ≥ 2 / 3 m from the neighbour boundary it faces (outward normal · direction to that boundary > 0.2); ≥ 1 façade with openings per floor | BMA 54 |
| All-round clearance 1 / 2 m | BMA 55 |
| Canal planted strip | Plan 40 |
| Building's road-facing side > 1/8 of the **building's** outer perimeter and within 20 m of the road, measured on the ground-floor polygon (R8.2). If that fails, or the plot is landlocked, BMA 52(6) applies **(V8)**: shop, office and any building > 2 storeys or > 8 m need a front open space ≥ 6 m wide (≥ 12 m if > 3 storeys), continuous along ≥ 1/6 of the building perimeter, linked by a ≥ 6 m internal road to a public way. **Residential ≤ 3 storeys is exempt.** So on landlocked preset 2, a ≤ 3-storey residential design passes this row and a 4-storey one fails it (the access road can't be modelled) | BMA 53, 52(6) |
| Rear walkway ≥ 2 m, uncovered (shop, office) | BMA 52(7) |
| Large building (> 2,000 m², or ≥ 15 m **to the roof deck** / top of the top-storey wall for pitched roofs, and > 1,000 m²) → warning: extra requirements not modelled (R8.4: this definition measures height differently from the 16 m cap) | BMA def. 101 |
| Parking: units ≥ 60 m² → 1 space each; count shown, layout not modelled (info) | BMA 83–84 |

The checker is **independent of the generators**: it re-measures the final geometry, so generator bugs show up as fails rather than being hidden.

## 9. Live updates and performance
- `compute(state)` is pure and memoised per input slice (plot, edges, type, zone, assumptions). On vertex drag it's throttled to one run per animation frame.
- Cost: ≤ 64 slices × a few Clipper ops on a plot of < 30 vertices, a few ms. Move to a Web Worker only if profiling says so.
- Context buildings sit in a static `fill-extrusion` layer; only the envelope and design sources get `setData` on change (no GPU objects to leak).
- Budget: 60 fps orbiting on a laptop; first load < 3 s (lazy-load the satellite tiles).

## 10. "We will try to break it": edge cases to handle
- Self-intersecting, tiny, sliver or extremely concave plots → validation message, or an `infeasible` design card with the reason.
- L- and U-shaped plots (reflex corners) → capsule strips keep the envelope legal (§5).
- A plot across a road, over the river, or outside sub-area 1 → warnings.
- A plot next to a driveway, parking aisle or footway → not a road unless the user tags it.
- Plots near Ratchadamnoen Klang → one logical centreline, so no doubled road zone.
- Road width edits across the class thresholds (6 / 10 / 20 m) → setbacks visibly jump; a soi set below 4 m → the 2:1 chamfer appears.
- Switching type or zone → the binding constraint changes; hotel → not permitted; a shop on Ratchadamnoen Klang in ศ.2 → cap 2,000 m² (V3).
- Corner plots (splay), three-road plots (preset 1), landlocked plots (preset 2).
- Undo/redo for plot edits (cheap with Zustand); reset to a preset.

## 11. Tests
- **Unit:** setback per width class; corner splay; rear walkway for shop/office; ศ.2 shop cap with and without a ≥ 16 m frontage; rule attribution (the per-rule m² add up to plot − envelope when rules don't overlap); 2:1 heights; coupled OSR / open-space maths; Thai unit conversion; edge classification (a rear edge parallel to the road is *not* tagged road; dual carriageway counted once).
- **Reflex-corner test:** for an L-shaped plot, no point of any envelope slice is closer to a boundary than that edge's required distance.
- **Worked examples (fixtures):** a rectangle on a 15 m road; the 800 m² residential case (GFA 1,000, open space 240 m²); both presets (§14).
- **Property test (R9.4):** for 200 random valid polygons × permitted types, each result is **either** a set of designs that all pass `check()` with |GFA − Σ floor areas| < 0.01 m², **or** an explicit `infeasible` status with a non-empty reason.
- **Smoke:** Playwright loads the page, loads both presets, drags a vertex, takes a screenshot.

## 12. Milestones (adopted 2026-12-04, D24; deadline 2026-12-06 14:00:34 UTC)
| Window (UTC) | Milestone |
|---|---|
| Dec 4 16:00–22:00 | **M1 de-risk:** scaffold, Vercel deploy of the shell, pipeline (osmtogeojson, road whitelist, merged dual carriageway, both presets), map + context extrusions, **a fill-extrusion spike on the corner preset (one translucent band + one design stack, both inside and flush with the band, V5)**, terra-draw drawing, edge list. Also (10 min, V9): share the first research transcript and open its link in a private window, so a sign-in wall is found now, not at submission |
| Dec 4 22:00 – Dec 5 06:00 | **M2 engine:** geometry library, capsule strips, classifier, 3 regimes, splay, coupled capacity; unit tests vs §14; live envelope |
| Dec 5 06:00–12:00 | **M3 vertical slice:** generators A + C (front-anchored), independent `check.ts`, right panel, rule attribution (V1), live updates, deployed; the property test (moved up from M4, V10, because it's what finds the breakages the judges will find). **Submittable from here:** the candidate puts a skeleton doc with all seven headings and the live/repo links in place, and does a first `submit_application` (V9). Resubmission is allowed, and this proves the four links pass the server's check a day early |
| Dec 5 12:00–20:00 | **Rest, 8 h** (shift it to your night; keep the length) |
| Dec 5 20:00 – Dec 6 04:00 | **M4 depth:** scheme B, ศ.1/ศ.2 switch (with the shop cap, V3), 15 m-cliff note, satellite toggle, drag fade, Playwright, performance check, **client-ready pass** (empty / invalid / infeasible states, legend, attribution, a 1366×768 laptop screenshot check); Three.js polish only if everything else is done. **Feature freeze at 04:00** |
| Dec 6 04:00–10:00 | **M5 write-up (candidate)** while fresh: one-pager, setup answers, transcript note; export transcripts; check all links open without sign-in |
| Dec 6 10:00–12:00 | Submit via MCP (2–4 h buffer); resubmission allowed until the deadline |

## 13. Assumptions to state in the write-up
1. Zone ศ.1 (map not verifiable from here; low impact, because the use caps that bind are the same in ศ.1 and ศ.2, except a shop with ≥ 16 m frontage on a ≥ 16 m road, which may reach 2,000 m² in ศ.2). The app has a ศ.2 switch.
2. A plot edge tagged "road" is the right-of-way line; setbacks are measured from it. Road widths are estimates (building gaps or polygons) and editable.
3. "Public road" = the OSM whitelist in §3; driveways, parking aisles, footways and unnamed service ways are not, unless the user tags them.
4. Flat site at road level.
5. Hotels: banned for new construction in sub-area 1 (ordinance 5(4)). Existing hotels: buildings and uses from before 1987 may continue (ordinance cl. 10–13), small lodgings may fall outside the Hotel Act, and some may not comply.
6. A shop is not a "department store": the shop type is capped at 1,000 m² (plan 31), not the ordinance's 300 m² (5(13)). Candidate's decision.
7. Openings are decided per façade (blank walls near the boundary, windows where there is room); the user can force any edge to yes/no. Candidate's decision.
8. All roads within 60 m apply the 2:1 rule (conservative vs the literal "nearest road"). Candidate's decision. In practice it binds only on lanes under about 4 m.
9. Clause 50 exemption read strictly: residential ≤ 3 storeys **and** ≤ 10 m **and** ≤ 1,000 m².
10. Clause 51 splay applied when at least one of the two corner roads is 3–8 m wide (conservative).
11. GFA = all enclosed floor plates (circulation included).
12. Default demo site: five existing buildings at the Khaosan × Tanao corner assumed assembled into one 588 m² site.
13. Shop and office are commercial buildings (อาคารพาณิชย์): always class 2 setbacks, and a 2 m rear walkway applied along every neighbour edge (BMA 52(7); conservative where "rear" is unclear).
14. Shop and office caps are applied to GFA, though the plan words them as operating area (conservative).
15. Not modelled: parking layout, fire code, EIA, the plan's FAR bonuses, building-control details below envelope level, the 2027 draft plan, plan clause 40's 2 m strip on listed roads (an erratum of 9 Oct 2013 says the list is in the annex to the open-space map, which isn't in the text we have).

## 14. Verified numbers (computed with shapely in local metres)
Use these as test fixtures; the app's engine should reproduce them to within ±1 %. Distances to boundaries are exact (round joins / capsule strips).

### 14a. Preset 1 (default): Khaosan × Tanao corner site
`docs/research/data/demo_plot_corner.geojson` is the convex hull of OSM building ways 134008757 (S.P. Silver), 1510184028, 1510184375, 1510184374 and 1510184373 (four shophouses), simplified 0.3 m. The union of the footprints is 548.5 m²; the hull adds the 1.6 m passage between them. Imagery check: `img/demo_plot_corner.jpg`.

| Quantity | Value |
|---|---|
| Plot area / perimeter | **588.1 m²** (0 rai 1 ngan 47.0 sq wah) / 103.3 m; 6 vertices |
| Edges (CCW from the first ring vertex) | 0 Tanao 8.33 m · 1 Tanao 6.36 m · 2 Khaosan 30.74 m · 3 neighbour (party wall with OSM way 1510184372) 20.54 m · 4 soi 20.21 m · 5 soi 17.08 m |
| Road widths | Khaosan 14.7 m · Tanao 11 m · Soi Damnoen Klang Nuea **5 m ⚠️** (building gaps 5.4–7.0 m along the plot; floor of the low end) |
| Class 2 setbacks | Khaosan 1.47 m · Tanao 1.10 m · soi 3.50 m (6 m from centreline) · neighbour 1.0 m clearance |
| Envelope slice R2 (class 2, ≤ 15 m) | **386.7 m²** |
| Envelope slice R3 (class 2, > 15 m, 2 m clearance on every edge) | 348.1 m² |
| Envelope slice R1 (class 1: clearance 1 m everywhere; soi ¶1 = 0.5 m < 1 m) | 488.8 m²; with the BMA 51 splay at vertex 0 (soi × Tanao, 88.9°; legs 2.86 m; 4.08 m²) **488.4 m²** |
| Splay in R2 | no effect (inside the 3.5 m soi setback) |
| FAR cap (3 × A) | 1,764.3 m² |
| Residential: open space max(30 % × A, 10 % × 1,000) | 176.4 m² → F ≤ 411.7 m², but the envelope gives F ≤ 386.7 m² |
| Residential: envelope GFA at 4 storeys (13.5 m) | 1,546.8 m² |
| Residential binding limit | **use cap 1,000 m²** (then envelope 1,547, FAR 1,764) |
| Residential, class 1 low-rise variant (V7): 3 × 3.0 m + 1.0 m parapet = 10.0 m | F ≤ min(R1 488.4, 30 % open space 411.7) = 411.7 m² → 3 floors = 1,235 m² → use cap 1,000 m² binds |
| Shop (class 2 always; BMA 52(7) 2 m on the neighbour edge, V4) | slice **371.6 m²** (re-run 2026-12-04 ~17:00, ±0.1 %); F ≤ 90 % × A = 529 m², so envelope binds the footprint; 3 floors = 1,115 m² → use cap 1,000 m² binds |
| 2:1 on the soi (class 2) | limit at the setback line = 2 × (3.5 + 5) = 17.0 m → doesn't bind. At w = 4 m: 16.0 m (just touches). At w = 3 m: 15.0 m → a 0.5 m chamfer; R2 slice before the 2:1 = 352.3 m² |

### 14b. Preset 2: vacant lot (OSM way 1510189893), landlocked
| Quantity | Value |
|---|---|
| Plot area / perimeter | **2,022.9 m²** (1 rai 1 ngan 5.7 sq wah) / 199.1 m; 8 vertices; valid polygon |
| Inset 1 m / 2 m / 3 m, exact (round joins) | **1,828.2 / 1,642.1 / 1,464.6 m²** (mitred, slightly conservative at the reflex corners: 1,827.9 / 1,641.1 / 1,462.5) |
| FAR cap (3 × A) | 6,069 m² |
| Envelope, openings on auto, 4 storeys (13.5 m, 1 m clearance) | 4 × 1,828.2 = **7,312.8 m²** |
| Envelope, all edges = yes, 4 storeys (storeys 1–2 at 2 m, 3–4 at 3 m) | 2 × 1,642.1 + 2 × 1,464.6 = 6,213.4 m² |
| Residential: open space max(10 % × 1,000, 30 % × A) | 607 m² → F ≤ 1,416 m² |
| Residential binding limit | **use cap 1,000 m²** |
| Khaosan centreline: min distance to lot | 17.7 m → 2:1 limit 2 × (17.7 + 7.35) ≈ 50 m, doesn't bind |
| Frontage | none: the lot is about 10 m behind Khaosan's south shophouse row; no road edge, so no road setback; checklist warns "no direct public-road frontage" (BMA 52(6)/53) |

Ring (lon, lat), closed:
`[[100.4968775,13.7583556],[100.4970478,13.7583142],[100.4972147,13.7585158],[100.497289,13.7584793],[100.4974152,13.7586667],[100.4970132,13.7588523],[100.4968246,13.7586099],[100.4969495,13.7584969],[100.4968775,13.7583556]]`
