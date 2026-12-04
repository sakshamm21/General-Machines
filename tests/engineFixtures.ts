/** Shared fixtures for the engine tests (architecture §14). */
import type { EdgeTag, LonLat, Pt, Ring, SiteContext } from '../src/types';
import { DEFAULT_ASSUMPTIONS } from '../src/types';
import { ringToLocal } from '../src/geo/project';
import type { EnvelopeInput } from '../src/engine/envelope';
import type { BuildingType } from '../src/types';

/** Preset 1: Khaosan × Tanao corner site (docs/research/data/demo_plot_corner.geojson), open ring. */
export const CORNER_LL: LonLat[] = [
  [100.4989745, 13.7579177],
  [100.498984, 13.7579925],
  [100.498953, 13.7580414],
  [100.4986956, 13.7581595],
  [100.4986365, 13.757983],
  [100.4988181, 13.7579397],
];

/** Preset 2: the vacant lot (OSM way 1510189893), §14b, open ring. */
export const VACANT_LL: LonLat[] = [
  [100.4968775, 13.7583556],
  [100.4970478, 13.7583142],
  [100.4972147, 13.7585158],
  [100.497289, 13.7584793],
  [100.4974152, 13.7586667],
  [100.4970132, 13.7588523],
  [100.4968246, 13.7586099],
  [100.4969495, 13.7584969],
];

export const EMPTY_SITE: SiteContext = { roads: [], canals: [], zone: null };

export const road = (id: string, w: number, name = id): EdgeTag => ({
  kind: 'road',
  roadId: id,
  name,
  width: w,
  widthSource: 'manual',
  openings: 'auto',
  auto: false,
});
export const neighbour = (openings: EdgeTag['openings'] = 'auto'): EdgeTag => ({ kind: 'neighbour', openings, auto: false });

/** Corner-site edges: 0, 1 Tanao 11 m; 2 Khaosan 14.7 m; 3 neighbour; 4, 5 soi (5 m by default). */
export function cornerEdges(soiWidth = 5): EdgeTag[] {
  return [
    road('tanao', 11, 'Tanao Road'),
    road('tanao', 11, 'Tanao Road'),
    road('khaosan', 14.7, 'Khao San Road'),
    neighbour(),
    road('soi', soiWidth, 'Soi Damnoen Klang Nuea'),
    road('soi', soiWidth, 'Soi Damnoen Klang Nuea'),
  ];
}

export function cornerInput(type: BuildingType = 'residential', soiWidth = 5, assumptions = DEFAULT_ASSUMPTIONS): EnvelopeInput {
  return { ring: ringToLocal(CORNER_LL), edges: cornerEdges(soiWidth), type, assumptions, site: EMPTY_SITE };
}

export function vacantInput(openings: EdgeTag['openings'] = 'auto', type: BuildingType = 'residential'): EnvelopeInput {
  const ring = ringToLocal(VACANT_LL);
  return { ring, edges: ring.map(() => neighbour(openings)), type, assumptions: DEFAULT_ASSUMPTIONS, site: EMPTY_SITE };
}

export function rectRing(x0: number, y0: number, x1: number, y1: number): Ring {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ] as Pt[];
}

/** |a − b| ≤ tol × |b| */
export function within(a: number, b: number, tol = 0.01): boolean {
  return Math.abs(a - b) <= tol * Math.abs(b);
}
