/**
 * Offline site-data pipeline (architecture §3, HANDOFF D7–D9, D16, D18).
 *
 *   npm run pipeline   (= tsx pipeline/build-site-data.ts)
 *
 * Input:  docs/research/data/osm_khaosan_bbox_2026-12-04.json (OSM API map.json)
 *         docs/research/data/demo_plot_corner.geojson, demo_plot.geojson
 * Output: public/data/{buildings,roads,canals,water,zone}.geojson + presets.json (committed)
 *
 * Deterministic: same input, same output. No network.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import osmtogeojson from 'osmtogeojson';
import type * as GeoJSON from 'geojson';
import { toLocal, toLonLat, type LonLat } from '../src/geo/project';
import { ccw, dist, isSimpleRing, pointInRing, ringArea, ringPerimeter, type Pt, type Ring } from '../src/geo/poly';
import type { EdgeTag, Preset, WidthSource } from '../src/types';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'docs/research/data');
const OSM_FILE = path.join(DATA, 'osm_khaosan_bbox_2026-12-04.json');
const OUT = path.join(ROOT, 'public/data');

// ============================================================== types / io

type Tags = Record<string, string>;
interface OsmNode { type: 'node'; id: number; lat: number; lon: number; tags?: Tags }
interface OsmWay { type: 'way'; id: number; nodes: number[]; tags?: Tags }
interface OsmMember { type: 'node' | 'way' | 'relation'; ref: number; role: string }
interface OsmRel { type: 'relation'; id: number; members: OsmMember[]; tags?: Tags }
type OsmEl = OsmNode | OsmWay | OsmRel;

const log = (...a: unknown[]) => console.log(...a);
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const r1 = (v: number) => Math.round(v * 10) / 10;
const ll6 = (p: Pt): LonLat => {
  const q = toLonLat(p);
  return [r6(q[0]), r6(q[1])];
};
const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });

function writeJson(name: string, obj: unknown, pretty = false): number {
  const s = JSON.stringify(obj, null, pretty ? 1 : 0) + '\n';
  fs.writeFileSync(path.join(OUT, name), s);
  return s.length;
}

// ============================================================== geometry helpers (local metres)

function lineLength(l: Pt[]): number {
  let s = 0;
  for (let i = 1; i < l.length; i++) s += dist(l[i - 1], l[i]);
  return s;
}

/** Douglas–Peucker on an open polyline. */
function simplify(l: Pt[], tol: number): Pt[] {
  if (l.length <= 2) return l.slice();
  const keep = new Uint8Array(l.length);
  keep[0] = keep[l.length - 1] = 1;
  const stack: [number, number][] = [[0, l.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = distPtSeg(l[i], l[a], l[b]);
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) {
      keep[bi] = 1;
      stack.push([a, bi], [bi, b]);
    }
  }
  return l.filter((_, i) => keep[i]);
}

function distPtSeg(p: Pt, a: Pt, b: Pt): number {
  return dist(p, closest(p, a, b).pt);
}

function closest(p: Pt, a: Pt, b: Pt): { pt: Pt; t: number } {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  let t = L2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2;
  t = Math.max(0, Math.min(1, t));
  return { pt: [a[0] + t * dx, a[1] + t * dy], t };
}

/** Closest point on a polyline: point, distance, parameter (segment index + t), unit tangent. */
function nearestOnLine(p: Pt, l: Pt[]): { pt: Pt; d: number; s: number; tan: Pt } {
  let best = { pt: l[0], d: Infinity, s: 0, tan: [1, 0] as Pt };
  for (let i = 0; i + 1 < l.length; i++) {
    const c = closest(p, l[i], l[i + 1]);
    const d = dist(p, c.pt);
    if (d < best.d) {
      const L = dist(l[i], l[i + 1]) || 1;
      best = { pt: c.pt, d, s: i + c.t, tan: [(l[i + 1][0] - l[i][0]) / L, (l[i + 1][1] - l[i][1]) / L] };
    }
  }
  return best;
}

/** Point at parameter s (segment index + t) on a polyline. */
function atParam(l: Pt[], s: number): Pt {
  const i = Math.min(Math.floor(s), l.length - 2);
  const t = s - i;
  return [l[i][0] + t * (l[i + 1][0] - l[i][0]), l[i][1] + t * (l[i + 1][1] - l[i][1])];
}

/** Sub-polyline between parameters s0 and s1 (reversed when s0 > s1). */
function subLine(l: Pt[], s0: number, s1: number): Pt[] {
  if (s0 > s1) return subLine(l, s1, s0).reverse();
  const out: Pt[] = [atParam(l, s0)];
  for (let i = Math.floor(s0) + 1; i <= Math.floor(s1) && i < l.length; i++) if (i > s0 && i < s1) out.push(l[i]);
  out.push(atParam(l, s1));
  return out;
}

/** Sample a polyline every `step` m: origin, unit tangent, distance along. */
function* samples(l: Pt[], step: number): Generator<{ o: Pt; u: Pt }> {
  for (let i = 0; i + 1 < l.length; i++) {
    const a = l[i], b = l[i + 1];
    const L = dist(a, b);
    if (L < 1) continue;
    const u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    for (let k = 0; k < L; k += step) yield { o: [a[0] + u[0] * k, a[1] + u[1] * k], u };
  }
}

function segIntersect(a: Pt, b: Pt, c: Pt, d: Pt): { t: number; u: number } | null {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}

