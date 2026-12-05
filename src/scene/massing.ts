/**
 * Result → GeoJSON (lon/lat) for the map layers. Pure functions: no MapLibre, no DOM.
 *
 * Heights travel as feature properties (z0 / z1, metres above road level) and the layers read them
 * with ["get", ...] for fill-extrusion-base / -height.
 */
import type * as GeoJSON from 'geojson';
import type { Design, EdgeKind, EdgeTag, Envelope, LonLat, Pt, RegimeId, Result, Ring, Shape } from '../types';
import type { DesignId } from '../types';
import { bbox, closestOnSegment, difference, dist, offset, pointInRing, polygons } from '../geo/poly';
import { ringToLocal, toLocal, toLonLat } from '../geo/project';

export type FC = GeoJSON.FeatureCollection;
export const emptyFC = (): FC => ({ type: 'FeatureCollection', features: [] });

/** Display-only outset and lift of the envelope so a design that fills it exactly doesn't z-fight (V5). */
export const ENVELOPE_OUTSET = 0.05;
export const ENVELOPE_LIFT = 0.05;
/** Floor slab thickness drawn as a dark band at the top of each storey. */
export const SLAB = 0.15;

// ---------------------------------------------------------------- helpers

function closedLonLat(r: Ring): GeoJSON.Position[] {
  const out: GeoJSON.Position[] = r.map((p) => toLonLat(p));
  if (out.length) out.push(out[0]);
  return out;
}

/** A normalised local-metre shape → GeoJSON polygons (outer + holes). */
export function shapeToPolygons(s: Shape): GeoJSON.Polygon[] {
  if (!s || s.length === 0) return [];
  return polygons(s).map((g) => ({ type: 'Polygon', coordinates: g.map(closedLonLat) }));
}

function polyFeatures(s: Shape, props: GeoJSON.GeoJsonProperties): GeoJSON.Feature[] {
  return shapeToPolygons(s).map((geometry) => ({ type: 'Feature', geometry, properties: props }));
}

const fc = (features: GeoJSON.Feature[]): FC => ({ type: 'FeatureCollection', features });

// ---------------------------------------------------------------- envelope

/** Each band → fill-extrusion feature (z0 → z1), outset 0.05 m and lifted 0.05 m for display. */
export function envelopeGeo(env: Envelope | null | undefined): FC {
  if (!env) return emptyFC();
  const out: GeoJSON.Feature[] = [];
  for (const b of env.bands) {
    if (!(b.z1 > b.z0) || !b.shape?.length || b.area <= 0) continue;
    out.push(...polyFeatures(offset(b.shape, ENVELOPE_OUTSET), { z0: b.z0, z1: b.z1 + ENVELOPE_LIFT }));
  }
  return fc(out);
}

/** Outline of the envelope's ground slice (the buildable footprint at road level). */
export function envelopeOutlineGeo(env: Envelope | null | undefined): FC {
  if (!env || !env.bands.length) return emptyFC();
  const ground = env.bands.find((b) => b.z0 <= 0 && b.area > 0) ?? env.bands.find((b) => b.area > 0);
  if (!ground) return emptyFC();
  return fc(
    ground.shape.map((r) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: closedLonLat(r) },
      properties: {},
    })),
  );
}

/** Per-rule forbidden regions (V1), ground-level, with the heights where they bite (clamped for display). */
export function regionsGeo(env: Envelope | null | undefined): FC {
  if (!env) return emptyFC();
  const out: GeoJSON.Feature[] = [];
  for (const r of env.regions) {
    const z0 = Math.max(0, Number.isFinite(r.z0) ? r.z0 : 0);
    let z1 = Number.isFinite(r.z1) ? r.z1 : z0 + 3;
    // a region that only exists above the cap (e.g. the 16 m height cap) shows as a 3 m "lid"
    z1 = Math.min(z1, Math.max(env.hMax, z0 + 3));
    if (z1 <= z0) z1 = z0 + 0.5;
    out.push(...polyFeatures(r.shape, { ruleId: r.ruleId, label: r.label, clause: r.clause, z0, z1 }));
  }
  return fc(out);
}

