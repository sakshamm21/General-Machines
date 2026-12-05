/**
 * The checklist (architecture §8): re-measures a design's final geometry against the rules.
 *
 * INDEPENDENT on purpose: this file imports only the shared types, the polygon toolkit, the rule table
 * (zone.ts) and the flat / parking arithmetic (flats.ts, which takes plate areas, not designs). It never imports the generators (./designs) or the envelope (./envelope), so a generator or
 * envelope bug shows up as a 'fail' row instead of being hidden. Everything it trusts from the design is
 * the floor plates (shape, z0, z1), the façades and the roof type; every metric is measured again.
 *
 * Status: pass / fail / warn / info / na. A requirement the tool does not model is 'info', never a pass.
 * Distance checks use a 2 cm tolerance.
 */
import type {
  Assumptions,
  BuildingType,
  CheckRow,
  Design,
  EdgeTag,
  Pt,
  Ring,
  Shape,
  SiteContext,
  ZoneId,
} from '../types';
import { Clipper, FillRule } from 'clipper2-ts';
import * as P from '../geo/poly';
import { fitFlats, parkingRequired, PARKING_FLAT_MIN, type FlatFit, type Parking } from './flats';
import {
  CLAUSE,
  H_MAX,
  PLANTED_SHARE,
  REAR_WALKWAY,
  ROOF_ALLOWANCE,
  TWO_TO_ONE_RADIUS,
  WIDE_FRONTAGE,
  WIDE_ROAD,
  ZONES,
  canalStrip,
  clearance,
  farApplies,
  isCommercial,
  isLarge,
  isResidential,
  needsRearWalkway,
  openSpaceRatio,
  openingsDistance,
  roadSetback,
  setbackClass,
  splayApplies,
  splayLeg,
  useCap,
} from '../rules/zone';

export interface CheckContext {
  ring: Ring; // plot, local metres
  edges: EdgeTag[];
  type: BuildingType;
  zone: ZoneId;
  assumptions: Assumptions;
  site: SiteContext;
  plotArea: number;
}

/** Distance tolerance (m). */
export const TOL = 0.02;
/** A façade "faces" a boundary when its outward normal · the direction to it exceeds this (§8). */
export const FACING = 0.2;
/** BMA 53: the road-facing side must be within this distance of the road (m). */
export const FRONTAGE_REACH = 20;

// ---------------------------------------------------------------- formatting

const m2 = (x: number) => `${Math.round(x).toLocaleString('en-US')} m²`;
const m = (x: number) => `${(Math.round(x * 100) / 100).toFixed(2)} m`;
const pct = (x: number) => `${(Math.round(x * 1000) / 10).toFixed(1)} %`;

// ---------------------------------------------------------------- plot edges (own implementation)

interface Edge {
  i: number;
  a: Pt;
  b: Pt;
  len: number;
  u: Pt;
  kind: EdgeTag['kind'];
  tag: EdgeTag;
  width: number;
  name: string;
  key: string;
}

function ccwInput(ring: Ring, edges: EdgeTag[]): { ring: Ring; edges: EdgeTag[] } {
  const n = ring.length;
  const tag = (i: number): EdgeTag => edges[i] ?? { kind: 'neighbour', openings: 'auto', auto: true };
  if (P.ringArea(ring) >= 0) return { ring, edges: ring.map((_, i) => tag(i)) };
  const r = ring.slice().reverse();
  // reversed edge k runs from old vertex n−1−k to n−2−k, i.e. old edge n−2−k backwards
  return { ring: r, edges: r.map((_, k) => tag((((n - 2 - k) % n) + n) % n)) };
}

function plotEdges(ring: Ring, edges: EdgeTag[], site: SiteContext): Edge[] {
  const n = ring.length;
  return ring.map((a, i) => {
    const b = ring[(i + 1) % n];
    const len = P.dist(a, b);
    const u: Pt = len > 0 ? [(b[0] - a[0]) / len, (b[1] - a[1]) / len] : [1, 0];
    const tag = edges[i];
    let width = tag.width ?? NaN;
    let name = tag.name ?? '';
    if (tag.kind === 'road') {
      const r = site.roads.find((x) => x.id === tag.roadId);
      if (!(width > 0) && r) width = r.width;
      if (!name) name = r?.name || `road edge ${i + 1}`;
    } else if (tag.kind === 'canal') {
      const c = site.canals.find((x) => x.id === tag.roadId);
      if (!(width > 0) && c) width = c.width;
      if (!name) name = c?.name || `canal edge ${i + 1}`;
    } else name = `neighbour edge ${i + 1}`;
    // missing width: the most conservative value (road 0 m → largest setback; canal → the 6 m strip)
    if (!(width >= 0)) width = tag.kind === 'canal' ? 10 : 0;
    const key = tag.kind === 'neighbour' ? `n${i}` : tag.roadId && tag.roadId !== 'custom' ? tag.roadId : `name:${name}`;
    return { i, a, b, len, u, kind: tag.kind, tag, width, name, key };
  });
}

/** Interior angle (deg) at vertex i of a CCW ring. */
function angleAt(ring: Ring, i: number): number {
  const n = ring.length;
  const p = ring[(i - 1 + n) % n];
  const v = ring[i];
  const q = ring[(i + 1) % n];
  const a: Pt = [v[0] - p[0], v[1] - p[1]];
  const b: Pt = [q[0] - v[0], q[1] - v[1]];
  const turn = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
  return ((Math.PI - turn) * 180) / Math.PI;
}

