/** Shared fixtures for the designs / check / compute / property tests (owned by the designs agent). */
import type { Assumptions, BuildingType, EdgeTag, LonLat, SiteContext, State, ZoneId } from '../src/types';
import { DEFAULT_ASSUMPTIONS } from '../src/types';
import { ringToLocal } from '../src/geo/project';
import { ccw } from '../src/geo/poly';

export const EMPTY_SITE: SiteContext = { roads: [], canals: [], zone: null };

/** Preset 1: Khaosan × Tanao corner (docs/research/data/demo_plot_corner.geojson), open ring, CCW. */
export const CORNER_RING: LonLat[] = [
  [100.4989745, 13.7579177],
  [100.498984, 13.7579925],
  [100.498953, 13.7580414],
  [100.4986956, 13.7581595],
  [100.4986365, 13.757983],
  [100.4988181, 13.7579397],
];
export const CORNER_EDGES: EdgeTag[] = [
  { kind: 'road', roadId: 'tanao', name: 'Tanao Road', width: 11, widthSource: 'gap_p25', openings: 'auto', auto: false },
  { kind: 'road', roadId: 'tanao', name: 'Tanao Road', width: 11, widthSource: 'gap_p25', openings: 'auto', auto: false },
  { kind: 'road', roadId: 'khaosan', name: 'Khao San Road', width: 14.7, widthSource: 'polygon', openings: 'auto', auto: false },
  { kind: 'neighbour', openings: 'auto', auto: false },
  { kind: 'road', roadId: 'soi-damnoen-klang-nuea', name: 'Soi Damnoen Klang Nuea', width: 5, widthSource: 'manual', openings: 'auto', auto: false },
  { kind: 'road', roadId: 'soi-damnoen-klang-nuea', name: 'Soi Damnoen Klang Nuea', width: 5, widthSource: 'manual', openings: 'auto', auto: false },
];

/** Preset 2: vacant lot (OSM way 1510189893), landlocked: every edge a neighbour. */
export const VACANT_RING_RAW: LonLat[] = [
  [100.4968775, 13.7583556],
  [100.4970478, 13.7583142],
  [100.4972147, 13.7585158],
  [100.497289, 13.7584793],
  [100.4974152, 13.7586667],
  [100.4970132, 13.7588523],
  [100.4968246, 13.7586099],
  [100.4969495, 13.7584969],
];

export function ccwLonLat(r: LonLat[]): LonLat[] {
  const loc = ringToLocal(r);
  const c = ccw(loc);
  // same orientation as the input? (ccw() reverses if needed)
  const same = Math.abs(c[0][0] - loc[0][0]) < 1e-9 && Math.abs(c[1][0] - loc[1][0]) < 1e-9;
  return same ? r : r.slice().reverse();
}
export const VACANT_RING = ccwLonLat(VACANT_RING_RAW);
export const VACANT_EDGES: EdgeTag[] = VACANT_RING.map(() => ({ kind: 'neighbour', openings: 'auto', auto: false }));

export function state(
  plot: LonLat[],
  edges: EdgeTag[],
  type: BuildingType,
  zone: ZoneId = 'S1',
  a: Partial<Assumptions> = {},
): State {
  return { plot, edges, type, zone, assumptions: { ...DEFAULT_ASSUMPTIONS, ...a } };
}

// ---------------------------------------------------------------- the real site (pipeline output)
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Preset } from '../src/types';
import { buildSiteContext } from '../src/site/loadSite';

const DATA = resolve(__dirname, '../public/data');
export const HAS_REAL_SITE = ['roads.geojson', 'canals.geojson', 'zone.geojson', 'presets.json'].every((f) => existsSync(resolve(DATA, f)));

let cached: { site: SiteContext; presets: Preset[] } | null = null;
export function realSite(): { site: SiteContext; presets: Preset[] } {
  if (cached) return cached;
  const read = (f: string) => JSON.parse(readFileSync(resolve(DATA, f), 'utf8'));
  const site = buildSiteContext({ roads: read('roads.geojson'), canals: read('canals.geojson'), zone: read('zone.geojson') });
  cached = { site, presets: read('presets.json') as Preset[] };
  return cached;
}
