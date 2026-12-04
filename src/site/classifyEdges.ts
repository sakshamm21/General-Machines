/**
 * Auto-classification of plot edges (architecture §4, R2). Pure TypeScript.
 *
 * An edge is a road edge for road r only if all of these hold:
 * 1. its midpoint is within (w_r / 2 + 3 m) of r's centreline,
 * 2. it is roughly parallel to r (< 30°),
 * 3. its outward normal faces the road (n · v_toRoad > 0),
 * 4. the segment from the edge midpoint to the nearest point on r doesn't cross the plot's interior.
 * The same test runs for canals. Anything else is a neighbour edge. The nearest qualifying
 * road or canal wins. The user can override every edge in the edge list.
 */
import type { EdgeTag, Pt, Ring, SiteContext } from '../types';
import * as P from '../geo/poly';

/** Slack beyond the half-width of the road (m): plot lines are drawn by hand. */
export const ROAD_SNAP = 3;
/** Max angle between an edge and the road (deg). */
export const MAX_ANGLE = 30;

interface Hit {
  d: number;
  q: Pt;
  dir: Pt; // unit direction of the road segment at q
}

/** Nearest point on a set of polylines to p. */
function nearest(p: Pt, lines: Pt[][]): Hit | null {
  let best: Hit | null = null;
  for (const line of lines) {
    for (let k = 0; k + 1 < line.length; k++) {
      const a = line[k];
      const b = line[k + 1];
      const L = P.dist(a, b);
      if (L < 1e-9) continue;
      const { pt } = P.closestOnSegment(p, a, b);
      const d = P.dist(p, pt);
      if (!best || d < best.d) best = { d, q: pt, dir: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] };
    }
  }
  return best;
}

/** Does the segment from the midpoint of edge i to q pass through the plot (crossing another edge)? */
function crossesPlot(ring: Ring, i: number, m: Pt, q: Pt, n: Pt): boolean {
  const start: Pt = [m[0] + n[0] * 1e-3, m[1] + n[1] * 1e-3];
  if (P.dist(start, q) < 1e-6) return false;
  const N = ring.length;
  for (let j = 0; j < N; j++) {
    if (j === i) continue;
    if (P.segmentsIntersect(start, q, ring[j], ring[(j + 1) % N])) return true;
  }
  return P.pointInRing(q, ring) && !P.pointInRing(start, ring);
}

interface Way {
  kind: 'road' | 'canal';
  id: string;
  name: string;
  width: number;
  widthSource?: EdgeTag['widthSource'];
  lines: Pt[][];
}

/** Test one edge against one road / canal; returns the distance if it qualifies. */
export function facesWay(ring: Ring, i: number, way: { width: number; lines: Pt[][] }): number | null {
  const N = ring.length;
  const a = ring[i];
  const b = ring[(i + 1) % N];
  const L = P.dist(a, b);
  if (L < 1e-6) return null;
  const u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const n: Pt = [u[1], -u[0]]; // outward for a CCW ring
  const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const hit = nearest(m, way.lines);
  if (!hit) return null;
  // 1. distance
  if (hit.d > way.width / 2 + ROAD_SNAP) return null;
  // 2. parallel
  const cos = Math.abs(u[0] * hit.dir[0] + u[1] * hit.dir[1]);
  if (cos < Math.cos((MAX_ANGLE * Math.PI) / 180)) return null;
  // 3. faces the road (an edge lying on the centreline counts as facing it)
  const v: Pt = [hit.q[0] - m[0], hit.q[1] - m[1]];
  if (hit.d > 1e-6 && n[0] * v[0] + n[1] * v[1] <= 0) return null;
  // 4. the link to the road stays outside the plot
  if (crossesPlot(ring, i, m, hit.q, n)) return null;
  return hit.d;
}

export function classifyEdges(ring: Ring, site: SiteContext): EdgeTag[] {
  const r = ring.length >= 3 && P.ringArea(ring) < 0 ? null : ring; // contract: CCW
  const ccwRing = r ?? ring.slice().reverse();
  const ways: Way[] = [
    ...site.roads.map((x) => ({ kind: 'road' as const, id: x.id, name: x.name, width: x.width, widthSource: x.widthSource, lines: x.lines })),
    ...site.canals.map((x) => ({ kind: 'canal' as const, id: x.id, name: x.name, width: x.width, lines: x.lines })),
  ];
  const N = ccwRing.length;
  const tags: EdgeTag[] = [];
  for (let i = 0; i < N; i++) {
    let best: { way: Way; d: number } | null = null;
    if (N >= 3)
      for (const w of ways) {
        const d = facesWay(ccwRing, i, w);
        if (d !== null && (!best || d < best.d)) best = { way: w, d };
      }
    if (!best) tags.push({ kind: 'neighbour', openings: 'auto', auto: true });
    else
      tags.push({
        kind: best.way.kind,
        roadId: best.way.id,
        name: best.way.name,
        width: best.way.width,
        widthSource: best.way.widthSource,
        openings: 'auto',
        auto: true,
      });
  }
  if (r) return tags;
  // the ring came in clockwise: map tags back to the caller's edge order (edge k ↔ reversed edge N − 2 − k)
  return ring.map((_, k) => tags[(((N - 2 - k) % N) + N) % N]);
}