/** Outward normal of segment ab relative to a plate (probe both sides). */
function outwardNormal(a: Pt, b: Pt, plate: Shape): Pt {
  const L = P.dist(a, b) || 1;
  const n: Pt = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L];
  const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const probe: Pt = [mid[0] + n[0] * 0.05, mid[1] + n[1] * 0.05];
  return P.pointInShape(probe, plate) ? [-n[0], -n[1]] : n;
}

function samples(a: Pt, b: Pt, step = 0.25): Pt[] {
  const L = P.dist(a, b);
  const N = Math.max(2, Math.ceil(L / step) + 1);
  const out: Pt[] = [];
  for (let j = 0; j < N; j++) out.push([a[0] + ((b[0] - a[0]) * j) / (N - 1), a[1] + ((b[1] - a[1]) * j) / (N - 1)]);
  return out;
}

/**
 * Union at 0.1 mm precision. (poly.union() lets Clipper round to its default 2 decimals, 1 cm, which can
 * move an area by a few hundredths of a m²; the open-space rows compare areas to 0.01 m².)
 */
function unionPrecise(shapes: Shape[]): Shape {
  const all = shapes.flat();
  if (!all.length) return [];
  const res = Clipper.unionD(
    all.map((r) => r.map(([x, y]) => ({ x, y }))),
    [],
    FillRule.NonZero,
    P.PRECISION,
  );
  return res.map((p) => p.map((q) => [q.x, q.y] as Pt)).filter((r) => r.length >= 3 && Math.abs(P.ringArea(r)) > 1e-6);
}

function distToBoundary(p: Pt, s: Shape): number {
  let d = Infinity;
  for (const [a, b] of P.edgesOf(s)) d = Math.min(d, P.distPointSegment(p, a, b));
  return d;
}

// ---------------------------------------------------------------- buildings (several on one plot: design D)

interface Bldg {
  /** floor plates from the ground up (contiguous) */
  plates: Shape[];
  /** [z0, z1] of each storey */
  z: [number, number][];
  areas: number[];
  storeys: number;
  zTop: number;
  height: number;
  gfa: number;
  cls: ReturnType<typeof setbackClass>;
  clr: number;
  /** min distance to each plot edge */
  dist: number[];
}

/** Shortest distance between two shapes (0 when they touch or overlap). */
function shapeGap(s: Shape, t: Shape): number {
  if (P.area(P.intersection(s, t)) > 1e-6) return 0;
  let d = Infinity;
  for (const [a, b] of P.edgesOf(s)) d = Math.min(d, P.minDistShapeToSegment(t, a, b));
  return d;
}

/** Gap between every pair of buildings, over their storeys at overlapping heights, with the gap BMA 55 ¶3 needs. */
function pairGaps(bs: Bldg[]): { b: number; c: number; d: number; need: number }[] {
  const out: { b: number; c: number; d: number; need: number }[] = [];
  for (let b = 0; b < bs.length; b++)
    for (let c = b + 1; c < bs.length; c++) {
      let d = Infinity;
      bs[b].plates.forEach((s, i) =>
        bs[c].plates.forEach((t, j) => {
          const [z0, z1] = bs[b].z[i];
          const [w0, w1] = bs[c].z[j];
          if (z1 > w0 && w1 > z0) d = Math.min(d, shapeGap(s, t));
        }),
      );
      out.push({ b, c, d, need: bs[b].clr + bs[c].clr });
    }
  return out;
}

function sumFits(fs: FlatFit[]): FlatFit {
  const counts = { studio: 0, one: 0, two: 0 };
  for (const f of fs) for (const k of Object.keys(counts) as (keyof typeof counts)[]) counts[k] += f.counts[k];
  return {
    floors: fs.flatMap((f) => f.floors),
    counts,
    flats: fs.reduce((s, f) => s + f.flats, 0),
    net: fs.reduce((s, f) => s + f.net, 0),
    sellable: fs.reduce((s, f) => s + f.sellable, 0),
  };
}

function parkingSum(ps: Parking[]): Parking {
  const strict = ps.some((p) => p.strict !== undefined) ? ps.reduce((s, p) => s + (p.strict ?? p.spaces), 0) : undefined;
  return { ...ps[0], spaces: ps.reduce((s, p) => s + p.spaces, 0), ...(strict !== undefined ? { strict } : {}) };
}

// ---------------------------------------------------------------- the checklist

