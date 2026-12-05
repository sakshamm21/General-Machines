/**
 * Planar polygon toolkit in local metres, on top of clipper2-ts (pure TS, synchronous).
 *
 * Conventions
 * - Pt = [x, y] in metres (x east, y north), see project.ts.
 * - Ring = Pt[] without a repeated closing point.
 * - Shape = Ring[]: a Clipper "paths" set with NonZero fill. Outer rings are CCW
 *   (positive area), holes CW. Every function here returns normalised shapes.
 * - Precision: 4 decimals (0.1 mm). Arc tolerance 0.02 m for round joins/ends.
 */
import {
  Clipper,
  ClipType,
  EndType,
  FillRule,
  JoinType,
  PointInPolygonResult,
  type PathD,
  type PathsD,
} from 'clipper2-ts';

export type Pt = [number, number];
export type Ring = Pt[];
export type Shape = Ring[];

export const PRECISION = 4;
export const ARC_TOL = 0.02;
const EPS_AREA = 1e-6;

// ---------- conversion ----------
const toPath = (r: Ring): PathD => r.map(([x, y]) => ({ x, y }));
const toPaths = (s: Shape): PathsD => s.map(toPath);
const fromPath = (p: PathD): Ring => p.map((q) => [q.x, q.y] as Pt);
const fromPaths = (p: PathsD): Shape =>
  p.map(fromPath).filter((r) => r.length >= 3 && Math.abs(ringArea(r)) > EPS_AREA);

// ---------- basic measures ----------
/** Signed area (CCW positive) of a ring. */
export function ringArea(r: Ring): number {
  let a = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const [x1, y1] = r[i];
    const [x2, y2] = r[(i + 1) % n];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

/** Net area of a shape (outer minus holes). */
export function area(s: Shape): number {
  let a = 0;
  for (const r of s) a += ringArea(r);
  return a;
}

export function ringPerimeter(r: Ring): number {
  let p = 0;
  for (let i = 0, n = r.length; i < n; i++) p += dist(r[i], r[(i + 1) % n]);
  return p;
}

/** Total boundary length of a shape (outer rings and holes). */
export function perimeter(s: Shape): number {
  return s.reduce((p, r) => p + ringPerimeter(r), 0);
}

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** Distance from p to segment ab. */
export function distPointSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  let t = L2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Closest point on segment ab to p, plus parameter t in [0,1]. */
export function closestOnSegment(p: Pt, a: Pt, b: Pt): { pt: Pt; t: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  let t = L2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2;
  t = Math.max(0, Math.min(1, t));
  return { pt: [a[0] + t * dx, a[1] + t * dy], t };
}

/** Minimum distance between two segments (0 if they intersect). */
export function distSegmentSegment(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    distPointSegment(a, c, d),
    distPointSegment(b, c, d),
    distPointSegment(c, a, b),
    distPointSegment(d, a, b),
  );
}

function orient(a: Pt, b: Pt, c: Pt): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/** Proper or touching intersection test between segments ab and cd. */
export function segmentsIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return true;
  const on = (p: Pt, q: Pt, r: Pt) =>
    Math.min(p[0], q[0]) - 1e-12 <= r[0] && r[0] <= Math.max(p[0], q[0]) + 1e-12 &&
    Math.min(p[1], q[1]) - 1e-12 <= r[1] && r[1] <= Math.max(p[1], q[1]) + 1e-12;
  if (o1 === 0 && on(a, b, c)) return true;
  if (o2 === 0 && on(a, b, d)) return true;
  if (o3 === 0 && on(c, d, a)) return true;
  if (o4 === 0 && on(c, d, b)) return true;
  return false;
}

/** True if a ring has no self-intersections (non-adjacent edges don't touch). */
export function isSimpleRing(r: Ring): boolean {
  const n = r.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) {
    const a = r[i];
    const b = r[(i + 1) % n];
    if (dist(a, b) < 1e-9) return false;
    for (let j = i + 1; j < n; j++) {
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
      if (segmentsIntersect(a, b, r[j], r[(j + 1) % n])) return false;
    }
  }
  return true;
}

/** Normalise a single ring to CCW, drop duplicate consecutive points. */
export function ccw(r: Ring): Ring {
  const out: Ring = [];
  for (const p of r) {
    const last = out[out.length - 1];
    if (!last || dist(last, p) > 1e-9) out.push([p[0], p[1]]);
  }
  if (out.length > 1 && dist(out[0], out[out.length - 1]) < 1e-9) out.pop();
  return ringArea(out) < 0 ? out.reverse() : out;
}

// ---------- booleans ----------
export function union(...shapes: Shape[]): Shape {
  const all = shapes.flat();
  if (all.length === 0) return [];
  return fromPaths(Clipper.booleanOpD(ClipType.Union, toPaths(all), null, FillRule.NonZero, PRECISION));
}

export function difference(a: Shape, b: Shape): Shape {
  if (a.length === 0) return [];
  if (b.length === 0) return normalise(a);
  return fromPaths(Clipper.differenceD(toPaths(a), toPaths(b), FillRule.NonZero, PRECISION));
}

export function intersection(a: Shape, b: Shape): Shape {
  if (a.length === 0 || b.length === 0) return [];
  return fromPaths(Clipper.intersectD(toPaths(a), toPaths(b), FillRule.NonZero, PRECISION));
}

/** Clean a shape: resolve orientation/overlaps via a self-union. */
export function normalise(s: Shape): Shape {
  if (s.length === 0) return [];
  // NB: the 2-argument unionD overload rounds to 2 decimals (1 cm); always pass PRECISION.
  return fromPaths(Clipper.booleanOpD(ClipType.Union, toPaths(s), null, FillRule.NonZero, PRECISION));
}