export function guidesGeo(env: Envelope | null | undefined): FC {
  if (!env) return emptyFC();
  return fc(
    env.guides
      .filter((g) => g.line.length >= 2)
      .map((g) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: g.line.map((p) => toLonLat(p)) },
        properties: { kind: g.kind, label: g.label },
      })),
  );
}

// ---------------------------------------------------------------- design massing

/** Largest inset (m) that still leaves something of the shape (bisection, ~1 cm). */
function maxInset(s: Shape): number {
  const [x0, y0, x1, y1] = bbox(s);
  let lo = 0;
  let hi = Math.min(x1 - x0, y1 - y0) / 2;
  for (let k = 0; k < 9; k++) {
    const mid = (lo + hi) / 2;
    if (offset(s, -mid).length) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * Selected design → one feature per storey body (z0 → z1 − slab) plus a dark slab per storey
 * (z1 − slab → z1), then the roof: a parapet ring for flat roofs, a stepped hip for pitched ones.
 * props: part ('floor' | 'slab' | 'roof'), z0, z1, floor index.
 */
export function designGeo(d: Design | null | undefined): FC {
  if (!d || d.status !== 'ok' || !d.floors.length) return emptyFC();
  // several buildings (design D): each gets its own roof at its own height
  const stacks = d.buildings?.length ? d.buildings : [{ floors: d.floors, height: d.height }];
  return fc(stacks.flatMap((b) => stackGeo(b.floors, b.height, d.roof.type)));
}

function stackGeo(floors: Design['floors'], height: number, roofType: Design['roof']['type']): GeoJSON.Feature[] {
  const out: GeoJSON.Feature[] = [];
  if (!floors.length) return out;
  const last = floors.length - 1;
  floors.forEach((f, k) => {
    if (!f.shape?.length || !(f.z1 > f.z0)) return;
    // the top storey has no dark slab: seen from above it is the (light) roof
    const bodyTop = k === last ? f.z1 : Math.max(f.z0 + 0.05, f.z1 - SLAB);
    out.push(...polyFeatures(f.shape, { part: 'floor', z0: f.z0, z1: bodyTop, floor: f.index }));
    if (k !== last) out.push(...polyFeatures(offset(f.shape, 0.03), { part: 'slab', z0: bodyTop, z1: f.z1, floor: f.index }));
  });
  const top = floors[last];
  const rise = height - top.z1;
  if (top.shape?.length && rise > 0.05) {
    if (roofType === 'flat') {
      const ring = difference(top.shape, offset(top.shape, -0.2));
      out.push(...polyFeatures(ring, { part: 'roof', z0: top.z1, z1: height, floor: -1 }));
    } else {
      const N = 5;
      const r = maxInset(top.shape) * 0.95;
      for (let k = 0; k < N; k++) {
        const s = k === 0 ? top.shape : offset(top.shape, (-r * k) / N);
        if (!s.length) break;
        out.push(...polyFeatures(s, { part: 'roof', z0: top.z1 + (rise * k) / N, z1: top.z1 + (rise * (k + 1)) / N, floor: -1 }));
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- plot

export function plotGeo(plot: LonLat[]): FC {
  if (plot.length < 3) return emptyFC();
  return fc([
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[...plot, plot[0]]] },
      properties: {},
    },
  ]);
}

/** One LineString per plot edge, feature id = edge index (for feature-state hover). */
export function plotEdgesGeo(plot: LonLat[], edges: EdgeTag[]): FC {
  const n = plot.length;
  if (n < 3) return emptyFC();
  const out: GeoJSON.Feature[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      type: 'Feature',
      id: i,
      geometry: { type: 'LineString', coordinates: [plot[i], plot[(i + 1) % n]] },
      properties: { i, kind: edges[i]?.kind ?? 'neighbour' },
    });
  }
  return fc(out);
}

export interface EdgeLabel {
  i: number;
  at: LonLat;
  kind: EdgeKind;
  num: string;
  text: string; // '' for neighbour edges
  length: number; // metres
}

/** Label anchor per edge: the midpoint pushed 2.5 m outward (outward normal is on the right of a CCW ring). */
export function edgeLabels(plot: LonLat[], edges: EdgeTag[]): EdgeLabel[] {
  const n = plot.length;
  if (n < 3) return [];
  const loc = ringToLocal(plot);
  const out: EdgeLabel[] = [];
  for (let i = 0; i < n; i++) {
    const a = loc[i];
    const b = loc[(i + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const L = Math.hypot(dx, dy) || 1;
    const off = 2.5;
    const p: Pt = [(a[0] + b[0]) / 2 + (dy / L) * off, (a[1] + b[1]) / 2 - (dx / L) * off];
    const e = edges[i];
    const kind = e?.kind ?? 'neighbour';
    let text = '';
    if (kind === 'road') text = `${shortRoad(e?.name) || 'Road'}${e?.width != null ? ` · ${fmtW(e.width)} m` : ''}`;
    else if (kind === 'canal') text = `${shortRoad(e?.name) || 'Canal'}${e?.width != null ? ` · ${fmtW(e.width)} m` : ''}`;
    out.push({ i, at: toLonLat(p), kind, num: String(i + 1), text, length: L });
  }
  // consecutive edges on the same road: name it once, on the longest edge of the run
  const same = (a: number, b: number) => {
    const x = edges[a];
    const y = edges[b];
    return !!x && !!y && x.kind === y.kind && x.kind !== 'neighbour' && (x.roadId ?? x.name) === (y.roadId ?? y.name) && x.width === y.width;
  };
  for (let i = 0; i < n; i++) {
    if (!out[i].text) continue;
    for (const j of [(i + 1) % n, (i - 1 + n) % n]) {
      if (j !== i && same(i, j) && out[j].text && out[j].length >= out[i].length) {
        out[i].text = '';
        break;
      }
    }
  }
  return out;
}

const fmtW = (w: number) => (Math.round(w * 10) / 10).toString();

function shortRoad(name?: string): string {
  if (!name) return '';
  return name.replace(/\bRoad\b/g, 'Rd').replace(/\bSoi\b/g, 'Soi').trim();
}

// ---------------------------------------------------------------- context buildings inside the plot

export interface BuildingIndex {
  ids: string[];
  pts: Pt[]; // representative point (vertex average), local metres
  hs: number[]; // height, metres
  /** outer footprint ring per building, local metres (for the camera heuristic) */
  rings: Ring[];
}

/** Index context buildings by a representative point, once per site load. */
export function indexBuildings(buildings: FC): BuildingIndex {
  const ids: string[] = [];
  const pts: Pt[] = [];
  const hs: number[] = [];
  const rings: Ring[] = [];
  for (const f of buildings.features) {
    const id = f.properties?.id ?? f.id;
    if (id == null || !f.geometry) continue;
    let ring: GeoJSON.Position[] | undefined;
    if (f.geometry.type === 'Polygon') ring = f.geometry.coordinates[0];
    else if (f.geometry.type === 'MultiPolygon') ring = f.geometry.coordinates[0]?.[0];
    if (!ring || ring.length < 3) continue;
    let x = 0;
    let y = 0;
    const m = ring.length - 1;
    for (let k = 0; k < m; k++) {
      x += ring[k][0];
      y += ring[k][1];
    }
    ids.push(String(id));
    pts.push(toLocal([x / m, y / m]));
    const h = Number(f.properties?.height_m);
    const hh = Number.isFinite(h) && h > 0 ? h : 6;
    hs.push(hh);
    rings.push(ring.slice(0, m).map((q) => toLocal(q as LonLat)));
  }
  return { ids, pts, hs, rings };
}

/**
 * Pick the 3D camera bearing that hides the least of the plot behind real buildings.
 * Rasterise the building heights around the plot (1 m cells), then for each candidate bearing march
 * from sample points on the plot towards the camera and count the samples a building hides
 * (sight line elevation 90° − pitch). Ties go to the road side.
 */
export function bestBearing(index: BuildingIndex, plot: LonLat[], edges: EdgeTag[], pitch: number, fallback: number): number {
  const pref = preferredBearing(plot, edges, fallback, 0);
  if (plot.length < 3 || !index.rings.length) return preferredBearing(plot, edges, fallback);
  const loc = ringToLocal(plot);
  const [px0, py0, px1, py1] = bbox([loc]);
  const R = 70; // metres around the plot
  const C = 1; // cell size
  const ox = px0 - R;
  const oy = py0 - R;
  const W = Math.ceil((px1 - px0 + 2 * R) / C);
  const H = Math.ceil((py1 - py0 + 2 * R) / C);
  if (W * H > 400000) return preferredBearing(plot, edges, fallback);
  const hgt = new Float32Array(W * H);
  const inside = new Set(buildingsInside(index, plot));
  for (let k = 0; k < index.rings.length; k++) {
    if (inside.has(index.ids[k])) continue;
    const r = index.rings[k];
    const [bx0, by0, bx1, by1] = bbox([r]);
    if (bx1 < ox || by1 < oy || bx0 > ox + W * C || by0 > oy + H * C) continue;
    const i0 = Math.max(0, Math.floor((bx0 - ox) / C));
    const i1 = Math.min(W - 1, Math.floor((bx1 - ox) / C));
    const j0 = Math.max(0, Math.floor((by0 - oy) / C));
    const j1 = Math.min(H - 1, Math.floor((by1 - oy) / C));
    const h = index.hs[k];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const c = j * W + i;
        if (hgt[c] >= h) continue;
        if (pointInRing([ox + (i + 0.5) * C, oy + (j + 0.5) * C], r)) hgt[c] = h;
      }
    }
  }
  // sample points: a grid inside the plot plus the vertices
  const samples: Pt[] = [...loc];
  const step = Math.max(2, Math.sqrt(((px1 - px0) * (py1 - py0)) / 40));
  for (let y = py0 + step / 2; y < py1; y += step)
    for (let x = px0 + step / 2; x < px1; x += step) if (pointInRing([x, y], loc)) samples.push([x, y]);
  const tanE = Math.tan(((90 - pitch) * Math.PI) / 180);
  let best = pref;
  let bestScore = Infinity;
  for (let deg = -180; deg < 180; deg += 15) {
    const b = (deg * Math.PI) / 180;
    const ux = -Math.sin(b); // from the plot towards the camera
    const uy = -Math.cos(b);
    let hidden = 0;
    for (const [sx, sy] of samples) {
      for (let d = 1; d <= R; d += 1) {
        const i = Math.floor((sx + ux * d - ox) / C);
        const j = Math.floor((sy + uy * d - oy) / C);
        if (i < 0 || j < 0 || i >= W || j >= H) break;
        if (hgt[j * W + i] > d * tanE) {
          hidden++;
          break;
        }
      }
    }
    const off = Math.abs(((deg - pref + 540) % 360) - 180);
    const score = hidden / samples.length + off / 1800; // 10 % of hidden samples ≈ 180° off the road side
    if (score < bestScore) {
      bestScore = score;
      best = deg;
    }
  }
  return best;
}

/** Ids of context buildings whose representative point lies inside the plot (they are the site; hide them). */
export function buildingsInside(index: BuildingIndex, plot: LonLat[]): string[] {
  if (plot.length < 3) return [];
  const ring = ringToLocal(plot);
  const [x0, y0, x1, y1] = bbox([ring]);
  const out: string[] = [];
  for (let k = 0; k < index.pts.length; k++) {
    const p = index.pts[k];
    if (p[0] < x0 || p[0] > x1 || p[1] < y0 || p[1] > y1) continue;
    if (pointInRing(p, ring)) out.push(index.ids[k]);
  }
  return out;
}

/**
 * Camera bearing that looks at the plot from its open (road / canal) side, turned a little for a
 * three-quarter view; `fallback` for a landlocked plot.
 */
export function preferredBearing(plot: LonLat[], edges: EdgeTag[], fallback: number, twist = -20): number {
  const n = plot.length;
  if (n < 3) return fallback;
  const loc = ringToLocal(plot);
  let nx = 0;
  let ny = 0;
  for (let i = 0; i < n; i++) {
    const k = edges[i]?.kind;
    if (k !== 'road' && k !== 'canal') continue;
    const [ax, ay] = loc[i];
    const [bx, by] = loc[(i + 1) % n];
    // outward normal × length (right-hand side of a CCW ring), weighted by width²: wide roads give the clear view
    const w = Math.max(3, edges[i]?.width ?? 6) ** 2;
    nx += (by - ay) * w;
    ny += -(bx - ax) * w;
  }
  if (Math.hypot(nx, ny) < 1) return fallback;
  // the camera sits on the open side and faces back towards the plot
  const deg = (Math.atan2(-nx, -ny) * 180) / Math.PI + twist;
  return ((deg + 540) % 360) - 180;
}

/** Bounds [[w, s], [e, n]] of a lon/lat ring, padded by `padM` metres. */
export function plotBounds(plot: LonLat[], padM = 0): [[number, number], [number, number]] | null {
  if (plot.length < 2) return null;
  const loc = ringToLocal(plot);
  const [x0, y0, x1, y1] = bbox([loc]);
  const sw = toLonLat([x0 - padM, y0 - padM]);
  const ne = toLonLat([x1 + padM, y1 + padM]);
  return [sw, ne];
}

// ---------------------------------------------------------------- what to show

export interface ViewSel {
  result: Result | null;
  regimeView: RegimeId | 'auto';
  selectedDesign: DesignId | null;
}

/** The selected design if it is feasible. */
export function currentDesign(s: ViewSel): Design | null {
  if (s.result?.designsPending) return null; // the designs on hand belong to the previous input
  const d = s.result?.designs.find((x) => x.design.id === s.selectedDesign)?.design;
  return d && d.status === 'ok' ? d : null;
}

/** Regime shown: the user's choice, else the selected design's, else the result's main regime. */
export function currentRegime(s: ViewSel): RegimeId | null {
  const r = s.result;
  if (!r) return null;
  if (s.regimeView !== 'auto' && r.envelopes[s.regimeView]) return s.regimeView;
  // while designs are pending, keep the selected design's regime so the envelope doesn't jump mid-drag
  const d = r.designs.find((x) => x.design.id === s.selectedDesign && x.design.status === 'ok')?.design ?? null;
  if (d && r.envelopes[d.regime]) return d.regime;
  if (r.mainRegime && r.envelopes[r.mainRegime]) return r.mainRegime;
  return (Object.keys(r.envelopes)[0] as RegimeId | undefined) ?? null;
}

export function currentEnvelope(s: ViewSel): Envelope | null {
  const g = currentRegime(s);
  return g ? (s.result?.envelopes[g] ?? null) : null;
}

// ---------------------------------------------------------------- zone label anchor

/** Boundary segments of the sub-area polygons, local metres. */
export function zoneSegments(zone: FC): [Pt, Pt][] {
  const segs: [Pt, Pt][] = [];
  const addRing = (ring: GeoJSON.Position[]) => {
    for (let k = 0; k + 1 < ring.length; k++) segs.push([toLocal(ring[k] as LonLat), toLocal(ring[k + 1] as LonLat)]);
  };
  for (const f of zone.features) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === 'Polygon') g.coordinates.forEach(addRing);
    else if (g.type === 'MultiPolygon') g.coordinates.forEach((p) => p.forEach(addRing));
    else if (g.type === 'LineString') addRing(g.coordinates);
  }
  return segs;
}

/** Point of the zone boundary closest to the plot centre (where the "rules valid here" label goes). */
export function nearestOnZone(segs: [Pt, Pt][], plot: LonLat[]): LonLat | null {
  if (!segs.length) return null;
  let c: Pt;
  if (plot.length >= 3) {
    const loc = ringToLocal(plot);
    c = [loc.reduce((a, p) => a + p[0], 0) / loc.length, loc.reduce((a, p) => a + p[1], 0) / loc.length];
  } else {
    c = [0, 0];
  }
  let best: Pt | null = null;
  let bestD = Infinity;
  for (const [a, b] of segs) {
    const { pt } = closestOnSegment(c, a, b);
    const d = dist(pt, c);
    if (d < bestD) {
      bestD = d;
      best = pt;
    }
  }
  return best ? toLonLat(best) : null;
}