/** Uniform grid of segments for ray casting. */
class SegGrid {
  private cells = new Map<string, [Pt, Pt][]>();
  constructor(private cs = 20) {}
  add(a: Pt, b: Pt) {
    const s: [Pt, Pt] = [a, b];
    for (let gx = Math.floor(Math.min(a[0], b[0]) / this.cs); gx <= Math.floor(Math.max(a[0], b[0]) / this.cs); gx++)
      for (let gy = Math.floor(Math.min(a[1], b[1]) / this.cs); gy <= Math.floor(Math.max(a[1], b[1]) / this.cs); gy++) {
        const k = gx + ',' + gy;
        const c = this.cells.get(k);
        if (c) c.push(s);
        else this.cells.set(k, [s]);
      }
  }
  addRing(r: Ring) {
    for (let i = 0; i < r.length; i++) this.add(r[i], r[(i + 1) % r.length]);
  }
  /** Distance along the ray o + t·d (d unit) to the first segment, or maxd. */
  ray(o: Pt, d: Pt, maxd: number): number {
    const cand = new Set<[Pt, Pt]>();
    for (let t = 0; t <= maxd + this.cs; t += this.cs / 2) {
      const cx = Math.floor((o[0] + d[0] * t) / this.cs), cy = Math.floor((o[1] + d[1] * t) / this.cs);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of this.cells.get(cx + a + ',' + (cy + b)) ?? []) cand.add(s);
    }
    let best = maxd;
    const far: Pt = [o[0] + d[0] * maxd, o[1] + d[1] * maxd];
    for (const [a, b] of cand) {
      const x = segIntersect(o, far, a, b);
      if (x && x.t * maxd > 1e-6 && x.t * maxd < best) best = x.t * maxd;
    }
    return best;
  }
}

/** Python statistics.quantiles(data, n=4)[0] (the 'exclusive' method), as in docs/research/scripts/roadwidth.py. */
function p25(v: number[]): number {
  const d = [...v].sort((a, b) => a - b);
  const n = 4, m = d.length + 1;
  let j = Math.floor(m / n);
  const delta = m - j * n;
  j = Math.max(1, Math.min(d.length - 1, j));
  return (d[j - 1] * (n - delta) + d[j] * delta) / n;
}

const median = (v: number[]) => {
  const d = [...v].sort((a, b) => a - b);
  const m = d.length >> 1;
  return d.length % 2 ? d[m] : (d[m - 1] + d[m]) / 2;
};

// ============================================================== load OSM

const osm = JSON.parse(fs.readFileSync(OSM_FILE, 'utf8')) as { elements: OsmEl[] };
const nodeLL = new Map<number, LonLat>();
const ways = new Map<number, OsmWay>();
const rels: OsmRel[] = [];
for (const e of osm.elements) {
  if (e.type === 'node') nodeLL.set(e.id, [e.lon, e.lat]);
  else if (e.type === 'way') ways.set(e.id, e);
  else rels.push(e);
}
const wayLocal = (w: OsmWay): Pt[] => w.nodes.map((n) => toLocal(nodeLL.get(n)!));
log(`OSM: ${nodeLL.size} nodes, ${ways.size} ways, ${rels.length} relations`);

/**
 * Chain ways into polylines through shared end nodes. Each input is [nodeIds]; the output keeps node ids so
 * that callers can map back to coordinates. Direction of the first piece is kept; others are reversed as needed.
 */
function chainNodeLists(lists: number[][]): number[][] {
  const left = lists.map((l) => l.slice());
  const out: number[][] = [];
  while (left.length) {
    let cur = left.shift()!;
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const w = left[i];
        const a = cur[0], b = cur[cur.length - 1], c = w[0], d = w[w.length - 1];
        if (a === b) break; // closed loop
        let next: number[] | null = null;
        if (b === c) next = cur.concat(w.slice(1));
        else if (b === d) next = cur.concat(w.slice(0, -1).reverse());
        else if (a === d) next = w.concat(cur.slice(1));
        else if (a === c) next = w.slice().reverse().concat(cur.slice(1));
        if (next) {
          cur = next;
          left.splice(i, 1);
          grew = true;
          break;
        }
      }
    }
    out.push(cur);
  }
  return out;
}
const nodesToLocal = (ids: number[]): Pt[] => ids.map((n) => toLocal(nodeLL.get(n)!));

// ============================================================== 1. buildings

const TEMPLE = new Set(['temple', 'mosque', 'church', 'chapel', 'shrine', 'cathedral']);
const LIGHT = new Set(['roof', 'carport', 'kiosk', 'garage', 'garages', 'shed', 'hut']);
const HOUSE = new Set(['house', 'detached', 'residential', 'terrace', 'semidetached_house', 'bungalow']);
const STOREY = 3.3; // m per storey (architecture §3)
const ROOF = 1.0; // roof allowance (m)
const TEMPLE_H = 10; // single tall volume (m)
const KNN = 8;
const KNN_RADIUS = 200; // m: neighbours further than this are not "local"
const KNN_MIN = 3;

function parseLevels(s?: string): number | null {
  if (!s) return null;
  const v = s.split(/[;,]/).map((x) => parseFloat(x)).filter((x) => Number.isFinite(x) && x > 0 && x < 100);
  return v.length ? Math.max(...v) : null;
}
function parseHeight(s?: string): number | null {
  if (!s) return null;
  const v = parseFloat(s);
  return Number.isFinite(v) && v >= 2 && v < 300 ? v : null;
}

interface Bld {
  id: string;
  kind: string;
  name?: string;
  rings: Ring[][]; // polygons: [outer, ...holes], lon/lat-free local metres
  ll: LonLat[][][]; // polygons in lon/lat (rounded on output)
  c: Pt; // centroid (vertex mean of the first outer)
  levels: number | null;
  height: number | null;
  estimated: boolean;
  how: string;
}