// ---------- offsets ----------
/** Offset a closed shape by delta metres (negative = inset), round joins. */
export function offset(s: Shape, delta: number): Shape {
  if (s.length === 0) return [];
  if (delta === 0) return normalise(s);
  return fromPaths(
    Clipper.inflatePathsD(toPaths(s), delta, JoinType.Round, EndType.Polygon, 2, PRECISION, ARC_TOL),
  );
}

/**
 * Capsule: all points within d of segment ab (round ends). This is the forbidden
 * strip of an edge at distance d (architecture §5, R3): exact at reflex corners.
 */
export function capsule(a: Pt, b: Pt, d: number): Shape {
  if (d <= 0) return [];
  return fromPaths(
    Clipper.inflatePathsD([toPath([a, b])], d, JoinType.Round, EndType.Round, 2, PRECISION, ARC_TOL),
  );
}

/** Round-ended buffer of an open polyline. */
export function bufferLine(line: Pt[], d: number): Shape {
  if (d <= 0 || line.length < 2) return [];
  return fromPaths(
    Clipper.inflatePathsD([toPath(line)], d, JoinType.Round, EndType.Round, 2, PRECISION, ARC_TOL),
  );
}

// ---------- structure ----------
export function pointInRing(p: Pt, r: Ring): boolean {
  const res = Clipper.pointInPolygonD({ x: p[0], y: p[1] }, toPath(r));
  return res !== PointInPolygonResult.IsOutside;
}

/** Point inside a normalised shape (inside an outer ring and not inside a hole). */
export function pointInShape(p: Pt, s: Shape): boolean {
  let w = 0;
  for (const r of s) {
    const res = Clipper.pointInPolygonD({ x: p[0], y: p[1] }, toPath(r));
    if (res === PointInPolygonResult.IsOn) return true;
    if (res === PointInPolygonResult.IsInside) w += ringArea(r) > 0 ? 1 : -1;
  }
  return w > 0;
}

/**
 * Group a normalised shape into polygons: [outer, ...holes][] (outer CCW, holes CW).
 * Use this for GeoJSON output and for connected-component logic.
 */
export function polygons(s: Shape): Ring[][] {
  const outers = s.filter((r) => ringArea(r) > 0).sort((a, b) => ringArea(a) - ringArea(b));
  const holes = s.filter((r) => ringArea(r) < 0);
  const groups: Ring[][] = outers.map((o) => [o]);
  for (const h of holes) {
    // smallest outer that contains a vertex of the hole
    const probe = interiorProbe(h);
    const idx = outers.findIndex((o) => pointInRing(probe, o));
    if (idx >= 0) groups[idx].push(h);
  }
  return groups;
}

function interiorProbe(r: Ring): Pt {
  // midpoint of the first edge nudged slightly; good enough for nesting tests
  const a = r[0];
  const b = r[1];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/** Connected components of a shape, each as its own Shape. */
export function components(s: Shape): Shape[] {
  return polygons(s).map((g) => g);
}

/** Largest connected component by area (empty if none). */
export function largestComponent(s: Shape): Shape {
  const comps = components(s);
  if (comps.length === 0) return [];
  let best = comps[0];
  let bestA = area(best);
  for (const c of comps.slice(1)) {
    const a = area(c);
    if (a > bestA) {
      best = c;
      bestA = a;
    }
  }
  return best;
}

/** Drop components smaller than minArea. */
export function dropSmall(s: Shape, minArea: number): Shape {
  return components(s)
    .filter((c) => area(c) >= minArea)
    .flat();
}

/** Remove parts narrower than w (morphological opening: inset w/2 then outset w/2). */
export function openBy(s: Shape, w: number): Shape {
  if (w <= 0) return s;
  return intersection(offset(offset(s, -w / 2), w / 2), s);
}

/** Bounding box [minx, miny, maxx, maxy]. */
export function bbox(s: Shape): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const r of s) for (const [x, y] of r) {
    if (x < a) a = x;
    if (y < b) b = y;
    if (x > c) c = x;
    if (y > d) d = y;
  }
  return [a, b, c, d];
}

/** Every edge of a shape as [a, b] segments. */
export function edgesOf(s: Shape): [Pt, Pt][] {
  const out: [Pt, Pt][] = [];
  for (const r of s) for (let i = 0; i < r.length; i++) out.push([r[i], r[(i + 1) % r.length]]);
  return out;
}

/** Minimum distance from any vertex/edge of shape s to segment ab. */
export function minDistShapeToSegment(s: Shape, a: Pt, b: Pt): number {
  let m = Infinity;
  for (const [p, q] of edgesOf(s)) m = Math.min(m, distSegmentSegment(p, q, a, b));
  return m;
}

/** Axis-aligned rectangle helper (CCW). */
export function rect(x0: number, y0: number, x1: number, y1: number): Shape {
  return [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]];
}

/** Half-plane clip: keep the part of shape s on the left of the directed line a→b, within `extent` m. */
export function halfPlaneLeft(a: Pt, b: Pt, extent = 2000): Shape {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L;
  const nx = -uy, ny = ux; // left normal
  const p0: Pt = [a[0] - ux * extent, a[1] - uy * extent];
  const p1: Pt = [a[0] + ux * extent, a[1] + uy * extent];
  const p2: Pt = [p1[0] + nx * extent, p1[1] + ny * extent];
  const p3: Pt = [p0[0] + nx * extent, p0[1] + ny * extent];
  return [[p0, p1, p2, p3]];
}
