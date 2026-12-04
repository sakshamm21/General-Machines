/**
 * TEMPORARY STUB (the engine agent replaces it): every edge is a neighbour.
 * Real version: architecture §4 (R2) — midpoint within w/2 + 3 m of the centreline, roughly parallel (< 30°),
 * outward normal faces the road, and the link to the road doesn't cross the plot interior.
 */
import type { EdgeTag, Ring, SiteContext } from '../types';

export function classifyEdges(ring: Ring, _site: SiteContext): EdgeTag[] {
  return ring.map(() => ({ kind: 'neighbour', openings: 'auto', auto: true }));
}