function buildBuildings(): Bld[] {
  const gj = osmtogeojson(osm, { flatProperties: false }) as GeoJSON.FeatureCollection;
  // ways that are members of building multipolygons (the relation is the building)
  const relMembers = new Set<number>();
  const outlineHeight = new Map<number, number>(); // type=building relation: outline way -> tallest part
  let bRels = 0;
  for (const r of rels) {
    if (!r.tags?.building) continue;
    bRels++;
    if (r.tags.type === 'multipolygon') for (const m of r.members) if (m.type === 'way') relMembers.add(m.ref);
    if (r.tags.type === 'building') {
      const outline = r.members.find((m) => m.role === 'outline' && m.type === 'way');
      const hs = r.members
        .filter((m) => m.role === 'part' && m.type === 'way')
        .map((m) => parseHeight(ways.get(m.ref)?.tags?.height))
        .filter((h): h is number => h !== null);
      if (outline && hs.length) outlineHeight.set(outline.ref, Math.max(...hs));
    }
  }
  const out: Bld[] = [];
  let dropped = { part: 0, tainted: 0, dupMember: 0, nonPoly: 0 };
  const relOk: string[] = [];
  for (const f of gj.features) {
    const p = f.properties as { type: string; id: number; tags: Tags; tainted?: boolean };
    const t = p.tags ?? {};
    if (!t.building || t.building === 'no') continue;
    if (t['building:part']) { dropped.part++; continue; }
    if (f.geometry.type !== 'Polygon' && f.geometry.type !== 'MultiPolygon') { dropped.nonPoly++; continue; }
    if (p.tainted) { dropped.tainted++; continue; }
    if (p.type === 'way' && relMembers.has(p.id) ) { dropped.dupMember++; continue; }
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    const ll: LonLat[][][] = [];
    const rings: Ring[][] = [];
    for (const poly of polys) {
      const pl: LonLat[][] = [];
      const pr: Ring[] = [];
      for (const ring of poly) {
        const open = (ring as LonLat[]).slice(0, -1);
        if (open.length < 3) continue;
        pl.push(open);
        pr.push(open.map((q) => toLocal(q)));
      }
      if (pl.length && Math.abs(ringArea(pr[0])) > 0.5) { ll.push(pl); rings.push(pr); }
    }
    if (!rings.length) { dropped.nonPoly++; continue; }
    if (p.type === 'relation') relOk.push(`r${p.id}`);
    const o = rings[0][0];
    const c: Pt = [o.reduce((s, q) => s + q[0], 0) / o.length, o.reduce((s, q) => s + q[1], 0) / o.length];
    const name = t['name:en'] || t.name || undefined;
    const b: Bld = { id: (p.type === 'way' ? 'w' : 'r') + p.id, kind: t.building, name, rings, ll, c, levels: null, height: null, estimated: true, how: '' };
    const lv = parseLevels(t['building:levels']);
    const h = parseHeight(t.height);
    const partH = p.type === 'way' ? outlineHeight.get(p.id) : undefined;
    if (lv !== null) Object.assign(b, { levels: lv, height: lv * STOREY + ROOF, estimated: false, how: 'levels' });
    else if (h !== null) Object.assign(b, { levels: null, height: h, estimated: false, how: 'height' });
    else if (partH !== undefined) Object.assign(b, { levels: null, height: partH, estimated: false, how: 'parts' });
    else if (TEMPLE.has(t.building) || t.amenity === 'place_of_worship') Object.assign(b, { levels: null, height: TEMPLE_H, how: 'temple' });
    else if (LIGHT.has(t.building)) Object.assign(b, { levels: 1, height: STOREY + ROOF, how: 'light' });
    out.push(b);
  }
  log(`buildings: ${bRels} building relations in the extract; kept as polygons: ${relOk.join(' ')}`);
  log(`buildings: dropped`, dropped);

  // kNN estimate for the rest
  const known = out.filter((b) => b.how === 'levels');
  for (const b of out) {
    if (b.how) continue;
    const near = known
      .map((k) => ({ d: dist(k.c, b.c), lv: k.levels! }))
      .filter((x) => x.d <= KNN_RADIUS)
      .sort((x, y) => x.d - y.d)
      .slice(0, KNN);
    let lv: number;
    if (near.length >= KNN_MIN) { lv = Math.max(1, Math.round(median(near.map((x) => x.lv)))); b.how = 'knn'; }
    else { lv = HOUSE.has(b.kind) ? 2 : 3; b.how = 'type'; }
    b.levels = lv;
    b.height = lv * STOREY + ROOF;
  }
  const hist: Record<string, number> = {};
  for (const b of out) hist[b.how] = (hist[b.how] ?? 0) + 1;
  log(`buildings: ${out.length} (height from:`, hist, ')');
  return out;
}

const blds = buildBuildings();

// ============================================================== 2. roads

