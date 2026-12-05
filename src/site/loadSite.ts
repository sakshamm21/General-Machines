/**
 * Loads the committed site data (built offline by pipeline/build-site-data.ts) and converts it into the engine's
 * local-metre SiteContext. Pure fetch + conversion: no DOM, no map. No government servers (data ships in the bundle).
 *
 * Files under `base`: buildings.geojson, roads.geojson, canals.geojson, water.geojson, zone.geojson, presets.json
 */
import type * as GeoJSON from 'geojson';
import { ccw, ringArea } from '../geo/poly';
import { toLocal, type LonLat } from '../geo/project';
import type { CanalInfo, Preset, RoadInfo, SiteContext, SiteData, WidthSource, Ring, Pt } from '../types';

type FC = GeoJSON.FeatureCollection;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`loadSite: ${url} → HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function loadSite(base = '/data/'): Promise<SiteData> {
  const b = base.endsWith('/') ? base : base + '/';
  const [buildings, roads, canals, water, zone, presets] = await Promise.all([
    getJson<FC>(b + 'buildings.geojson'),
    getJson<FC>(b + 'roads.geojson'),
    getJson<FC>(b + 'canals.geojson'),
    getJson<FC>(b + 'water.geojson'),
    getJson<FC>(b + 'zone.geojson'),
    getJson<Preset[]>(b + 'presets.json'),
  ]);
  const geo = { buildings, roads, canals, water, zone };
  return { geo, ctx: buildSiteContext(geo), presets };
}

/** Line geometries of a feature as lon/lat polylines. */
function linesOf(g: GeoJSON.Geometry | null): LonLat[][] {
  if (!g) return [];
  if (g.type === 'LineString') return [g.coordinates as LonLat[]];
  if (g.type === 'MultiLineString') return g.coordinates as LonLat[][];
  return [];
}

const toLocalLine = (l: LonLat[]): Pt[] => l.map((p) => toLocal([p[0], p[1]]));

/**
 * Pure: GeoJSON (lon/lat) → SiteContext (local metres). Features sharing an id are merged into one road/canal.
 * Usable from node tests with files read from public/data.
 */
export function buildSiteContext(geo: { roads: FC; canals: FC; zone: FC }): SiteContext {
  const roads = new Map<string, RoadInfo>();
  for (const f of geo.roads.features) {
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const id = String(p.id ?? f.id ?? '');
    if (!id) continue;
    const lines = linesOf(f.geometry).filter((l) => l.length >= 2).map(toLocalLine);
    const r = roads.get(id);
    if (r) {
      r.lines.push(...lines);
      continue;
    }
    roads.set(id, {
      id,
      name: String(p.name ?? id),
      ...(p.name_th ? { nameTh: String(p.name_th) } : {}),
      width: Number(p.width_m),
      widthSource: (p.width_source as WidthSource) ?? 'default',
      lines,
    });
  }

  const canals = new Map<string, CanalInfo>();
  for (const f of geo.canals.features) {
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const id = String(p.id ?? f.id ?? '');
    if (!id) continue;
    const lines = linesOf(f.geometry).filter((l) => l.length >= 2).map(toLocalLine);
    const c = canals.get(id);
    if (c) c.lines.push(...lines);
    else canals.set(id, { id, name: String(p.name ?? id), width: Number(p.width_m), lines });
  }

  return { roads: [...roads.values()], canals: [...canals.values()], zone: zoneRing(geo.zone) };
}

/** Outer ring of the (largest) zone polygon, open and CCW in local metres; null if absent. */
function zoneRing(zone: FC): Ring | null {
  let best: Ring | null = null;
  for (const f of zone.features) {
    const g = f.geometry;
    const polys = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
    for (const poly of polys) {
      const outer = poly[0] as LonLat[] | undefined;
      if (!outer || outer.length < 4) continue;
      const r = ccw(outer.map((q) => toLocal([q[0], q[1]])));
      if (!best || ringArea(r) > ringArea(best)) best = r;
    }
  }
  return best;
}
