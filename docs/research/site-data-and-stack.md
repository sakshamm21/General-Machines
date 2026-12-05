# Step 2: Site data and stack (decisions)

2026-12-04. Zone decision: **ศ.1** (the stricter of the two; the official map can't be reached from this environment).

## 1. Site data: what was tried, what was found

| Source | Access from here | Finding | Decision |
|---|---|---|---|
| Overpass API (overpass-api.de and 2 mirrors) | ❌ main server: connection reset ×2; mirrors: server-side DB error | n/a | Use the OSM API instead |
| OSM API `map.json` (bbox 100.4905,13.7535 to 100.5040,13.7650) | ✅ 7.3 MB | 2,939 buildings, 1,086 highway ways, canals | **Primary source** (ODbL, attribution required) |
| Overture Maps buildings 2026-11-18 (via DuckDB, anonymous S3) | ✅ | 3,918 footprints (+901 Google ML, +194 Microsoft ML) but **no extra heights** | **Rejected the ML footprints:** imagery overlay shows false positives on a vacant lot and a car park (`img/overture_ml_false_positives.jpg`) |
| Esri World Imagery z19 | ✅ | OSM footprints align with imagery to about 1–2 m (`img/osm_over_imagery_khaosan.jpg`) | Used for validation; optional satellite toggle in the app, with attribution |
| OpenFreeMap vector tiles (style `liberty`) | ✅ no API key | Basemap; its 3D buildings come from the same OSM data | Basemap, with its building layer hidden (we draw our own) |
| BMA / DOL government GIS | ❌ geo-blocked (403 or reset) | n/a | Rules and zone data **bundled in the app**, no live government calls |

### Data quality
- **Heights:** 1 building with `height`, **22 % with `building:levels`** (mostly 2–5 floors). The other 78 % must be estimated.
  - Plan: height = levels × 3.3 m where known. Otherwise take the median levels of the k nearest buildings with known levels, plus a type default (house 2, commercial/retail 3, temple: single tall storey).
  - **Estimated buildings are rendered in a lighter tone** and the legend says so.
- **Road widths:** 33 of 1,086 ways have `width`; **none of the key roads do.**
  - Method: perpendicular rays to the first building on each side, every 5 m (`scripts/roadwidth.py`). The building gap is an **upper bound** on the legal right-of-way (เขตทาง), so use the **25th percentile**.
  - Check: Khaosan's OSM pedestrian-area polygon gives **14.7 m** (width ≈ 2 × area ÷ perimeter) against a 25th-percentile gap of 15.9 m and a median of 23.3 m. That supports p25 over the median.
  - The method fails where one side is open space (Phra Athit next to the park), so those roads are set by hand.

**Seed rule:** (1) OSM area-polygon width where one exists; else (2) the 25th-percentile building gap, rounded down to the metre; except (3) where the gap method fails (open space on one side), a manual value flagged ⚠️.

| Road | p25 gap (m) | Seed width (m) | Source | Rule class (BMA clause 50) |
|---|---|---|---|---|
| Khao San Road | 15.9 | **14.7** | polygon | 10–20 m: setback width ÷ 10 = 1.47 m from the road edge |
| Chakrabongse Rd | 17.7 | 17 | gap_p25 | 10–20 m |
| Tanao Rd | 11.9 | 11 | gap_p25 | 10–20 m |
| Ram Buttri Rd | 15.0 | 15 | gap_p25 | 10–20 m |
| Kraisi Rd | 15.8 | 15 | gap_p25 | 10–20 m |
| Dinso Rd | 14.5 | 14 | gap_p25 | 10–20 m |
| Phra Sumen Rd | 23.9 | 23 | gap_p25 | > 20 m: 2 m from the road edge |
| Ratchadamnoen Klang | 68.7 (forecourts) | 60 | imagery check ✅ (dual carriageway: ≈ 53 m kerb to kerb, building fronts ≈ 70 m apart; `img/roadwidth_ratchadamnoen_klang.jpg`) | > 20 m |
| Phra Athit Rd | 25.1 (park on one side); 19.9 where built on both sides within 20 m (min 14.5) | 12 ⚠️ | imagery check (carriageway ≈ 9–10 m plus footpaths; river-side buildings sit back in compounds, so the gap overstates; `img/roadwidth_phra_athit.jpg`) | 10–20 m |
| Soi Ram Buttri, Tani Rd | wide spread (p25 16.6 / 18.2; p75 46 / 58) | gap_p25 floor, ⚠️ | gap_p25 | check on imagery |
| Soi Damnoen Klang Nuea (south edge of preset 1) | 5.4–7.0 along the preset plot | 5 ⚠️ | gap, low end, floored | < 6 m: 3 m from the centreline (¶1); class 2: 6 m |
| Unlisted sois / service ways | no estimate | 4 ⚠️ | default | < 6 m: 3 m from the centreline |
| Main roads the gap method can't measure (v2): Bowon Niwet, Sip Sam Hang, Rachini (3 lanes) 14; Sip Sam Hang Circle (2) 11; Atsadang (4) 17 | > 25 m or < 20 samples (compounds, temple grounds) | 3 m × lanes + 5 m ⚠️ | lanes | 10–20 m |
| Main roads with no lanes tag (v2): Chao Fa, Na Phra That, Rama VIII Bridge | as above | 14 (secondary/tertiary median 3 lanes) ⚠️ | class | 10–20 m |

**Lane-count estimate (v2, 2026-12-05).** Version one left 127 of 147 roads at the 4 m placeholder, including every main road the gap method couldn't measure (Chao Fa on the sub-area boundary, Bowon Niwet, Sip Sam Hang). A 4 m road puts a class 2 setback 4 m from the plot edge and can trigger the 2:1 chamfer, which is visibly wrong on a 3-lane road. The narrowest measured road with each OSM lane count in this extract is Tanao (2 lanes, 11 m), Dinso (3, 14 m) and Chakrabongse (4, 17 m): exactly 3 m a lane plus 5 m. The pipeline uses that line for main roads (tertiary and above) with a `lanes` tag, doubled for a merged dual carriageway; untagged main roads take their class's median lane count over the tagged ways (secondary 3, tertiary 3); slip roads (`_link`) keep the default. Taking the narrowest measured road keeps the estimate at the low end. Sois keep 4 m: the gap method was tried on them and overstated badly (Trok Khian Niwat 13 m; Soi Damnoen Klang Tai 11 m against 5 m on imagery for the Nuea next to it), and a narrow soi gets the larger class 2 setback, the safe side. Result: 113 roads at 4 m, none of them a main road.

**Which ways are public roads at all** (review R1, `architecture.md` §3): primary/secondary/tertiary (+ links), unclassified, residential, living_street, named pedestrian lines, and `service=alley` or named service ways that aren't private. Driveways (44), parking aisles (47), footways (485), paths, steps and `area=yes` rings are not, unless the user tags a plot edge as a road. Ratchadamnoen Klang is mapped as 15 one-way carriageway pieces; the pipeline merges them into one centreline carrying the 60 m width.

The two manual values were checked against Esri imagery on 2026-12-04 (perpendicular gauge with 1 m ticks over z19 tiles). Ratchadamnoen Klang stays 60 m; any value above 20 m gives the same setback class and a 2:1 limit far above 16 m, so the exact figure has no effect. Phra Athit moved from 10 to 12 m (±2 m by eye); it stays in the 10–20 m class, so only the setback changes (1.0 → 1.2 m).

  Every width is **user-editable** in the UI and labelled "estimated".
- **Canals:** Khlong Rop Krung (Bang Lamphu) and Khlong Lot have OSM centrelines and areas, so the canal setback (plan clause 40: 3 m / 6 m) can be detected. Width comes from the water area.

### Demo plots (presets)
**Preset 1, default: Khaosan × Tanao corner site** (`data/demo_plot_corner.geojson`, HANDOFF D22)
- 588.1 m² at the east end of Khaosan, bounded by Khaosan Rd (N), Tanao Rd (E), Soi Damnoen Klang Nuea (S) and a party wall (W).
- Built from five real OSM footprints: four 5-storey shophouses and the S.P. Silver building (ways 134008757, 1510184028, 1510184375, 1510184374, 1510184373). Assumption: they're assembled into one site; the hull also takes in the 1.6 m passage between them.
- Why it's the default: three road frontages with three different setback classes (1.47 m, 1.10 m and 3.5 m on the 5 m soi) visibly cut the envelope; the soi width can be edited to show the class jump and, below 4 m, the 2:1 chamfer.
- Imagery check: `img/demo_plot_corner.jpg`.

**Preset 2: vacant lot, landlocked** (`data/demo_plot.geojson`)
- OSM way **1510189893** (`landuse=grass`): a **vacant lot of 2,023 m² (1.26 rai)** on the south side of Khaosan Road, centre about 13.75860, 100.49708. It has 8 vertices, so it's irregular.
- **It's about 10 m behind Khaosan Road** (street-front shophouses in between); no road touches it in OSM. Shown honestly as landlocked: no road edge, and the checklist flags "no direct public-road frontage" (BMA 52(6)/53).

## 2. Stack

| Concern | Choice | Why |
|---|---|---|
| App | **Vite + TypeScript + React**, Zustand for state | Fast builds and a mature ecosystem; the UI has many linked panels (inputs, rules, designs, checklist) |
| Map | **MapLibre GL JS** + OpenFreeMap style | Open source, no keys or quotas, WebGL; renders a real basemap with 3D extrusions |
| Context buildings | Pre-processed OSM GeoJSON (about 1 MB) → MapLibre `fill-extrusion` | About 3k buildings at 60 fps; colour shows measured vs estimated height |
| Plot drawing | **terra-draw** (MapLibre adapter) | Any polygon shape; drag vertices to fire live updates |
| Geometry engine | Pure TS in local metric coordinates (tangent plane at the site, error < 1 cm over 1 km); a **synchronous pure-JS Clipper port** (Clipper2 TS port or Clipper1 `clipper-lib`; pick and pin at scaffold) for booleans and offsets; no WASM | Per-edge setbacks (front ≠ side ≠ canal) on concave plots = plot minus a union of **round-ended** edge strips, exact at inward corners. That works for any shape, which a uniform offset doesn't |
| Envelope and designs render | **MapLibre `fill-extrusion`** (bands with base/height; design floors over thin slabs); Three.js custom layer only as optional polish (HANDOFF D17) | The 2:1 slope almost never appears here (16 m cap + setbacks), so flat bands suffice; no custom WebGL layer means no precision, shared-state or GPU-memory risks |
| Rules | Data-driven rule table (JSON) with **clause citations** → checklist rows: value vs limit, pass/fail, source; "binding constraint" highlighted | Easy to audit, and to swap zones (ศ.2 or the 2027 plan) later |
| Tests | Vitest unit tests on the rules and geometry (worked examples from the research notes); Playwright smoke test and screenshot | "We will try to break it" |
| Hosting | Static build on **Vercel** (connector available) or GitHub Pages; public GitHub repo | The live link must be open to anyone |

Attribution in the UI: © OpenStreetMap contributors (ODbL), OpenFreeMap / OpenMapTiles, Esri World Imagery (when toggled).

## 3. Open items carried forward
All four were settled in `architecture.md` (kept here for the record):
1. ✅ 2:1 plane: 0.25 m slices rendered as `fill-extrusion` bands (§5, D17); edge classification rules (§4, R2).
2. ✅ Generators A/B/C, floor heights and the GFA convention (§4, §7).
3. ✅ kNN height estimate (§3).
4. ✅ Hotel, landlocked and large-building checklist rows (§7, §8).

New: the preset files store road names in each edge's `kind` (`"Tanao"`, `"Khaosan"`, `"Soi"`, `"neighbour"`); the pipeline maps them to the app schema `{kind: "road" | "canal" | "neighbour", roadId, width}`.
