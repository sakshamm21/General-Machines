/**
 * Plot analysis and validation (architecture §4, §10). Pure TypeScript.
 */
import type { EdgeTag, LonLat, PlotInfo, PlotIssue, Ring, SiteContext } from '../types';
import * as P from '../geo/poly';
import { toLocal } from '../geo/project';
import { CLAUSE, thaiUnits } from '../rules/zone';

/** Smallest plot the engine accepts (m²). An engine guard, not a legal limit. */
export const MIN_PLOT_AREA = 50;
/**
 * Largest plot the engine accepts (m²): 5 ha, about 31 rai. An engine guard, not a legal limit: a building
 * plot near Khaosan is far smaller, and an outline drawn round whole blocks takes seconds to design.
 */
export const MAX_PLOT_AREA = 50000;
/** Overlap with a road corridor or canal below this (m²) is drawing noise. */
/** Tolerance for road-corridor overlap, metres into the modelled right-of-way. */
const ROAD_SLACK = 1.5;
const OVERLAP_TOL = 1;

const m2 = (x: number) => `${(Math.round(x * 10) / 10).toLocaleString('en-US', { minimumFractionDigits: 1 })} m²`;

function dropClosing(r: LonLat[]): LonLat[] {
  const out = r.slice();
  if (out.length > 1) {
    const a = out[0];
    const b = out[out.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) out.pop();
  }
  return out;
}

/** Overlap (m²) between the plot and a corridor around polylines (centreline buffered by halfWidth). */
function corridorOverlap(plot: P.Shape, lines: P.Pt[][], halfWidth: number): number {
  if (!(halfWidth > 0)) return 0;
  const [x0, y0, x1, y1] = P.bbox(plot);
  const near: P.Pt[][] = [];
  for (const line of lines) {
    let run: P.Pt[] = [];
    for (let k = 0; k + 1 < line.length; k++) {
      const a = line[k];
      const b = line[k + 1];
      const out =
        Math.max(a[0], b[0]) < x0 - halfWidth ||
        Math.min(a[0], b[0]) > x1 + halfWidth ||
        Math.max(a[1], b[1]) < y0 - halfWidth ||
        Math.min(a[1], b[1]) > y1 + halfWidth;
      if (out) {
        if (run.length > 1) near.push(run);
        run = [];
      } else {
        if (run.length === 0) run.push(a);
        run.push(b);
      }
    }
    if (run.length > 1) near.push(run);
  }
  if (!near.length) return 0;
  const corridor: P.Shape = [];
  for (const l of near) for (const r of P.bufferLine(l, halfWidth)) corridor.push(r);
  return P.area(P.intersection(plot, corridor));
}