const MAIN = new Set(['primary', 'secondary', 'tertiary', 'primary_link', 'secondary_link', 'tertiary_link']);
const MINOR = new Set(['unclassified', 'residential', 'living_street']);
const RANK = ['primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'pedestrian', 'service'];
/** Ways whose geometry is covered by a merged dual carriageway (the roundabout sits in Ratchadamnoen Klang's median). */
const DROP_NAMES = new Set(['Democracy Monument Circle']);
const isAscii = (s?: string) => !!s && /^[\x20-\x7e]+$/.test(s);
const enName = (t: Tags) => t['name:en'] || (isAscii(t.name) ? t.name : undefined);
const thName = (t: Tags) => t['name:th'] || (t.name && !isAscii(t.name) ? t.name : undefined);
/** Canonical spellings where OSM has typo variants of the same Thai name. */
const CANON_BY_TH: Record<string, string> = {
  'ซอยดำเนินกลางเหนือ': 'Soi Damnoen Klang Nuea',
  'ซอยดำเนินกลางใต้': 'Soi Damnoen Klang Tai',
  'ถนนราชดำเนินกลาง': 'Ratchadamnoen Klang Avenue',
};

/** Width seed table: docs/research/site-data-and-stack.md (D9, D16). */
const SEED: Record<string, { w: number; src: WidthSource }> = {
  'Khao San Road': { w: 14.7, src: 'polygon' },
  'Chakrabongse Road': { w: 17, src: 'gap_p25' },
  'Tanao Road': { w: 11, src: 'gap_p25' },
  'Ram Buttri Road': { w: 15, src: 'gap_p25' },
  'Kraisi Road': { w: 15, src: 'gap_p25' },
  'Dinso Road': { w: 14, src: 'gap_p25' },
  'Phra Sumen Road': { w: 23, src: 'gap_p25' },
  'Ratchadamnoen Klang Avenue': { w: 60, src: 'manual' },
  'Phra Athit Road': { w: 12, src: 'manual' },
  'Soi Ram Buttri': { w: 16, src: 'gap_p25' },
  'Tani Road': { w: 18, src: 'gap_p25' },
  'Soi Damnoen Klang Nuea': { w: 5, src: 'manual' },
};
const DEFAULT_W = 4;
const GAP_MIN_N = 20; // samples needed to trust a computed gap
const GAP_MAX = 25; // m: above this the building gap is not a road width
/**
 * Lane-count estimate for main roads the gap method can't measure (v2, G1). Calibrated on the measured roads
 * of this extract: the narrowest measured road with each lane count is Tanao (2 lanes, 11 m), Dinso (3, 14 m)
 * and Chakrabongse (4, 17 m), which is exactly 3 m a lane plus 5 m of kerbs and footpaths. Using the narrowest
 * keeps the estimate at the low end of what this area's main roads measure. Applied to tertiary and above only:
 * residential sois with a lanes tag are often far narrower than their tag suggests (Soi Damnoen Klang Tai
 * is tagged 2 lanes beside the 5 m Nuea).
 */
const LANE_W = 3;
const KERBS_W = 5;
const laneWidth = (lanes: number) => LANE_W * lanes + KERBS_W;

function isPublicRoad(w: OsmWay): boolean {
  const t = w.tags ?? {};
  const hw = t.highway;
  if (!hw || t.area === 'yes') return false;
  if (t.access === 'private' || t.access === 'no') return false;
  const named = !!(t.name || t['name:en']);
  if (MAIN.has(hw) || MINOR.has(hw)) return true;
  if (hw === 'pedestrian') return named && w.nodes[0] !== w.nodes[w.nodes.length - 1];
  if (hw === 'service') {
    if (t.service === 'driveway' || t.service === 'parking_aisle') return false;
    return t.service === 'alley' || named;
  }
  return false;
}

interface Road {
  id: string;
  name: string;
  nameTh?: string;
  highway: string;
  width: number;
  widthSource: WidthSource;
  lines: Pt[][];
  dual?: boolean;
}

const bGrid = new SegGrid(20);
for (const b of blds) for (const poly of b.rings) for (const r of poly) bGrid.addRing(r);

/** 25th-percentile building gap across a centreline (rays every 5 m, both sides < 60 m), as roadwidth.py. */
function gapP25(lines: Pt[][]): { p25: number; n: number } {
  const v: number[] = [];
  for (const l of lines)
    for (const { o, u } of samples(l, 5)) {
      const n: Pt = [-u[1], u[0]];
      const a = bGrid.ray(o, n, 60), b = bGrid.ray(o, [-n[0], -n[1]], 60);
      if (a < 60 && b < 60) v.push(a + b);
    }
  return { p25: v.length >= 4 ? p25(v) : NaN, n: v.length };
}

/**
 * Dual-carriageway midline. Pairs each sample on a one-way piece with the nearest opposite-direction piece
 * (anti-parallel within 30°, 4–80 m away), keeps pairs near the median spacing, and orders the midpoints along
 * the road's principal axis (10 m bins, then a light smoothing and simplification).
 */
function dualMidline(pieces: Pt[][]): { line: Pt[]; frac: number; spacing: number } {
  type Pair = { m: Pt; d: number };
  const pairs: Pair[] = [];
  let total = 0;
  for (let i = 0; i < pieces.length; i++)
    for (const { o, u } of samples(pieces[i], 4)) {
      total++;
      let best: { pt: Pt; d: number } | null = null;
      for (let j = 0; j < pieces.length; j++) {
        if (j === i) continue;
        const q = nearestOnLine(o, pieces[j]);
        if (q.d < 4 || q.d > 80) continue;
        if (u[0] * q.tan[0] + u[1] * q.tan[1] > -Math.cos(Math.PI / 6)) continue;
        if (!best || q.d < best.d) best = { pt: q.pt, d: q.d };
      }
      if (best) pairs.push({ m: [(o[0] + best.pt[0]) / 2, (o[1] + best.pt[1]) / 2], d: best.d });
    }
  if (pairs.length < 4) return { line: [], frac: 0, spacing: 0 };
  const D = median(pairs.map((p) => p.d));
  const good = pairs.filter((p) => p.d >= 0.6 * D && p.d <= 1.5 * D).map((p) => p.m);
  // principal axis
  const mx = good.reduce((s, p) => s + p[0], 0) / good.length, my = good.reduce((s, p) => s + p[1], 0) / good.length;
  let sxx = 0, sxy = 0, syy = 0;
  for (const [x, y] of good) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2; }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ax: Pt = [Math.cos(ang), Math.sin(ang)];
  const bins = new Map<number, Pt[]>();
  for (const p of good) {
    const k = Math.floor(((p[0] - mx) * ax[0] + (p[1] - my) * ax[1]) / 10);
    (bins.get(k) ?? bins.set(k, []).get(k)!).push(p);
  }
  const pts: Pt[] = [...bins.entries()].sort((a, b) => a[0] - b[0]).map(([, ps]) => [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length]);
  const smooth: Pt[] = pts.map((p, i) => {
    if (i === 0 || i === pts.length - 1) return p;
    return [(pts[i - 1][0] + 2 * p[0] + pts[i + 1][0]) / 4, (pts[i - 1][1] + 2 * p[1] + pts[i + 1][1]) / 4];
  });
  return { line: simplify(smooth, 0.5), frac: pairs.length / total, spacing: D };
}

