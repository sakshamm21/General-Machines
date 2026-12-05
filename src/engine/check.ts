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
import { fitFlats, parkingRequired, PARKING_FLAT_MIN } from './flats';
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
  row({
    id: 'usecap',
    label: 'Floor area ≤ use cap',
    status: uc.cap === null ? 'na' : gfa <= uc.cap + 1e-6 ? 'pass' : 'fail',
    measured: m2(gfa),
    limit: uc.cap === null ? 'no cap' : `≤ ${m2(uc.cap)}`,
    clause: uc.clause,
    explain:
      uc.cap === null
        ? 'Detached houses have no floor-area cap.'
        : type === 'shop' || type === 'office'
          ? 'Applied to total floor area (the law says operating area: conservative).'
          : 'Total floor area of all storeys.',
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
  const pieces = Math.max(...plates.map((s) => P.polygons(s).length));
  const minAll = Math.min(...E.map((_, i) => minToEdge(i)));
  row({
    id: 'freestanding',
    label: 'Free-standing building (no row units)',
    status: pieces === 1 && minAll >= 1 - TOL ? 'pass' : 'fail',
    measured: pieces === 1 ? `one block, ${m(minAll)} from the nearest boundary` : `${pieces} separate blocks`,
    limit: 'one detached block',
    clause: CLAUSE.rowhouse,
    explain: 'New rowhouses / shophouses are banned; the building must stand clear of every boundary.',
  });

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
    for (const e of es) {
      const s = roadSetback(e.width, cls);
      const d = minToEdge(e.i);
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
      explain: `Class ${cls} building on a ${(Math.round(e0.width * 10) / 10).toString()} m road${req === 0 ? ': no setback, the clearance applies' : ''}; measured from the plot's road edge.`,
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
      floors.forEach((f, fi) => {
        const z = f.z1 + (fi === floors.length - 1 ? roofAllow : 0);
        for (const e of roadEdges) {
          const d = dist[fi][e.i] + e.width;
          if (2 * d - z < worst) {
            worst = 2 * d - z;
            worstName = e.name;
          }
        }
        for (const l of lines)
          for (const [a, b] of l.segs) {
            const d = P.minDistShapeToSegment(f.shape, a, b) + l.w / 2;
            if (2 * d - z < worst) {
              worst = 2 * d - z;
              worstName = l.name;
            }
          }
      });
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

  // ---- BMA 54 openings
  {
    const neigh = E.filter((e) => e.kind === 'neighbour');
    let fails = 0;
    let offPlate = 0;
    let closest = Infinity;
    const noWindowFloors: number[] = [];
    floors.forEach((f, fi) => {
      const storey = fi + 1;
      const req = openingsDistance(storey, f.z1);
      const wins = (design.facades ?? []).filter((x) => x.floor === f.index && x.openings && P.dist(x.a, x.b) > 1e-3);
      let good = 0;
      for (const w of wins) {
        const mid: Pt = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
        if (Math.max(distToBoundary(w.a, f.shape), distToBoundary(w.b, f.shape), distToBoundary(mid, f.shape)) > 0.05) {
          offPlate++;
          continue;
        }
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
        if (bad) fails++;
        else good++;
      }
      if (good === 0) noWindowFloors.push(storey);
    });
    const ok = fails === 0 && offPlate === 0 && noWindowFloors.length === 0;
    row({
      id: 'openings',
      label: 'Windows 2 / 3 m from the boundaries they face',
      status: ok ? 'pass' : 'fail',
      measured: ok
        ? 'all window façades clear'
        : [
            fails ? `${fails} window façade${fails > 1 ? 's' : ''} ${m(closest)} from a boundary` : '',
            offPlate ? `${offPlate} façade${offPlate > 1 ? 's' : ''} not on a floor plate` : '',
            noWindowFloors.length ? `no windows on storey ${noWindowFloors.join(', ')}` : '',
          ]
            .filter(Boolean)
            .join('; '),
      limit: '2 m (storeys 1–2, ≤ 9 m) / 3 m (storey 3+ or > 9 m); ≥ 1 window façade per storey',
      clause: CLAUSE.openings,
      explain: 'Blank walls may stand at the clearance line; a façade with openings keeps the distance from the neighbour boundary it faces.',
    });
  }

  // ---- BMA 55 clearance
  {
    let worst = Infinity;
    for (const e of E) worst = Math.min(worst, minToEdge(e.i));
    row({
      id: 'clearance',
      label: `Clearance ${clr} m from every boundary`,
      status: worst >= clr - TOL ? 'pass' : 'fail',
      measured: m(worst),
      limit: `≥ ${clr} m`,
      clause: CLAUSE.clearance,
      explain: `Building ${height > 15 ? '> 15 m: 2 m' : '≤ 15 m: 1 m'} all round (kept for houses too, D29).`,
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

  // ---- BMA 53 / 52(6) frontage, on the ground floor
  {
    const ground = floors[0].shape;
    const roads = E.filter((e) => e.kind === 'road');
    let perim = 0;
    let facing = 0;
    for (const r of ground) {
      if (P.ringArea(r) <= 0) continue;
      for (let k = 0; k < r.length; k++) {
        const a = r[k];
        const b = r[(k + 1) % r.length];
        const len = P.dist(a, b);
        perim += len;
        if (!roads.length || len < 1e-6) continue;
        const n = outwardNormal(a, b, ground);
        const ps = samples(a, b);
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
    const exempt = isResidential(type) && storeys <= 3;
    const subject = !exempt && (isCommercial(type) || storeys > 2 || height > 8);
    row({
      id: 'frontage',
      label: 'Road frontage (or front open space)',
      status: front || !subject ? 'pass' : 'fail',
      measured: roads.length ? `road side ${m(facing)} of ${m(perim)} perimeter` : 'no road edge',
      limit: `road side > 1/8 of perimeter (${m(perim / 8)}), within ${FRONTAGE_REACH} m`,
      clause: CLAUSE.frontOpenSpace,
      explain: front
        ? 'The building fronts a public road (BMA 53), so the 52(6) front open space does not apply.'
        : exempt
          ? 'No qualifying road side, but BMA 52(6) exempts residential buildings ≤ 3 storeys.'
          : !subject
            ? 'No qualifying road side, but BMA 52(6) applies only to commercial buildings and buildings > 2 storeys or > 8 m.'
            : 'BMA 52(6) applies: a ≥ 6 m front open space and a ≥ 6 m internal road to a public way, which this design cannot show.',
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
  const large = isLarge(gfa, roofDeck);
  row({
    id: 'large',
    label: 'Large building',
    status: large ? 'warn' : 'pass',
    measured: `${m2(gfa)}, roof deck ${m(roofDeck)}`,
    limit: '> 2,000 m², or ≥ 15 m and > 1,000 m²',
    clause: CLAUSE.large,
    explain: large ? 'A large building: extra fire, access and structure rules apply that this tool does not model.' : 'Not a large building.',
  });

  // ---- flats and parking, re-fitted on the measured plates (v2, G3)
  const a = ctx.assumptions;
  const fit = type === 'residential' ? fitFlats(areas, a.efficiency, a.flatMix) : null;
  const usable = fit ? fit.sellable : gfa * a.efficiency;
  if (fit) {
    const overfull = fit.floors.findIndex((f) => f.sellable > f.net + 0.01);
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
          ? `Floor ${overfull + 1} holds more flat area than its net area.`
          : !same
            ? `The card says ${design.metrics.units ?? 0} flats; refitting the measured floors gives ${fit.flats}.`
            : fit.flats > 0
              ? `${fit.counts.studio} studio, ${fit.counts.one} 1-bed, ${fit.counts.two} 2-bed, fitted floor by floor into the net area; the rest of each floor is corridor, stairs, lift and lobby.`
              : 'No flat of the mix fits the net floor area.',
    });
  }
  {
    const park = parkingRequired(type, fit, usable, a.flatMix);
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