export function analysePlot(plotLonLat: LonLat[], site: SiteContext): PlotInfo {
  const ll = dropClosing(plotLonLat ?? []);
  const issues: PlotIssue[] = [];
  const raw = ll.map((p) => toLocal(p));
  const ring: Ring = raw.length ? P.ccw(raw) : [];
  const shape: P.Shape = ring.length >= 3 ? [ring] : [];
  const area = ring.length >= 3 ? Math.abs(P.ringArea(ring)) : 0;
  const perimeter = ring.length >= 2 ? P.ringPerimeter(ring) : 0;

  if (ring.length < 3) {
    issues.push({ level: 'error', message: 'Draw at least 3 corners to make a plot.' });
  } else if (!P.isSimpleRing(ring)) {
    issues.push({
      level: 'error',
      message: 'The plot outline crosses itself. Drag a corner so that no two sides cross.',
    });
  } else if (area < MIN_PLOT_AREA) {
    issues.push({
      level: 'error',
      message: `The plot is ${m2(area)}; the tool needs at least ${MIN_PLOT_AREA} m² to place a building.`,
    });
  } else if (area > MAX_PLOT_AREA) {
    issues.push({
      level: 'error',
      message: `The outline covers ${(area / 10000).toFixed(1)} ha. The tool is for building plots up to ${MAX_PLOT_AREA / 10000} ha (about ${Math.round(MAX_PLOT_AREA / 1600)} rai): draw one plot, not whole blocks.`,
    });
  }
  const valid = !issues.some((i) => i.level === 'error');

  if (valid) {
    // sub-area 1 ("rules valid here")
    if (site.zone && site.zone.length >= 3) {
      const outside = ring.filter((p) => !P.pointInRing(p, site.zone!)).length;
      if (outside > 0)
        issues.push({
          level: 'warn',
          message:
            outside === ring.length
              ? 'The plot is outside Outer Rattanakosin sub-area 1. The rules shown are the sub-area 1 rules and may not apply here.'
              : 'Part of the plot is outside Outer Rattanakosin sub-area 1. The rules shown are the sub-area 1 rules.',
        });
    }
    // road corridors and canals
    // Road widths are estimates (building gaps, ±1–2 m) and OSM centrelines sit ±1–2 m off, so a plot drawn
    // on real building lines routinely grazes the modelled corridor. Only flag plots that reach more than
    // ROAD_SLACK into it.
    for (const r of site.roads) {
      const half = r.width / 2 - ROAD_SLACK;
      if (half <= 0) continue;
      const ov = corridorOverlap(shape, r.lines, half);
      if (ov > OVERLAP_TOL)
        issues.push({
          level: 'warn',
          message: `The plot reaches more than ${ROAD_SLACK} m into ${r.name || 'a public road'} (modelled ${r.width} m right-of-way): about ${m2(ov)} beyond that. Public roads can't be built on; move the edge back to the road line.`,
        });
    }
    for (const c of site.canals) {
      const ov = corridorOverlap(shape, c.lines, c.width / 2);
      if (ov > OVERLAP_TOL)
        issues.push({
          level: 'warn',
          message: `The plot overlaps ${c.name || 'a canal'} by about ${m2(ov)}. Waterways can't be built on.`,
        });
    }
    // thin / sliver plots
    const inner = P.offset(shape, -1);
    const innerArea = P.area(inner);
    if (innerArea < 1e-3) {
      issues.push({
        level: 'info',
        message:
          'The plot is about 2 m wide or less: after the 1 m clear space on each side (BMA 55) there is no room for a building.',
      });
    } else {
      const compact = (4 * Math.PI * area) / (perimeter * perimeter);
      if (compact < 0.2 || innerArea < 0.25 * area)
        issues.push({
          level: 'info',
          message: `A long, thin plot: the 1 m clear space alone leaves ${m2(innerArea)} of ${m2(area)} (BMA 55).`,
        });
    }
    // very short edges are usually drawing slips
    const short = ring.filter((p, i) => P.dist(p, ring[(i + 1) % ring.length]) < 0.3).length;
    if (short)
      issues.push({
        level: 'info',
        message: `${short} side${short > 1 ? 's are' : ' is'} under 30 cm long; check for a double-clicked corner.`,
      });
  }

  return { ring, area, perimeter, thaiUnits: thaiUnits(area), valid, issues };
}

/** Frontage checks on the edge tags (BMA 52(6) / 53). */
export function frontageIssues(edges: EdgeTag[]): PlotIssue[] {
  const out: PlotIssue[] = [];
  if (!edges.length) return out;
  if (!edges.some((e) => e.kind === 'road'))
    out.push({
      level: 'warn',
      message:
        `No side is on a public road. Residential up to 3 storeys is exempt; anything else needs a 6 m front open space ` +
        `and a 6 m access road to a public road (${CLAUSE.frontOpenSpace}), which the tool can't model.`,
    });
  edges.forEach((e, i) => {
    if ((e.kind === 'road' || e.kind === 'canal') && !(e.width !== undefined && e.width > 0))
      out.push({
        level: 'warn',
        message: `Side ${i + 1} is tagged ${e.kind} but has no width; the tool assumes the strictest case. Enter the width.`,
      });
  });
  return out;
}