function slug(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function buildRoads(): Road[] {
  const pub = [...ways.values()].filter(isPublicRoad).filter((w) => !DROP_NAMES.has(enName(w.tags!) ?? ''));
  // union-find over named ways: same Thai name or same English name = one logical road
  const parent = new Map<number, number>();
  const find = (x: number): number => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x)!)), parent.get(x)!));
  const keyOwner = new Map<string, number>();
  for (const w of pub) {
    parent.set(w.id, w.id);
    for (const k of [enName(w.tags!), thName(w.tags!)]) {
      if (!k) continue;
      const o = keyOwner.get(k);
      if (o === undefined) keyOwner.set(k, w.id);
      else parent.set(find(w.id), find(o));
    }
  }
  const groups = new Map<number, OsmWay[]>();
  for (const w of pub) {
    const named = enName(w.tags!) || thName(w.tags!);
    const k = named ? find(w.id) : -w.id; // unnamed: its own road
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(w);
  }

  const roads: Road[] = [];
  const usedIds = new Set<string>();
  const dualLog: string[] = [];
  const unmeasured: string[] = [];
  const laneLog: string[] = [];
  // median lane count per main-road class, over the public ways of that class that carry a lanes tag
  const classLanes = new Map<string, number>();
  for (const hw of ['primary', 'secondary', 'tertiary']) {
    const v = pub.filter((w) => w.tags!.highway === hw && /^[1-9]$/.test(w.tags!.lanes ?? '')).map((w) => Number(w.tags!.lanes));
    if (v.length >= 5) classLanes.set(hw, Math.floor(median(v)));
  }
  log(`roads: median lanes by class (tagged ways): ${[...classLanes].map(([k, v]) => `${k} ${v}`).join(', ')}`);
  for (const g of groups.values()) {
    const len = (w: OsmWay) => lineLength(wayLocal(w));
    const tally = (f: (t: Tags) => string | undefined) => {
      const m = new Map<string, number>();
      for (const w of g) { const v = f(w.tags!); if (v) m.set(v, (m.get(v) ?? 0) + len(w)); }
      return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    };
    const th = tally(thName);
    const en = (th && CANON_BY_TH[th]) || tally(enName);
    const name = en || th || 'Unnamed soi';
    let id = en ? slug(en) : `w${Math.min(...g.map((w) => w.id))}`;
    if (usedIds.has(id)) { let i = 2; while (usedIds.has(`${id}-${i}`)) i++; id = `${id}-${i}`; }
    usedIds.add(id);
    const highway = g.map((w) => w.tags!.highway).sort((a, b) => RANK.indexOf(a) - RANK.indexOf(b))[0];

    // dual carriageway?
    const oneway = g.filter((w) => w.tags!.oneway === 'yes' || w.tags!.oneway === '-1');
    let lines: Pt[][];
    let dual = false;
    const forceDual = th === 'ถนนราชดำเนินกลาง';
    if (oneway.length >= 2) {
      // raw ways in travel direction (chaining could join the two carriageways at a U-turn)
      const raw = oneway.map((w) => { const l = wayLocal(w); return w.tags!.oneway === '-1' ? l.reverse() : l; });
      const m = dualMidline(raw);
      const pairedLen = m.frac * raw.reduce((s, l) => s + lineLength(l), 0);
      if (m.line.length >= 2 && (forceDual || (m.frac >= 0.5 && pairedLen >= 150))) {
        dual = true;
        const twoWay = g.filter((w) => !oneway.includes(w));
        lines = [m.line, ...chainNodeLists(twoWay.map((w) => w.nodes)).map(nodesToLocal)];
        dualLog.push(`${name}: ${oneway.length} one-way pieces -> 1 midline (${Math.round(lineLength(m.line))} m, carriageways ${r1(m.spacing)} m apart, ${Math.round(m.frac * 100)} % paired)`);
      } else if (m.frac > 0.2) {
        dualLog.push(`  (not merged: ${name}, ${Math.round(m.frac * 100)} % paired, ${Math.round(pairedLen)} m)`);
      }
    }
    if (!dual) lines = chainNodeLists(g.map((w) => w.nodes)).map(nodesToLocal);

    // width
    let width: number, widthSource: WidthSource;
    const seed = en ? SEED[en] : undefined;
    const wTags = g.map((w) => parseFloat(w.tags!.width ?? '')).filter((v) => Number.isFinite(v) && v > 0);
    if (seed) { width = seed.w; widthSource = seed.src; }
    else if (wTags.length) { width = r1(median(wTags)); widthSource = 'osm'; }
    else if (MAIN.has(highway)) {
      // Unlisted main road: the research method (floor of the p25 building gap) where it is trustworthy.
      // A p25 above GAP_MAX means the gap spans compounds or open space (the cases the research table set by
      // hand after an imagery check); those fall back to the flagged default instead of a made-up number.
      const gp = gapP25(lines!);
      const lanes = tally((t) => (/^[1-9]$/.test(t.lanes ?? '') ? t.lanes : undefined));
      if (gp.n >= GAP_MIN_N && gp.p25 <= GAP_MAX) { width = Math.floor(gp.p25); widthSource = 'gap_p25'; }
      else if (lanes) {
        // the length-weighted most common lane count along the road
        // a merged dual carriageway: the tag counts one carriageway's lanes
        width = laneWidth(Number(lanes) * (dual ? 2 : 1));
        widthSource = 'lanes';
        laneLog.push(`${name} (${highway}, ${lanes} lanes${dual ? ' per carriageway' : ''} -> ${width} m; p25 gap ${gp.n ? `${Math.round(gp.p25)} m over ${gp.n} samples` : 'none'})`);
      } else {
        // no lane count either: the median lane count of tagged roads of the same class in the extract
        // (not for slip roads: a _link is usually one or two lanes, whatever its parent class)
        const cl = highway.endsWith('_link') ? undefined : classLanes.get(highway);
        if (cl) {
          width = laneWidth(cl * (dual ? 2 : 1));
          widthSource = 'class';
          laneLog.push(`${name} (${highway}, no lanes tag: ${cl} lanes as the class median -> ${width} m)`);
        } else {
          width = DEFAULT_W;
          widthSource = 'default';
          if (en) unmeasured.push(`${name} (${highway}; ${gp.n ? `p25 gap ${Math.round(gp.p25)} m over ${gp.n} samples` : 'no samples'})`);
        }
      }
    } else {
      // Minor road (soi, trok, alley): the narrow default. The building-gap method was tried here (v2) and
      // overstates sois badly (Trok Khian Niwat 13 m, Soi Damnoen Klang Tai 11 m against 5 m for the imagery-
      // checked Nuea next to it): soi gaps run into courtyards and temple grounds. A narrow soi gets the larger
      // class 2 setback, so 4 m is the safe side.
      width = DEFAULT_W;
      widthSource = 'default';
    }

    roads.push({ id, name, nameTh: th, highway, width, widthSource, lines: lines!.filter((l) => l.length >= 2), dual });
  }
  for (const l of dualLog) log('roads: ' + l);
  log(`roads: main roads estimated from lane counts: ${laneLog.join('; ')}`);
  log(`roads: named main roads left at the ${DEFAULT_W} m default (check on imagery): ${unmeasured.join('; ') || 'none'}`);
  // validation of the gap method against the research table (roadwidth.py)
  for (const n of ['Khao San Road', 'Chakrabongse Road', 'Tanao Road', 'Phra Sumen Road']) {
    const r = roads.find((x) => x.name === n);
    if (r) { const gp = gapP25(r.lines); log(`roads: check ${n}: p25 gap ${r1(gp.p25)} m (${gp.n} samples), seed ${r.width} m ${r.widthSource}`); }
  }
  // Khaosan polygon width (2A/P of the pedestrian area)
  for (const w of ways.values()) {
    const t = w.tags ?? {};
    if (t.area === 'yes' && t.highway === 'pedestrian' && enName(t) === 'Khao San Road') {
      const r = wayLocal(w).slice(0, -1);
      log(`roads: Khao San Road area polygon w${w.id}: 2A/P = ${r1((2 * Math.abs(ringArea(r))) / ringPerimeter(r))} m`);
    }
  }
  return roads;
}

