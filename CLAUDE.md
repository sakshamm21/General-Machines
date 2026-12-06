# CLAUDE.md: Khaosan buildable-envelope tool (General Machines assignment)

## What this is
A 48-hour hiring assignment for **Founding Team Engineer, Generalist** at General Machines. Full brief: `docs/brief.md`.
Build a **browser tool**: given a plot drawn on a map in **one Bangkok zone**, the road it faces and a building type, it shows:
- the rules that apply
- the 3D allowed envelope among the **real** surrounding buildings
- **≥ 2 concept designs** that fit, each with a **pass/fail checklist**

Everything updates live. Judged on thinking, working with AI, execution ("we will try to break it") and writing.

- **Deadline: 2026-12-06 14:00:34 UTC.** Submissions after that are rejected by the server.
- Area: **Khaosan Road, Talat Yot, Phra Nakhon**. Zone: **ศ.1** (Bangkok Comprehensive Plan 2013) + **Outer Rattanakosin ordinance 2530, sub-area 1** + **BMA Building Control Ordinance 2544**.

## Read first (in order)
1. `docs/HANDOFF.md`: status, decisions, open items, next step
2. `docs/research/architecture.md`: the build plan (modules, envelope algorithm, generators, checklist, milestones, verified fixtures in §14)
3. `docs/research/khaosan-rules.md`: every rule, with clause numbers and Thai sources
4. `docs/research/site-data-and-stack.md`: data sources, quality audit, road widths, stack

## Stack (decided)
Vite + React + TypeScript, Zustand · MapLibre GL JS + OpenFreeMap (no API key) · terra-draw (plot drawing) · a synchronous pure-JS Clipper port (booleans/offsets; pick and pin at scaffold, no WASM) · **MapLibre `fill-extrusion`** for the envelope and designs (Three.js only as optional polish) · osmtogeojson in the pipeline · Vitest + Playwright · deploy on **Vercel** · public GitHub repo.

## Hard rules for agents
- **Never commit or print secrets.** The candidate's MCP access key and personal PDF link are secret, and the candidate's email and phone stay out of the repo (it's public).
- **The write-up is the candidate's own.** Don't draft the one-pager, the "setup" answers, the "about you" text or the transcript note (doc parts 3, 4, 5 and 7). Agents may build, test, deploy and *submit* via the MCP server, but not author those.
- Don't call the MCP server's `start_assignment` again. Call `submit_application` only when the candidate asks, with values they give.
- Keep `src/engine/` pure TypeScript (no DOM/map imports) and unit-tested. The checklist (`check.ts`) must re-measure final geometry independently of the design generators.
- Rules come from the research notes. If code needs a rule that isn't there, research it, cite the clause and add it to `khaosan-rules.md`; don't invent numbers.
- The app must not call Thai government servers at runtime (they geo-block); ship rules and data in the bundle.
- Attribution in the UI: © OpenStreetMap contributors (ODbL), OpenFreeMap/OpenMapTiles, Esri World Imagery (when shown).

## Data
- Raw OSM extract (bbox 100.4905,13.7535 to 100.5040,13.7650): `docs/research/data/osm_khaosan_bbox_2026-12-04.json`
- Presets: `docs/research/data/demo_plot_corner.geojson` (default: Khaosan × Tanao corner site, 588.1 m²) and `docs/research/data/demo_plot.geojson` (vacant lot, 2,022.9 m², landlocked)
- Legal texts (Thai, PDFs + extracted text): `docs/research/data/` and `docs/research/data/text/`
- The offline pipeline in `pipeline/` (`npm run pipeline`) turns the OSM extract into `public/data/*.geojson`.

## Commands
- `npm install` (an `.npmrc` sets `legacy-peer-deps`; npm's peer resolver crashes on vitest's optional peers otherwise)
- `npm run dev`: Vite dev server
- `npm run pipeline`: rebuild `public/data/*.geojson` from the OSM extract (output is committed)
- `npm test`: Vitest (engine unit tests, §14 fixtures, property test)
- `npm run typecheck` / `npm run build`
- `npm run e2e`: Playwright smoke test (uses the pre-installed Chromium)

## Pinned libraries (M1)
- Geometry: **clipper2-ts 2.0.1** (pure TS port of Clipper2, synchronous). Wrapped in `src/geo/poly.ts`: 4-decimal precision (0.1 mm), arc tolerance 0.02 m, round joins, round-ended capsules for edge strips. Corner-site check: R1 489.3 / R2 387.2 / R3 348.5 / shop 371.9 m² (vs §14a 488.8 / 386.7 / 348.1 / 371.6; the HANDOFF re-run gave 489.2 / 387.1 / 348.5).
- Map: maplibre-gl 5.24.1, terra-draw 1.40.0 + terra-draw-maplibre-gl-adapter 1.5.0. React 19.2.9, Zustand 5.1.0, Vite 8.3.8, Vitest 5.1.1, TypeScript 6.0.3.
- The shared type contract is `src/types.ts`; every rule number with its clause is in `src/rules/zone.ts`.