export function checkDesign(design: Design, ctx: CheckContext): CheckRow[] {
  if (design.status !== 'ok') return [];
  const rows: CheckRow[] = [];
  const row = (r: CheckRow) => rows.push(r);
  const { type, zone, site } = ctx;
  const { ring, edges } = ccwInput(ctx.ring, ctx.edges);
  const plot: Shape = [ring];
  const A = ctx.plotArea > 0 ? ctx.plotArea : Math.abs(P.ringArea(ring));
  const E = plotEdges(ring, edges, site);

  const floors = [...design.floors].sort((x, y) => x.z0 - y.z0);
  if (!floors.length) {
    row({ id: 'floors', label: 'Floor plates', status: 'fail', measured: '0 storeys', limit: '≥ 1', clause: '—', explain: 'The design has no floor plates.' });
    return rows;
  }

  // ---- re-measured building quantities
  const plates = floors.map((f) => f.shape);
  const storeys = floors.length;
  const zTop = Math.max(...floors.map((f) => f.z1));
  const roofAllow = Math.max(ROOF_ALLOWANCE[design.roof.type] ?? 0, design.roof.allowance ?? 0);
  const height = zTop + roofAllow;
  const roofDeck = zTop;
  const areas = plates.map((s) => P.area(s));
  const gfa = areas.reduce((s, a) => s + a, 0);
  const covered = unionPrecise(plates);
  const open = P.difference(plot, covered);
  const openA = P.area(open);
  const cls = setbackClass(type, storeys, height, gfa, roofDeck);
  const clr = clearance(height);

  // min distance from each floor plate to each plot edge
  const dist: number[][] = plates.map((s) => E.map((e) => P.minDistShapeToSegment(s, e.a, e.b)));
  const minToEdge = (i: number) => Math.min(...dist.map((d) => d[i]));

  // ---- buildings: the connected parts of the ground floor. Every part of an upper plate goes to the building
  // it overlaps most. Found again from the plates here; the design's own list of buildings is never read.
  const groundParts = P.components(floors[0].shape);
  const bPlates: Shape[][] = groundParts.map((g) => [g]);
  let stray = 0;
  for (let fi = 1; fi < floors.length; fi++) {
    const got: Shape[][] = groundParts.map(() => []);
    for (const c of P.components(floors[fi].shape)) {
      let best = -1;
      let bestA = 1e-6;
      groundParts.forEach((g, b) => {
        const ov = P.area(P.intersection(c, g));
        if (ov > bestA) {
          bestA = ov;
          best = b;
        }
      });
      if (best < 0) stray++;
      else got[best].push(c);
    }
    got.forEach((g, b) => bPlates[b].push(g.flat()));
  }
  const bldgs: Bldg[] = bPlates.map((ps) => {
    let n = 0;
    while (n < ps.length && ps[n].length) n++;
    for (let k = n; k < ps.length; k++) if (ps[k].length) stray++; // a plate above a missing storey
    const bp = ps.slice(0, n);
    const bAreas = bp.map((x) => P.area(x));
    const bGfa = bAreas.reduce((t, x) => t + x, 0);
    const top = floors[n - 1].z1;
    const h = top + roofAllow;
    return {
      plates: bp,
      z: floors.slice(0, n).map((f) => [f.z0, f.z1] as [number, number]),
      areas: bAreas,
      storeys: n,
      zTop: top,
      height: h,
      gfa: bGfa,
      cls: setbackClass(type, n, h, bGfa, top),
      clr: clearance(h),
      dist: E.map((e) => Math.min(...bp.map((x) => P.minDistShapeToSegment(x, e.a, e.b)))),
    };
  });
  const multi = bldgs.length > 1;
  const bName = (b: number) => `building ${b + 1}`;
  const list = (f: (b: Bldg, i: number) => string) => bldgs.map((b, i) => `B${i + 1} ${f(b, i)}`).join(', ');

  // ---- use
  const roadFront = new Map<string, number>();
  for (const e of E) if (e.kind === 'road' && e.width >= WIDE_ROAD) roadFront.set(e.key, (roadFront.get(e.key) ?? 0) + e.len);
  const wide = [...roadFront.values()].some((L) => L >= WIDE_FRONTAGE - 1e-6);
  const uc = useCap(type, zone, type === 'shop' && zone === 'S2' && wide);
  row({
    id: 'use',
    label: 'Use permitted',
    status: uc.permitted ? 'pass' : 'fail',
    measured: type,
    limit: uc.permitted ? 'permitted' : 'not permitted',
    clause: type === 'hotel' ? CLAUSE.hotel : 'Plan 2013 cl. 31; Ord. 2530 cl. 5',
    explain: uc.permitted ? 'The type is allowed in sub-area 1 (within its cap).' : uc.reason ?? 'Not permitted here.',
  });
  // the condominium cap (plan cl. 31(11)) and the office cap (ord. 5(12)) are worded per building; the shop cap
  // counts the business's operating area (plan cl. 4), so several shop buildings still share one cap
  const perBuilding = multi && (type === 'residential' || type === 'office');
  const capWorst = perBuilding ? Math.max(...bldgs.map((b) => b.gfa)) : gfa;
  row({
    id: 'usecap',
    label: perBuilding ? 'Floor area ≤ use cap, each building' : 'Floor area ≤ use cap',
    status: uc.cap === null ? 'na' : capWorst <= uc.cap + 1e-6 ? 'pass' : 'fail',
    measured: perBuilding ? list((b) => m2(b.gfa)) : m2(gfa),
    limit: uc.cap === null ? 'no cap' : `≤ ${m2(uc.cap)}${perBuilding ? ' per building' : ''}`,
    clause: uc.clause,
    explain:
      uc.cap === null
        ? 'Detached houses have no floor-area cap.'
        : perBuilding
          ? `Each building's floor area, all storeys (${bldgs.length} buildings, ${m2(gfa)} in all).`
          : type === 'shop' || type === 'office'
            ? `Applied to total floor area (the law says operating area: conservative)${multi ? ', across all the buildings' : ''}.`
            : 'Total floor area of all storeys.',
  });
  if (perBuilding && uc.cap !== null)
    row({
      id: 'capreading',
      label: 'Cap read per building',
      status: 'warn',
      measured: `${bldgs.length} buildings, ${m2(gfa)} in all`,
      limit: `≤ ${m2(uc.cap)} per building`,
      clause: `${uc.clause}; Plan 2013 cl. 4`,
      explain:
        type === 'residential'
          ? `The plan caps a condominium building (อาคารอยู่อาศัยรวม) at ${m2(uc.cap)}, while FAR and OSR count every building on the plot (cl. 4). Read per building here; if the authority reads the cap per plot, this design fails and the one-building designs apply.`
          : `The ordinance caps a private office building at ${m2(uc.cap)}, while FAR and OSR count every building on the plot (plan cl. 4). Read per building here; if the authority reads the cap per plot, this design fails and the one-building designs apply.`,
    });

  // ---- FAR, OSR, planted
  const far = ZONES[zone].far;
  const osr = ZONES[zone].osr;
  const farOk = farApplies(type);
  row({
    id: 'far',
    label: `Floor area ratio ≤ ${far} : 1`,
    status: !farOk ? 'na' : gfa <= far * A + 1e-6 ? 'pass' : 'fail',
    measured: `${(gfa / A).toFixed(2)} : 1`,
    limit: `≤ ${far} : 1 (${m2(far * A)})`,
    clause: CLAUSE.far[zone],
    explain: farOk ? 'All storeys ÷ plot area.' : 'Detached houses are exempt from FAR.',
  });
  const osrNeed = osr * gfa;
  row({
    id: 'osr',
    label: `Open space ≥ ${osr * 100} % of floor area`,
    status: !farOk ? 'na' : openA >= osrNeed - 0.01 ? 'pass' : 'fail',
    measured: m2(openA),
    limit: `≥ ${m2(osrNeed)}`,
    clause: CLAUSE.osr[zone],
    explain: farOk ? 'Plot area not covered by any storey, against the total floor area (OSR).' : 'Detached houses are exempt from OSR.',
  });
  const planted = P.area(P.intersection(design.plantedZone ?? [], open));
  const plantedNeed = PLANTED_SHARE * openA;
  row({
    id: 'planted',
    label: `Planted / permeable ≥ ${PLANTED_SHARE * 100} % of the open space`,
    status: !farOk ? 'na' : planted >= plantedNeed - 0.01 ? 'pass' : 'fail',
    measured: m2(planted),
    limit: `≥ ${m2(plantedNeed)}`,
    clause: CLAUSE.planted[zone],
    explain: farOk
      ? `50 % of the open space provided (${m2(openA)}), the stricter reading (D28); 50 % of the OSR-required ${m2(osrNeed)} would be ${m2(PLANTED_SHARE * osrNeed)}.`
      : 'Detached houses are exempt from the OSR clause.',
  });

  // ---- BMA 52 open space
  const r52 = openSpaceRatio(type);
  row({
    id: 'bma52',
    label: `Open space ≥ ${r52 * 100} % of the land`,
    status: openA >= r52 * A - 0.01 ? 'pass' : 'fail',
    measured: `${m2(openA)} (${pct(openA / A)})`,
    limit: `≥ ${m2(r52 * A)}`,
    clause: CLAUSE.openSpace,
    explain: isResidential(type) ? 'Residential buildings keep 30 % of the land open.' : 'Other buildings keep 10 % of the land open.',
  });

  // ---- height
  row({
    id: 'height',
    label: `Height ≤ ${H_MAX} m to the highest point`,
    status: height <= H_MAX + 1e-6 ? 'pass' : 'fail',
    measured: m(height),
    limit: `≤ ${H_MAX} m`,
    clause: CLAUSE.height,
    explain: `Top storey at ${m(zTop)} + ${design.roof.type} roof ${m(roofAllow)}, from road level (flat site).`,
  });

  // ---- inside the plot
  const outside = P.area(P.difference(covered, P.offset(plot, TOL)));
  row({
    id: 'inplot',
    label: 'Inside the plot',
    status: outside < 1e-4 ? 'pass' : 'fail',
    measured: outside < 1e-4 ? 'inside' : `${outside.toFixed(2)} m² outside`,
    limit: 'all storeys within the boundary',
    clause: '—',
    explain: 'Every floor plate lies within the drawn plot.',
  });

  // ---- free-standing (no row units)
  const pieces = Math.max(...bldgs.flatMap((b) => b.plates.map((x) => P.polygons(x).length)));
  const minAll = Math.min(...E.map((_, i) => minToEdge(i)));
  const gaps = pairGaps(bldgs);
  const minGap = gaps.length ? Math.min(...gaps.map((g) => g.d)) : Infinity;
  row({
    id: 'freestanding',
    label: multi ? 'Free-standing buildings (no row units)' : 'Free-standing building (no row units)',
    status: pieces === 1 && stray === 0 && minAll >= 1 - TOL && minGap >= 2 - TOL ? 'pass' : 'fail',
    measured:
      stray > 0
        ? `${stray} floor plate part${stray > 1 ? 's' : ''} not above a ground floor`
        : pieces !== 1
          ? `a storey in ${pieces} separate blocks`
          : multi
            ? `${bldgs.length} detached blocks, ${m(minGap)} apart, ${m(minAll)} from the nearest boundary`
            : `one block, ${m(minAll)} from the nearest boundary`,
    limit: multi ? 'detached blocks, each one piece' : 'one detached block',
    clause: CLAUSE.rowhouse,
    explain: multi
      ? 'New rowhouses / shophouses are banned; each building is one block standing clear of every boundary and of the others.'
      : 'New rowhouses / shophouses are banned; the building must stand clear of every boundary.',
  });
  if (multi) {
    const worst = gaps.reduce((x, y) => (y.d - y.need < x.d - x.need ? y : x), gaps[0]);
    row({
      id: 'separation',
      label: 'Buildings apart by their own clearances',
      status: worst.d >= worst.need - TOL ? 'pass' : 'fail',
      measured: `${m(worst.d)} between ${bName(worst.b)} and ${bName(worst.c)}`,
      limit: `≥ ${m(worst.need)} (${bldgs[worst.b].clr} m + ${bldgs[worst.c].clr} m)`,
      clause: CLAUSE.separation,
      explain:
        "Each building keeps its own BMA 55 clearance (1 m, 2 m above 15 m), which can't be shared with another building's, so the gap is the sum. Measured between every pair of storeys at the same height.",
    });
  }

  // ---- BMA 50 road setbacks, per road
  const roadGroups = new Map<string, Edge[]>();
  for (const e of E) if (e.kind === 'road') roadGroups.set(e.key, [...(roadGroups.get(e.key) ?? []), e]);
  if (!roadGroups.size)
    row({
      id: 'setback',
      label: 'Road setback',
      status: 'na',
      measured: '—',
      limit: '—',
      clause: CLAUSE.setback,
      explain: 'No edge of the plot is on a public road.',
    });
  for (const [key, es] of roadGroups) {
    let worst = Infinity;
    let req = 0;
    let measured = Infinity;
    for (const e of es)
      for (const b of bldgs) {
        const s = roadSetback(e.width, b.cls);
        const d = b.dist[e.i];
        if (d - s < worst) {
          worst = d - s;
          req = s;
          measured = d;
        }
      }
    const e0 = es[0];
    row({
      id: `setback:${key}`,
      label: `Setback from ${e0.name}`,
      status: worst >= -TOL ? 'pass' : 'fail',
      measured: m(measured),
      limit: `≥ ${m(req)}`,
      clause: CLAUSE.setback,
      explain: `${multi ? `Class ${[...new Set(bldgs.map((b) => b.cls))].join(' / ')} buildings` : `Class ${cls} building`} on a ${(Math.round(e0.width * 10) / 10).toString()} m road${req === 0 ? ': no setback, the clearance applies' : ''}; measured from the plot's road edge.`,
    });
  }

  // ---- BMA 51 corner splay
  const tris: { tri: Ring; label: string }[] = [];
  for (let i = 0; i < ring.length; i++) {
    const prev = E[(i - 1 + ring.length) % ring.length];
    const next = E[i];
    if (prev.kind !== 'road' || next.kind !== 'road' || prev.key === next.key) continue;
    const ang = angleAt(ring, i);
    if (!splayApplies(prev.width, next.width, ang)) continue;
    const leg = splayLeg(ang);
    const v = ring[i];
    tris.push({
      tri: P.ccw([v, [v[0] + next.u[0] * leg, v[1] + next.u[1] * leg], [v[0] - prev.u[0] * leg, v[1] - prev.u[1] * leg]]),
      label: `${prev.name} × ${next.name}`,
    });
  }
  if (!tris.length)
    row({ id: 'splay', label: 'Corner splay', status: 'na', measured: '—', limit: '—', clause: CLAUSE.splay, explain: 'No corner between two roads with one 3–8 m wide and an angle < 135°.' });
  else {
    let intr = 0;
    for (const t of tris) intr += P.area(P.intersection(covered, P.offset([t.tri], -TOL)));
    row({
      id: 'splay',
      label: 'Corner splay kept free',
      status: intr < 1e-4 ? 'pass' : 'fail',
      measured: intr < 1e-4 ? 'free' : `${intr.toFixed(2)} m² built in it`,
      limit: '4 m splay free at all heights',
      clause: CLAUSE.splay,
      explain: `Corner${tris.length > 1 ? 's' : ''} ${tris.map((t) => t.label).join(', ')}: no part of the building in the splayed triangle.`,
    });
  }

  // ---- BMA 49 2:1 plane, every public road within 60 m (D13c)
  {
    const usedRoads = new Set(E.filter((e) => e.kind === 'road' && e.tag.roadId).map((e) => e.tag.roadId!));
    const plotSegs = E.map((e) => [e.a, e.b] as [Pt, Pt]);
    const lines: { name: string; w: number; segs: [Pt, Pt][] }[] = [];
    for (const r of site.roads) {
      if (usedRoads.has(r.id)) continue;
      const segs: [Pt, Pt][] = [];
      for (const line of r.lines)
        for (let k = 0; k + 1 < line.length; k++) {
          const a = line[k];
          const b = line[k + 1];
          let d = P.pointInRing(a, ring) ? 0 : Infinity;
          for (const [p, q] of plotSegs) d = Math.min(d, P.distSegmentSegment(a, b, p, q));
          if (d - r.width / 2 <= TWO_TO_ONE_RADIUS) segs.push([a, b]);
        }
      if (segs.length) lines.push({ name: r.name, w: r.width, segs });
    }
    const roadEdges = E.filter((e) => e.kind === 'road');
    if (!roadEdges.length && !lines.length)
      row({ id: 'twoToOne', label: '2:1 height plane', status: 'na', measured: '—', limit: '—', clause: CLAUSE.twoToOne, explain: 'No public road within 60 m.' });
    else {
      let worst = Infinity; // min over checks of 2 × distance to the far side − z
      let worstName = '';
      bldgs.forEach((b) => b.plates.forEach((shape: Shape, fi: number) => {
        const z = b.z[fi][1] + (fi === b.storeys - 1 ? roofAllow : 0);
        for (const e of roadEdges) {
          const d = P.minDistShapeToSegment(shape, e.a, e.b) + e.width;
          if (2 * d - z < worst) {
            worst = 2 * d - z;
            worstName = e.name;
          }
        }
        for (const l of lines)
          for (const [a, q] of l.segs) {
            const d = P.minDistShapeToSegment(shape, a, q) + l.w / 2;
            if (2 * d - z < worst) {
              worst = 2 * d - z;
              worstName = l.name;
            }
          }
      }));
      row({
        id: 'twoToOne',
        label: '2:1 height plane',
        status: worst >= -2 * TOL ? 'pass' : 'fail',
        measured: worst >= 0 ? `${m(worst)} under the plane` : `${m(-worst)} above the plane`,
        limit: 'height ≤ 2 × distance to the far side of the road',
        clause: CLAUSE.twoToOne,
        explain: `Every storey's plate at its top (the top storey at its ${design.roof.type === 'flat' ? 'parapet' : 'ridge'}); tightest: ${worstName}.`,
      });
    }
  }

  // ---- BMA 54 openings (and, between buildings on one plot, the tool's reading: 2 × the distance)
  {
    const neigh = E.filter((e) => e.kind === 'neighbour');
    let fails = 0;
    let facingOther = 0;
    let offPlate = 0;
    let closest = Infinity;
    let closestOther = Infinity;
    const noWindow: string[] = [];
    // window façades by building and storey (for the facing test between buildings)
    const byOwner = new Map<string, { a: Pt; b: Pt }[]>();
    if (multi)
      floors.forEach((f, fi) => {
        for (const x of design.facades ?? []) {
          if (x.floor !== f.index || !x.openings) continue;
          const mid: Pt = [(x.a[0] + x.b[0]) / 2, (x.a[1] + x.b[1]) / 2];
          const c = bldgs.findIndex((b) => fi < b.storeys && distToBoundary(mid, b.plates[fi]) <= 0.05);
          if (c >= 0) byOwner.set(`${fi}|${c}`, [...(byOwner.get(`${fi}|${c}`) ?? []), x]);
        }
      });
    floors.forEach((f, fi) => {
      const storey = fi + 1;
      const req = openingsDistance(storey, f.z1);
      const wins = (design.facades ?? []).filter((x) => x.floor === f.index && x.openings && P.dist(x.a, x.b) > 1e-3);
      const good = bldgs.map(() => 0);
      for (const w of wins) {
        const mid: Pt = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
        if (Math.max(distToBoundary(w.a, f.shape), distToBoundary(w.b, f.shape), distToBoundary(mid, f.shape)) > 0.05) {
          offPlate++;
          continue;
        }
        const owner = bldgs.findIndex((b) => fi < b.storeys && distToBoundary(mid, b.plates[fi]) <= 0.05);
        const n = outwardNormal(w.a, w.b, f.shape);
        const near = neigh.filter((e) => P.distSegmentSegment(w.a, w.b, e.a, e.b) < req);
        let bad = false;
        for (const p of near.length ? samples(w.a, w.b) : []) {
          for (const e of near) {
            const { pt } = P.closestOnSegment(p, e.a, e.b);
            const dx = pt[0] - p[0];
            const dy = pt[1] - p[1];
            const d = Math.hypot(dx, dy);
            if (d >= req - TOL) continue;
            if (d < 1e-6 || (n[0] * dx + n[1] * dy) / d > FACING) {
              bad = true;
              closest = Math.min(closest, d);
            }
          }
        }
        // another building on the plot (the tool's reading): as if a boundary ran between them, the window keeps
        // req from it and the other building its own clearance (a blank wall) or req (a window): so ≥ req + clr
        // from the other building's walls and ≥ 2 × req from its windows
        let badOther = false;
        if (multi)
          bldgs.forEach((b, c) => {
            if (c === owner || fi >= b.storeys || b.z[fi][1] <= f.z0 || b.z[fi][0] >= f.z1) return;
            const segs: { p0: Pt; p1: Pt; need: number }[] = [
              ...P.edgesOf(b.plates[fi]).map(([p0, p1]) => ({ p0, p1, need: req + b.clr })),
              ...(byOwner.get(`${fi}|${c}`) ?? []).map((x) => ({ p0: x.a, p1: x.b, need: 2 * req })),
            ].filter((g) => P.distSegmentSegment(w.a, w.b, g.p0, g.p1) < g.need);
            for (const p of segs.length ? samples(w.a, w.b) : [])
              for (const g of segs) {
                const { pt } = P.closestOnSegment(p, g.p0, g.p1);
                const dx = pt[0] - p[0];
                const dy = pt[1] - p[1];
                const d = Math.hypot(dx, dy);
                if (d >= g.need - TOL) continue;
                if (d < 1e-6 || (n[0] * dx + n[1] * dy) / d > FACING) {
                  badOther = true;
                  closestOther = Math.min(closestOther, d);
                }
              }
          });
        if (bad) fails++;
        else if (badOther) facingOther++;
        else if (owner >= 0) good[owner]++;
      }
      bldgs.forEach((b, i) => {
        if (fi < b.storeys && good[i] === 0) noWindow.push(multi ? `B${i + 1} storey ${storey}` : `storey ${storey}`);
      });
    });
    const ok = fails === 0 && facingOther === 0 && offPlate === 0 && noWindow.length === 0;
    row({
      id: 'openings',
      label: 'Windows 2 / 3 m from the boundaries they face',
      status: ok ? 'pass' : 'fail',
      measured: ok
        ? 'all window façades clear'
        : [
            fails ? `${fails} window façade${fails > 1 ? 's' : ''} ${m(closest)} from a boundary` : '',
            facingOther ? `${facingOther} window façade${facingOther > 1 ? 's' : ''} ${m(closestOther)} from another building` : '',
            offPlate ? `${offPlate} façade${offPlate > 1 ? 's' : ''} not on a floor plate` : '',
            noWindow.length ? `no windows on ${noWindow.join(', ')}` : '',
          ]
            .filter(Boolean)
            .join('; '),
      limit: `2 m (storeys 1–2, ≤ 9 m) / 3 m (storey 3+ or > 9 m)${multi ? "; from another building's wall that + its clearance, from its windows twice that" : ''}; ≥ 1 window façade per storey`,
      clause: CLAUSE.openings,
      explain: multi
        ? "Blank walls may stand at the clearance line; a façade with openings keeps the distance from the neighbour boundary it faces. Between buildings on the plot, the tool's reading: as if a boundary ran between them, a window keeps the distance plus the other building's clearance from its walls, and twice the distance from its windows."
        : 'Blank walls may stand at the clearance line; a façade with openings keeps the distance from the neighbour boundary it faces.',
    });
  }

  // ---- BMA 55 clearance, each building by its own height
  {
    let worst = Infinity;
    let wb = bldgs[0];
    for (const b of bldgs)
      for (const d of b.dist)
        if (d - b.clr < worst) {
          worst = d - b.clr;
          wb = b;
        }
    const clrs = [...new Set(bldgs.map((b) => b.clr))];
    row({
      id: 'clearance',
      label: `Clearance ${clrs.length === 1 ? clrs[0] : clrs.join(' / ')} m from every boundary`,
      status: worst >= -TOL ? 'pass' : 'fail',
      measured: m(Math.min(...wb.dist)),
      limit: `≥ ${wb.clr} m`,
      clause: CLAUSE.clearance,
      explain: multi
        ? `Each building by its own height: ≤ 15 m: 1 m, > 15 m: 2 m (${list((b) => `${m(b.height)}`)}).`
        : `Building ${height > 15 ? '> 15 m: 2 m' : '≤ 15 m: 1 m'} all round (kept for houses too, D29).`,
    });
  }

  // ---- plan 40 canal strip
  {
    const canals = E.filter((e) => e.kind === 'canal');
    if (!canals.length)
      row({ id: 'canal', label: 'Canal planted strip', status: 'na', measured: '—', limit: '—', clause: CLAUSE.canal, explain: 'The plot has no canal edge.' });
    else {
      let worst = Infinity;
      let req = 0;
      let meas = 0;
      for (const e of canals) {
        const s = canalStrip(e.width);
        const d = minToEdge(e.i);
        if (d - s < worst) {
          worst = d - s;
          req = s;
          meas = d;
        }
      }
      row({
        id: 'canal',
        label: 'Canal planted strip',
        status: worst >= -TOL ? 'pass' : 'fail',
        measured: m(meas),
        limit: `≥ ${m(req)}`,
        clause: CLAUSE.canal,
        explain: '3 m along a canal < 10 m wide, 6 m along a wider one; kept free of building.',
      });
    }
  }

  // ---- BMA 53 / 52(6) frontage, on each building's ground floor
  {
    const roads = E.filter((e) => e.kind === 'road');
    const res = bldgs.map((b) => {
      const ground = b.plates[0];
      let perim = 0;
      let facing = 0;
      for (const r of ground) {
        if (P.ringArea(r) <= 0) continue;
        for (let k = 0; k < r.length; k++) {
          const a = r[k];
          const q = r[(k + 1) % r.length];
          const len = P.dist(a, q);
          perim += len;
          if (!roads.length || len < 1e-6) continue;
          const n = outwardNormal(a, q, ground);
          const ps = samples(a, q);
          let hit = 0;
          for (const p of ps) {
            for (const e of roads) {
              const { pt } = P.closestOnSegment(p, e.a, e.b);
              const dx = pt[0] - p[0];
              const dy = pt[1] - p[1];
              const d = Math.hypot(dx, dy);
              if (d > FRONTAGE_REACH || d < 1e-6) continue;
              if ((n[0] * dx + n[1] * dy) / d > FACING) {
                hit++;
                break;
              }
            }
          }
          facing += (len * hit) / ps.length;
        }
      }
      const front = roads.length > 0 && facing > perim / 8;
      const exempt = isResidential(type) && b.storeys <= 3;
      const subject = !exempt && (isCommercial(type) || b.storeys > 2 || b.height > 8);
      return { perim, facing, front, exempt, subject, ok: front || !subject };
    });
    const bad = res.findIndex((r) => !r.ok);
    const r0 = bad >= 0 ? res[bad] : res[0];
    row({
      id: 'frontage',
      label: 'Road frontage (or front open space)',
      status: bad < 0 ? 'pass' : 'fail',
      measured: !roads.length
        ? 'no road edge'
        : multi
          ? list((_, i) => `${m(res[i].facing)} of ${m(res[i].perim)}`)
          : `road side ${m(r0.facing)} of ${m(r0.perim)} perimeter`,
      limit: multi ? `each: road side > 1/8 of its perimeter, within ${FRONTAGE_REACH} m` : `road side > 1/8 of perimeter (${m(r0.perim / 8)}), within ${FRONTAGE_REACH} m`,
      clause: CLAUSE.frontOpenSpace,
      explain:
        (multi ? (bad >= 0 ? `${bName(bad)[0].toUpperCase()}${bName(bad).slice(1)}: ` : 'Every building: ') : '') +
        (r0.front
          ? 'The building fronts a public road (BMA 53), so the 52(6) front open space does not apply.'
          : r0.exempt
            ? 'No qualifying road side, but BMA 52(6) exempts residential buildings ≤ 3 storeys.'
            : !r0.subject
              ? 'No qualifying road side, but BMA 52(6) applies only to commercial buildings and buildings > 2 storeys or > 8 m.'
              : 'BMA 52(6) applies: a ≥ 6 m front open space and a ≥ 6 m internal road to a public way, which this design cannot show.'),
    });
  }

  // ---- BMA 52(7) rear walkway
  if (needsRearWalkway(type)) {
    const neigh = E.filter((e) => e.kind === 'neighbour');
    const worst = neigh.length ? Math.min(...neigh.map((e) => minToEdge(e.i))) : Infinity;
    row({
      id: 'rear',
      label: `Rear walkway ${REAR_WALKWAY} m`,
      status: worst >= REAR_WALKWAY - TOL ? 'pass' : 'fail',
      measured: neigh.length ? m(worst) : 'no neighbour side',
      limit: `≥ ${REAR_WALKWAY} m from every neighbour side`,
      clause: CLAUSE.rear,
      explain: 'Commercial buildings keep an uncovered walkway behind; applied on every neighbour side (D26).',
    });
  } else
    row({ id: 'rear', label: 'Rear walkway', status: 'na', measured: '—', limit: '—', clause: CLAUSE.rear, explain: 'Only for commercial buildings (shop, office).' });

  // ---- large building (def. 101)
  const large = bldgs.some((b) => isLarge(b.gfa, b.zTop));
  row({
    id: 'large',
    label: multi ? 'Large buildings' : 'Large building',
    status: large ? 'warn' : 'pass',
    measured: multi ? list((b) => `${m2(b.gfa)}, ${m(b.zTop)}`) : `${m2(gfa)}, roof deck ${m(roofDeck)}`,
    limit: '> 2,000 m², or ≥ 15 m and > 1,000 m²',
    clause: CLAUSE.large,
    explain: large
      ? 'A large building: extra fire, access and structure rules apply that this tool does not model.'
      : multi
        ? 'No building is a large building (each counted on its own).'
        : 'Not a large building.',
  });

  // ---- flats and parking, re-fitted on the measured plates (v2, G3)
  const a = ctx.assumptions;
  // flats are fitted building by building (a flat can't span two buildings)
  const fits = type === 'residential' ? bldgs.map((b) => fitFlats(b.areas, a.efficiency, a.flatMix)) : null;
  const fit = fits ? sumFits(fits) : null;
  const usable = fit ? fit.sellable : gfa * a.efficiency;
  if (fit && fits) {
    const overfull = fits.flatMap((x) => x.floors).findIndex((f) => f.sellable > f.net + 0.01);
    const same = design.metrics.units == null || design.metrics.units === fit.flats;
    row({
      id: 'flats',
      label: 'Flats fit the floors',
      status: overfull >= 0 || !same ? 'fail' : fit.flats > 0 ? 'pass' : 'warn',
      measured: `${fit.flats} flats, ${m2(fit.sellable)} sellable`,
      limit: `≤ ${m2(fit.net)} net (${Math.round(a.efficiency * 100)} % of ${m2(gfa)})`,
      clause: '—',
      explain:
        overfull >= 0
          ? `A floor holds more flat area than its net area.`
          : !same
            ? `The card says ${design.metrics.units ?? 0} flats; refitting the measured floors gives ${fit.flats}.`
            : fit.flats > 0
              ? `${fit.counts.studio} studio, ${fit.counts.one} 1-bed, ${fit.counts.two} 2-bed, fitted floor by floor${multi ? ', building by building,' : ''} into the net area; the rest of each floor is corridor, stairs, lift and lobby.`
              : 'No flat of the mix fits the net floor area.',
    });
  }
  {
    const park = parkingSum(
      fits
        ? fits.map((x) => parkingRequired(type, x, x.sellable, a.flatMix))
        : multi
          ? bldgs.map((b) => parkingRequired(type, null, b.gfa * a.efficiency, a.flatMix))
          : [parkingRequired(type, null, usable, a.flatMix)],
    );
    const strictNote = park.strict !== undefined ? ` On the stricter reading, where any flat of ${PARKING_FLAT_MIN} m² or more brings every flat under cl. 84(3), it would be ${park.strict}.` : '';
    row({
      id: 'parking',
      label: 'Parking',
      status: park.spaces > 0 ? 'warn' : type === 'house' || type === 'hotel' ? 'na' : 'pass',
      measured: park.spaces > 0 ? `${park.spaces} spaces needed` : 'none needed',
      limit: park.basis,
      clause: CLAUSE.parking,
      explain:
        park.spaces > 0
          ? `${park.spaces} spaces of 2.4 × 5 m (cl. 86) plus aisles must fit on the plot or in the building; the layout is not modelled.${strictNote}`
          : type === 'residential'
            ? `Every flat is under ${PARKING_FLAT_MIN} m², so cl. 83(3) asks for no parking.`
            : type === 'shop' || type === 'office'
              ? `Usable area ${m2(usable)} is under the 300 m² that triggers cl. 83(6) / 83(18).`
              : 'No parking rule for this type.',
    });
  }

  // ---- not modelled (info)
  row({
    id: 'notmodelled',
    label: 'Not checked',
    status: 'info',
    measured: '—',
    limit: '—',
    clause: '—',
    explain: 'Fire code, EIA, structure, the plan’s FAR bonuses and the plan 40 roadside planted strip are outside this tool.',
  });

  // ---- arithmetic
  const declared = design.metrics.gfa;
  const floorSum = floors.reduce((s, f) => s + f.area, 0);
  const diff = Math.max(Math.abs(declared - gfa), Math.abs(floorSum - gfa));
  row({
    id: 'gfa',
    label: 'Floor area adds up',
    status: diff < 0.01 ? 'pass' : 'fail',
    measured: `${gfa.toFixed(2)} m² measured`,
    limit: `= ${declared.toFixed(2)} m² declared`,
    clause: '—',
    explain: 'The GFA on the card equals the sum of the measured floor plates.',
  });

  return rows;
}

/** True when no row fails. */
export function passes(rows: CheckRow[]): boolean {
  return rows.length > 0 && rows.every((r) => r.status !== 'fail');
}
