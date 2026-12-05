# Khaosan buildable-envelope tool

A browser tool that shows what a developer can build on a plot around **Khaosan Road, Bangkok**: the rules that apply (Bangkok Comprehensive Plan 2013 zone ศ.1, the Outer Rattanakosin ordinance and BMA building control), the 3D space the building may fill among the real neighbouring buildings, and concept designs with pass/fail checklists.

**Live:** https://khaosan-envelope.vercel.app

Status: version two (real road widths, flats on net area with a floor-by-floor schedule, share links, a separate-buildings design, a break-it test pass); see `docs/HANDOFF.md` for decisions and open items.

- **Share:** the Share button copies a link that carries the plot, its sides, the building type and every setting; opening it restores the same view.
- **Frame rate:** add `?perf` to the URL (e.g. `https://khaosan-envelope.vercel.app/?perf`) for a small overlay with the map's frame rate, the time from an input to the envelope on the map, the engine's design time (median and p95) and the GPU in use. The map draws at most 1.5 device pixels per CSS pixel; `?dpr=2` overrides it.

## Run it
```bash
npm install          # .npmrc sets legacy-peer-deps
npm run dev          # http://localhost:5173
npm test             # engine unit tests, §14 fixtures, property test, break-it battery (~30 s)
npm run e2e          # Playwright: smoke test and browser break-it cases
npm run pipeline     # rebuild public/data/*.geojson from the OSM extract
```

## How it's built
- `pipeline/` turns the OSM extract into `public/data/` (buildings with measured or kNN-estimated heights, the public-road whitelist with seeded widths, canals, the sub-area 1 boundary, presets).
- `src/engine/` is pure TypeScript: `envelope.ts` (plot minus round-ended edge strips per rule, three setback regimes, 2:1 plane, 16 m cap), `capacity.ts` (FAR, use caps, coupled open space, envelope), `designs/` (schemes A, A low-rise, B court, C bar + garden, D separate buildings), `flats.ts` (flat count on net area, the size mix, parking), `check.ts` (an independent checklist that re-measures the final geometry), `compute.ts` (one entry point, run in a Web Worker).
- `src/rules/zone.ts` holds every number with its clause; `src/scene/` draws everything with MapLibre `fill-extrusion`; `src/ui/` is the panels; `src/state/` holds the store, undo/redo and the share-link encoding.
- Plan and verified numbers: `docs/research/architecture.md`; rules and sources: `docs/research/khaosan-rules.md`.

Data: © OpenStreetMap contributors (ODbL). Basemap: OpenFreeMap © OpenMapTiles. Imagery (satellite toggle and research checks): © Esri, Maxar, Earthstar Geographics.