const roads = buildRoads();
log(`roads: ${roads.length} logical roads (${roads.filter((r) => r.widthSource === 'default').length} at the ${DEFAULT_W} m default)`);

// ============================================================== 3. water + canals

/** Rings from a multipolygon relation's present members; open chains are closed only across a short gap. */
function relRings(r: OsmRel, role: 'outer' | 'inner'): { rings: number[][]; dropped: number } {
  const lists = r.members.filter((m) => m.type === 'way' && (m.role || 'outer') === role && ways.has(m.ref)).map((m) => ways.get(m.ref)!.nodes);
  const rings: number[][] = [];
  let dropped = 0;
  for (const c of chainNodeLists(lists)) {
    if (c[0] === c[c.length - 1]) rings.push(c.slice(0, -1));
    else {
      const gap = dist(toLocal(nodeLL.get(c[0])!), toLocal(nodeLL.get(c[c.length - 1])!));
      if (gap < 100) rings.push(c);
      else dropped++;
    }
  }
  return { rings, dropped };
}

interface WaterPoly { id: string; kind: string; rings: Ring[] }

function buildWater(): WaterPoly[] {
  const out: WaterPoly[] = [];
  const isWater = (t: Tags) => t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin';
  const decorative = (t: Tags) => t.amenity === 'fountain' || t.man_made === 'water_well';
  for (const w of ways.values()) {
    const t = w.tags ?? {};
    if (!isWater(t) || decorative(t) || w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
    out.push({ id: `w${w.id}`, kind: t.water ?? t.natural ?? 'water', rings: [ccw(wayLocal(w).slice(0, -1))] });
  }
  for (const r of rels) {
    const t = r.tags ?? {};
    if (t.type !== 'multipolygon' || !isWater(t)) continue;
    const outer = relRings(r, 'outer');
    const inner = relRings(r, 'inner');
    if (outer.dropped) log(`water: r${r.id} (${t.water ?? 'water'}): ${outer.dropped} outer chain(s) cut at the bbox edge, dropped`);
    const holes = inner.rings.map((c) => ccw(nodesToLocal(c)).reverse());
    for (const c of outer.rings) {
      const o = ccw(nodesToLocal(c));
      if (o.length < 3 || ringArea(o) < 1) continue;
      out.push({ id: `r${r.id}`, kind: t.water ?? 'water', rings: [o, ...holes.filter((h) => pointInRing(h[0], o))] });
    }
  }
  log(`water: ${out.length} polygons: ${out.map((w) => `${w.id} ${w.kind} ${Math.round(ringArea(w.rings[0]))} m²`).join(', ')}`);
  return out;
}

const water = buildWater();

interface Canal { id: string; name: string; width: number; lines: Pt[][] }

function buildCanals(): Canal[] {
  const wGrid = new SegGrid(20);
  for (const w of water) for (const r of w.rings) wGrid.addRing(r);
  const inWater = (p: Pt) => water.some((w) => pointInRing(p, w.rings[0]) && !w.rings.slice(1).some((h) => pointInRing(p, h)));
  const groups = new Map<string, OsmWay[]>();
  const covered: string[] = [];
  for (const w of ways.values()) {
    const t = w.tags ?? {};
    if (t.waterway !== 'canal' || !t['name:en']) continue;
    if (t.tunnel || t.covered === 'yes' || t.surface) { covered.push(`w${w.id}`); continue; } // culverted / paved over
    (groups.get(t['name:en']) ?? groups.set(t['name:en'], []).get(t['name:en'])!).push(w);
  }
  log(`canals: skipped culverted/covered pieces ${covered.join(' ')}`);
  const out: Canal[] = [];
  for (const [en, g] of groups) {
    const lines = chainNodeLists(g.map((w) => w.nodes)).map(nodesToLocal);
    const v: number[] = [];
    for (const l of lines)
      for (const { o, u } of samples(l, 10)) {
        if (!inWater(o)) continue;
        const n: Pt = [-u[1], u[0]];
        const a = wGrid.ray(o, n, 80), b = wGrid.ray(o, [-n[0], -n[1]], 80);
        if (a < 80 && b < 80) v.push(a + b);
      }
    if (v.length < 3) { log(`canals: ${en}: no water area to measure (${v.length} samples), skipped`); continue; }
    const alt = g[0].tags!['alt_name:en']?.split(';')[0];
    const name = alt && alt !== en ? `${en} (${alt.replace(/^Khlong /, '')})` : en;
    const width = r1(median(v));
    out.push({ id: slug(en), name, width, lines });
    log(`canals: ${name}: ${width} m wide (median of ${v.length} cross-sections), ${Math.round(lines.reduce((s, l) => s + lineLength(l), 0))} m of centreline`);
  }
  return out;
}

const canals = buildCanals();

// ============================================================== 4. zone: Outer Rattanakosin sub-area 1

/**
 * Ordinance 2530 cl. 2(ก): NE = centreline of Khlong Rop Krung (Bang Lamphu) and Phra Sumen Rd; NW = centreline
 * of the Chao Phraya; S = Ratchadamnoen Klang; SW = Chao Fa Rd. Sub-area 4 (cl. 2(ง)) takes the strip between
 * Phra Sumen Rd and the canal east of Prachathipatai Rd, so the NE side switches from the canal to Phra Sumen Rd
 * along Prachathipatai Rd.
 */
function longestChain(pred: (w: OsmWay) => boolean): Pt[] {
  const c = chainNodeLists([...ways.values()].filter(pred).map((w) => w.nodes)).map(nodesToLocal);
  return c.sort((a, b) => lineLength(b) - lineLength(a))[0];
}

interface Junction { sa: number; sb: number; pa: Pt; pb: Pt }
/** Where polyline a meets polyline b: their crossing, else their closest approach (vertex to segment). */
function junction(a: Pt[], b: Pt[]): Junction {
  for (let i = 0; i + 1 < a.length; i++)
    for (let j = 0; j + 1 < b.length; j++) {
      const x = segIntersect(a[i], a[i + 1], b[j], b[j + 1]);
      if (x) { const p = atParam(a, i + x.t); return { sa: i + x.t, sb: j + x.u, pa: p, pb: p }; }
    }
  let best: Junction & { d: number } = { sa: 0, sb: 0, pa: a[0], pb: b[0], d: Infinity };
  for (let i = 0; i < a.length; i++) { const q = nearestOnLine(a[i], b); if (q.d < best.d) best = { sa: i, sb: q.s, pa: a[i], pb: q.pt, d: q.d }; }
  for (let j = 0; j < b.length; j++) { const q = nearestOnLine(b[j], a); if (q.d < best.d) best = { sa: q.s, sb: j, pa: q.pt, pb: b[j], d: q.d }; }
  return best;
}

function buildZone(): Ring {
  const t = (w: OsmWay) => w.tags ?? {};
  const river = longestChain((w) => t(w).waterway === 'river' && t(w)['name:en'] === 'Chao Phraya River');
  const canal = longestChain((w) => t(w).waterway === 'canal' && t(w)['name:en'] === 'Khlong Rop Krung');
  const prach = longestChain((w) => isPublicRoad(w) && t(w)['name:en'] === 'Prachathipatai Road');
  const sumen = longestChain((w) => isPublicRoad(w) && t(w)['name:en'] === 'Phra Sumen Road');
  const ratch = roads.find((r) => r.nameTh === 'ถนนราชดำเนินกลาง')!.lines[0];
  const chaofa = longestChain((w) => isPublicRoad(w) && t(w)['name:en'] === 'Chao Fa Road');
  const seq = [river, canal, prach, sumen, ratch, chaofa];
  const J = seq.map((l, i) => junction(l, seq[(i + 1) % seq.length])); // J[i]: line i -> line i+1
  const ring: Pt[] = [];
  for (let i = 0; i < seq.length; i++) {
    const jin = J[(i + seq.length - 1) % seq.length]; // previous line -> this one (sb is on this line)
    const jout = J[i];
    ring.push(...subLine(seq[i], jin.sb, jout.sa));
  }
  let z = ccw(simplify([...ring, ring[0]], 1).slice(0, -1));
  if (!isSimpleRing(z)) throw new Error('zone ring is not simple');
  log(`zone: sub-area 1 ring ${z.length} vertices, ${Math.round(ringArea(z) / 1e4 * 100) / 100} ha, perimeter ${Math.round(ringPerimeter(z))} m; junction gaps ${J.map((j) => r1(dist(j.pa, j.pb))).join(' / ')} m`);
  return z;
}

const zone = buildZone();

// ============================================================== 5. presets

function readRing(file: string): LonLat[] {
  const g = JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8')) as GeoJSON.FeatureCollection<GeoJSON.Polygon>;
  const r = g.features[0].geometry.coordinates[0] as LonLat[];
  const open = r.slice(0, -1).map(([x, y]) => [Math.round(x * 1e7) / 1e7, Math.round(y * 1e7) / 1e7] as LonLat);
  return ringArea(open.map((p) => toLocal(p))) < 0 ? open.reverse() : open;
}

function roadEdge(name: string): EdgeTag {
  const r = roads.find((x) => x.name === name);
  if (!r) throw new Error(`preset road not found: ${name}`);
  return { kind: 'road', roadId: r.id, name: r.name, width: r.width, widthSource: r.widthSource, openings: 'auto', auto: false };
}
const neighbour = (): EdgeTag => ({ kind: 'neighbour', openings: 'auto', auto: false });

function buildPresets(): Preset[] {
  const cornerFile = JSON.parse(fs.readFileSync(path.join(DATA, 'demo_plot_corner.geojson'), 'utf8'));
  const cornerEdges = cornerFile.features[0].properties.edges_ccw_from_first_vertex as { kind: string }[];
  const cornerRing = readRing('demo_plot_corner.geojson');
  const byKind: Record<string, () => EdgeTag> = {
    Tanao: () => roadEdge('Tanao Road'),
    Khaosan: () => roadEdge('Khao San Road'),
    Soi: () => roadEdge('Soi Damnoen Klang Nuea'),
    neighbour,
  };
  if (cornerEdges.length !== cornerRing.length) throw new Error('corner preset: edge count != vertex count');
  const vacantRing = readRing('demo_plot.geojson');
  const presets: Preset[] = [
    {
      id: 'corner',
      name: 'Khaosan × Tanao corner',
      description:
        'Four shophouses and the S.P. Silver building assumed assembled into one 588 m² site, with Khao San Rd (N), Tanao Rd (E) and Soi Damnoen Klang Nuea (S) frontages and a party wall (W).',
      ring: cornerRing,
      edges: cornerEdges.map((e) => byKind[e.kind]()),
    },
    {
      id: 'vacant',
      name: 'Vacant lot behind Khaosan',
      description:
        'A 2,023 m² vacant grass lot (OSM way 1510189893) about 10 m behind Khaosan’s south shophouse row: landlocked, with no direct public-road frontage.',
      ring: vacantRing,
      edges: vacantRing.map(neighbour),
    },
  ];
  for (const p of presets) {
    const a = ringArea(p.ring.map((q) => toLocal(q)));
    log(`presets: ${p.id}: ${p.ring.length} vertices, ${r1(a)} m², edges ${p.edges.map((e) => e.roadId ?? e.kind).join(', ')}, in zone: ${p.ring.every((q) => pointInRing(toLocal(q), zone))}`);
  }
  return presets;
}

const presets = buildPresets();

// ============================================================== write

fs.mkdirSync(OUT, { recursive: true });
const lineGeom = (lines: Pt[][]): GeoJSON.Geometry => {
  const ls = lines.map((l) => l.map(ll6)).map((l) => l.filter((p, i) => i === 0 || p[0] !== l[i - 1][0] || p[1] !== l[i - 1][1])).filter((l) => l.length >= 2);
  return ls.length === 1 ? { type: 'LineString', coordinates: ls[0] } : { type: 'MultiLineString', coordinates: ls };
};
const polyGeom = (polys: LonLat[][][] | Ring[][], local: boolean): GeoJSON.Geometry => {
  const conv = (r: Pt[] | LonLat[]) => {
    const q = (local ? (r as Pt[]).map(ll6) : (r as LonLat[]).map(([x, y]) => [r6(x), r6(y)] as LonLat)).filter(
      (p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1],
    );
    if (q.length && (q[0][0] !== q[q.length - 1][0] || q[0][1] !== q[q.length - 1][1])) q.push(q[0]);
    return q;
  };
  const ps = polys.map((poly) => (poly as (Pt[] | LonLat[])[]).map(conv).filter((r) => r.length >= 4)).filter((p) => p.length);
  return ps.length === 1 ? { type: 'Polygon', coordinates: ps[0] } : { type: 'MultiPolygon', coordinates: ps };
};

const sizes: Record<string, number> = {};
sizes['buildings.geojson'] = writeJson(
  'buildings.geojson',
  fc(
    blds.map((b) => ({
      type: 'Feature',
      properties: { id: b.id, height_m: r1(b.height!), levels: b.levels, estimated: b.estimated, kind: b.kind, ...(b.name ? { name: b.name } : {}) },
      geometry: polyGeom(b.ll, false),
    })),
  ),
);
sizes['roads.geojson'] = writeJson(
  'roads.geojson',
  fc(
    roads.map((r) => ({
      type: 'Feature',
      properties: { id: r.id, name: r.name, ...(r.nameTh ? { name_th: r.nameTh } : {}), highway: r.highway, width_m: r.width, width_source: r.widthSource },
      geometry: lineGeom(r.lines),
    })),
  ),
);
sizes['canals.geojson'] = writeJson(
  'canals.geojson',
  fc(canals.map((c) => ({ type: 'Feature', properties: { id: c.id, name: c.name, width_m: c.width }, geometry: lineGeom(c.lines) }))),
);
sizes['water.geojson'] = writeJson(
  'water.geojson',
  fc(water.map((w) => ({ type: 'Feature', properties: { id: w.id, kind: w.kind }, geometry: polyGeom([w.rings], true) }))),
);
sizes['zone.geojson'] = writeJson(
  'zone.geojson',
  fc([
    {
      type: 'Feature',
      properties: {
        name: 'Outer Rattanakosin sub-area 1',
        clause: 'Outer Rattanakosin ordinance 2530, cl. 2(ก)',
        source: 'built from OSM centrelines: Chao Phraya, Khlong Rop Krung, Prachathipatai Rd, Phra Sumen Rd, Ratchadamnoen Klang (merged), Chao Fa Rd',
      },
      geometry: polyGeom([[zone]], true),
    },
  ]),
);
sizes['presets.json'] = writeJson('presets.json', presets, true);
const total = Object.values(sizes).reduce((s, v) => s + v, 0);
log(`wrote ${Object.entries(sizes).map(([k, v]) => `${k} ${Math.round(v / 1024)} KB`).join(', ')}; total ${Math.round(total / 1024)} KB`);
