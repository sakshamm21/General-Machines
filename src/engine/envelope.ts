/**
 * Allowed-space engine (architecture §5). Pure TypeScript: no DOM, no map.
 *
 * slice(z) = plot − ⋃ forbidden(z), where forbidden(z) is the union of
 * - one round-ended capsule per plot edge, at that edge's required distance at height z
 *   (max over the rules that apply to the edge: BMA 50 road setback, plan 40 canal strip,
 *   BMA 52(7) rear walkway, BMA 54 openings on 'yes' sides, BMA 55 clearance),
 * - the BMA 51 corner splay triangles,
 * - the BMA 49 2:1 plane for every public road within 60 m (D13c).
 *
 * Distances only change at a few heights (the openings break, and where a 2:1 road can bind), so
 * slices are computed at those breakpoints and identical neighbours are merged into bands (V6).
 * Inside the height range where a 2:1 road can bind, slices are 0.25 m apart.
 * Every band (z0, z1] uses the slice at its top z1: forbidden regions only grow with z, so this
 * is the conservative choice.
 */
import type {
  Assumptions,
  Band,
  BuildingType,
  EdgeTag,
  Envelope,
  Guide,
  Pt,
  RegimeId,
  Ring,
  RuleId,
  RuleRegion,
  Shape,
  SiteContext,
} from '../types';
import * as P from '../geo/poly';
import {
  CLAUSE,
  CLEARANCE_CLIFF,
  H_MAX,
  REAR_WALKWAY,
  REGIMES,
  TWO_TO_ONE_RADIUS,
  canalStrip,
  isCommercial,
  needsRearWalkway,
  openingsBreak,
  openingsDistance,
  r1Height,
  roadSetback,
  setbackClass,
  splayApplies,
  splayLeg,
  upperFloorHeight,
  type SetbackClass,
} from '../rules/zone';

export interface EnvelopeInput {
  ring: Ring;
  edges: EdgeTag[];
  type: BuildingType;
  assumptions: Assumptions;
  site: SiteContext;
}

/** Slice spacing where the 2:1 plane binds (m). */
export const SLICE_DZ = 0.25;
/** Two slices whose areas differ by less than this (m²) are the same slice (slices are nested). */
const SAME_AREA = 1e-3;

/** Openings distances (BMA 54): storeys 1–2 / ≤ 9 m, and storey 3+ / above 9 m. */
const OPEN_LO = openingsDistance(1, 0);
const OPEN_HI = openingsDistance(3, 0);

// ---------------------------------------------------------------- regimes

/** Regimes that can apply to a building type (R1 never for shop / office, none for hotel). */
export function regimesFor(type: BuildingType): RegimeId[] {
  if (type === 'hotel') return [];
  if (isCommercial(type)) return ['R2', 'R3'];
  return ['R1', 'R2', 'R3'];
}

/** Top of a regime's envelope: R1 = 10 m residential / 8 m other, R2 = 15 m, R3 = 16 m. */
export function regimeHeight(regime: RegimeId, type: BuildingType): number {
  if (regime === 'R1') return r1Height(type);
  if (regime === 'R2') return CLEARANCE_CLIFF;
  return H_MAX;
}

/**
 * Regime a whole building falls in (BMA 50 class + BMA 55 clearance cliff).
 * `height` is to the highest point (parapet / ridge), `roofDeck` to the roof deck (def. 101).
 */
export function regimeFor(
  type: BuildingType,
  storeys: number,
  height: number,
  gfa: number,
  roofDeck: number,
): RegimeId {
  const cls = setbackClass(type, storeys, height, gfa, roofDeck);
  if (cls === 1 && height <= r1Height(type)) return 'R1';
  return height > CLEARANCE_CLIFF ? 'R3' : 'R2';
}

// ---------------------------------------------------------------- edges

export interface EdgeGeom {
  i: number;
  a: Pt;
  b: Pt;
  len: number;
  u: Pt; // unit direction a → b
  n: Pt; // outward unit normal (right of a → b for a CCW ring)
  tag: EdgeTag;
  kind: EdgeTag['kind'];
  width: number;
  /** groups edges on the same road / canal */
  roadKey: string;
  name: string;
}

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];

/** Ring CCW + matching edge tags (re-indexed if the ring had to be reversed). */
export function normaliseInput(ring: Ring, edges: EdgeTag[]): { ring: Ring; edges: EdgeTag[] } {
  const n = ring.length;
  const fill = (i: number): EdgeTag => edges[i] ?? { kind: 'neighbour', openings: 'auto', auto: true };
  if (n < 3 || P.ringArea(ring) >= 0) return { ring, edges: ring.map((_, i) => fill(i)) };
  const r = ring.slice().reverse();
  // edge k of the reversed ring is edge (n − 2 − k) of the original
  return { ring: r, edges: r.map((_, k) => fill((((n - 2 - k) % n) + n) % n)) };
}

export function edgeGeoms(ring: Ring, edges: EdgeTag[], site: SiteContext): EdgeGeom[] {
  const n = ring.length;
  const out: EdgeGeom[] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const d = sub(b, a);
    const len = Math.hypot(d[0], d[1]);
    const u: Pt = len > 0 ? [d[0] / len, d[1] / len] : [1, 0];
    const tag = edges[i] ?? { kind: 'neighbour', openings: 'auto', auto: true };
    let width = tag.width ?? NaN;
    let name = tag.name ?? '';
    if (tag.kind === 'road') {
      const r = site.roads.find((x) => x.id === tag.roadId);
      if (!(width > 0) && r) width = r.width;
      if (!name && r) name = r.name;
      if (!name) name = `road edge ${i + 1}`;
    } else if (tag.kind === 'canal') {
      const c = site.canals.find((x) => x.id === tag.roadId);
      if (!(width > 0) && c) width = c.width;
      if (!name && c) name = c.name;
      if (!name) name = `canal edge ${i + 1}`;
    }
    // A road / canal edge without a width is an input error (flagged by frontageIssues); be conservative:
    // width 0 gives the largest road setback and the steepest 2:1; for a canal, the wide-canal 6 m strip.
    if (!(width >= 0)) width = tag.kind === 'canal' ? 10 : 0;
    const roadKey =
      tag.kind === 'neighbour' ? `n${i}` : tag.roadId && tag.roadId !== 'custom' ? tag.roadId : `name:${name}`;
    out.push({ i, a, b, len, u, n: [u[1], -u[0]], tag, kind: tag.kind, width, roadKey, name });
  }
  return out;
}

/** Interior angle (deg) at vertex i of a CCW ring (between edge i−1 and edge i). */
export function interiorAngle(ring: Ring, i: number): number {
  const n = ring.length;
  const p = ring[(i - 1 + n) % n];
  const v = ring[i];
  const q = ring[(i + 1) % n];
  const u1 = sub(v, p);
  const u2 = sub(q, v);
  const turn = Math.atan2(cross(u1, u2), dot(u1, u2)); // + = left turn (convex for CCW)
  return ((Math.PI - turn) * 180) / Math.PI;
}

// ---------------------------------------------------------------- per-edge rules

interface StripRule {
  ruleId: RuleId;
  d: number;
  /** groups edges into one rule instance (one RuleRegion) */
  key: string;
  label: string;
  clause: string;
}

interface RegimeCtx {
  regime: RegimeId;
  type: BuildingType;
  cls: SetbackClass;
  clear: number;
  hMax: number;
  brk: number; // openings break height
}

const f2 = (x: number) => x.toFixed(2);
const f1 = (x: number) => (Math.round(x * 10) / 10).toString();

function widthClassNote(w: number, cls: SetbackClass): string {
  if (cls === 1) return w < 6 ? 'road < 6 m: 3 m from the centreline' : 'road ≥ 6 m: no class 1 setback';
  if (w < 10) return 'road < 10 m: 6 m from the centreline';
  if (w <= 20) return 'road 10–20 m: width / 10';
  return 'road > 20 m: 2 m';
}

/** Every distance rule that applies to edge e at height z, in priority order (ties go to the first). */
function edgeRules(e: EdgeGeom, z: number, c: RegimeCtx): StripRule[] {
  const out: StripRule[] = [];
  if (e.kind === 'road') {
    const s = roadSetback(e.width, c.cls);
    if (s > 0)
      out.push({
        ruleId: 'bma50_setback',
        d: s,
        key: `setback|${e.roadKey}|${s.toFixed(4)}`,
        label: `Setback ${f2(s)} m from ${e.name} (${f1(e.width)} m road; ${widthClassNote(e.width, c.cls)})`,
        clause: CLAUSE.setback,
      });
  } else if (e.kind === 'canal') {
    const s = canalStrip(e.width);
    out.push({
      ruleId: 'plan40_canal',
      d: s,
      key: `canal|${e.roadKey}|${s}`,
      label: `Planted strip ${s} m along ${e.name}`,
      clause: CLAUSE.canal,
    });
  } else {
    if (needsRearWalkway(c.type) && !e.tag.internal)
      out.push({
        ruleId: 'bma52_7_rear',
        d: REAR_WALKWAY,
        key: 'rear',
        label: `Rear walkway ${REAR_WALKWAY} m (uncovered) along neighbour sides`,
        clause: CLAUSE.rear,
      });
    if (e.tag.openings === 'yes') {
      const hi = z > c.brk;
      const d = hi ? OPEN_HI : OPEN_LO;
      out.push({
        ruleId: 'bma54_openings',
        d,
        key: `openings|${d}`,
        label: hi
          ? `Windows ${d} m from the boundary (storey 3+ / above ${f1(c.brk)} m)`
          : `Windows ${d} m from the boundary (up to ${f1(c.brk)} m)`,
        clause: CLAUSE.openings,
      });
    }
  }
  out.push({
    ruleId: 'bma55_clearance',
    d: c.clear,
    key: `clearance|${c.clear}`,
    label: `Clearance ${c.clear} m from every boundary (building ${c.clear > 1 ? '> 15 m' : '≤ 15 m'})`,
    clause: CLAUSE.clearance,
  });
  return out;
}

function bindingRule(rules: StripRule[]): StripRule {
  let best = rules[0];
  for (const r of rules) if (r.d > best.d + 1e-9) best = r;
  return best;
}

// ---------------------------------------------------------------- splay (BMA 51)

interface Splay {
  vertex: number;
  angle: number;
  leg: number;
  tri: Ring; // CCW
  cut: [Pt, Pt];
  label: string;
}

function sameRoad(a: EdgeGeom, b: EdgeGeom): boolean {
  return a.roadKey === b.roadKey;
}

export function splays(ring: Ring, eg: EdgeGeom[]): Splay[] {
  const n = ring.length;
  const out: Splay[] = [];
  for (let i = 0; i < n; i++) {
    const prev = eg[(i - 1 + n) % n];
    const next = eg[i];
    if (prev.kind !== 'road' || next.kind !== 'road' || sameRoad(prev, next)) continue;
    const angle = interiorAngle(ring, i);
    if (!splayApplies(prev.width, next.width, angle)) continue;
    const leg = splayLeg(angle);
    const v = ring[i];
    const p1: Pt = [v[0] - prev.u[0] * leg, v[1] - prev.u[1] * leg];
    const p2: Pt = [v[0] + next.u[0] * leg, v[1] + next.u[1] * leg];
    out.push({
      vertex: i,
      angle,
      leg,
      tri: P.ccw([v, p2, p1]),
      cut: [p1, p2],
      label: `Corner splay ${prev.name} × ${next.name} (${f1(angle)}°, legs ${f2(leg)} m)`,
    });
  }
  return out;
}

// ---------------------------------------------------------------- 2:1 (BMA 49)

interface TwoToOneItem {
  key: string;
  name: string;
  w: number;
  /** road edges of this road (edge-based opposite ROW line) */
  edges: EdgeGeom[];
  /** centreline runs near the plot (other roads) */
  lines: Pt[][];
  dMin: number; // other roads: min distance from plot to centreline
  zStart: number; // lowest height where it can remove anything beyond the edge strips
}

function ringSegments(ring: Ring): [Pt, Pt][] {
  return ring.map((p, i) => [p, ring[(i + 1) % ring.length]] as [Pt, Pt]);
}

function distSegToRing(a: Pt, b: Pt, segs: [Pt, Pt][], ring: Ring): number {
  if (P.pointInRing(a, ring)) return 0;
  let m = Infinity;
  for (const [p, q] of segs) {
    const d = P.distSegmentSegment(a, b, p, q);
    if (d < m) m = d;
  }
  return m;
}

/** Roads whose 2:1 plane can bind under hMax (V6 pre-filter). */
function twoToOneItems(
  ring: Ring,
  eg: EdgeGeom[],
  site: SiteContext,
  hMax: number,
  edgeDist: (e: EdgeGeom) => number,
): TwoToOneItem[] {
  const items = new Map<string, TwoToOneItem>();
  const usedRoads = new Set<string>();
  for (const e of eg) {
    if (e.kind !== 'road') continue;
    if (e.tag.roadId) usedRoads.add(e.tag.roadId);
    const zStart = 2 * (e.width + edgeDist(e));
    if (hMax / 2 - e.width <= edgeDist(e) + 1e-9) continue;
    let it = items.get(e.roadKey);
    if (!it) {
      it = { key: e.roadKey, name: e.name, w: e.width, edges: [], lines: [], dMin: 0, zStart };
      items.set(e.roadKey, it);
    }
    it.edges.push(e);
    it.zStart = Math.min(it.zStart, zStart);
  }
  const segs = ringSegments(ring);
  const bb = P.bbox([ring]);
  for (const r of site.roads) {
    if (usedRoads.has(r.id)) continue;
    const reach = hMax / 2 - r.width / 2;
    if (reach <= 0) continue;
    const radius = Math.min(reach, TWO_TO_ONE_RADIUS);
    let dMin = Infinity;
    const runs: Pt[][] = [];
    for (const line of r.lines) {
      let run: Pt[] = [];
      for (let k = 0; k + 1 < line.length; k++) {
        const a = line[k];
        const b = line[k + 1];
        // quick bbox reject
        if (
          Math.max(a[0], b[0]) < bb[0] - radius ||
          Math.min(a[0], b[0]) > bb[2] + radius ||
          Math.max(a[1], b[1]) < bb[1] - radius ||
          Math.min(a[1], b[1]) > bb[3] + radius
        ) {
          if (run.length > 1) runs.push(run);
          run = [];
          continue;
        }
        const d = distSegToRing(a, b, segs, ring);
        if (d < dMin) dMin = d;
        if (d < radius) {
          if (run.length === 0) run.push(a);
          run.push(b);
        } else {
          if (run.length > 1) runs.push(run);
          run = [];
        }
      }
      if (run.length > 1) runs.push(run);
    }
    if (runs.length === 0 || !(dMin < radius)) continue;
    items.set(`road:${r.id}`, {
      key: `road:${r.id}`,
      name: r.name,
      w: r.width,
      edges: [],
      lines: runs,
      dMin,
      zStart: 2 * (dMin + r.width / 2),
    });
  }
  return [...items.values()];
}

// ---------------------------------------------------------------- envelope

type Cache = Map<string, Shape>;

function capsuleCached(cache: Cache, e: EdgeGeom, d: number): Shape {
  const k = `c|${e.i}|${e.a[0]},${e.a[1]}|${e.b[0]},${e.b[1]}|${d.toFixed(5)}`;
  let s = cache.get(k);
  if (!s) {
    s = P.capsule(e.a, e.b, d);
    cache.set(k, s);
  }
  return s;
}

function regimeCtx(input: EnvelopeInput, regime: RegimeId): RegimeCtx {
  const { type, assumptions: a } = input;
  const reg = REGIMES[regime];
  const storey3Start = a.groundFloor + upperFloorHeight(type, a);
  return {
    regime,
    type,
    cls: reg.cls,
    clear: reg.clearance,
    hMax: regimeHeight(regime, type),
    brk: openingsBreak(storey3Start),
  };
}

/** Everything a regime's slices need, prepared once. */
interface Prepared {
  ring: Ring;
  plot: Shape;
  eg: EdgeGeom[];
  ctx: RegimeCtx;
  sp: Splay[];
  t21: TwoToOneItem[];
  hasYes: boolean;
  cache: Cache;
}

function prepare(input: EnvelopeInput, regime: RegimeId, cache: Cache): Prepared | null {
  const { ring, edges } = normaliseInput(input.ring, input.edges);
  if (ring.length < 3 || Math.abs(P.ringArea(ring)) < 1e-6) return null;
  const ctx = regimeCtx(input, regime);
  const eg = edgeGeoms(ring, edges, input.site);
  // road edge distances don't depend on z
  const roadDist = (e: EdgeGeom) => bindingRule(edgeRules(e, 0, ctx)).d;
  return {
    ring,
    plot: [ring],
    eg,
    ctx,
    sp: splays(ring, eg),
    t21: twoToOneItems(ring, eg, input.site, ctx.hMax, roadDist),
    hasYes: eg.some((e) => e.kind === 'neighbour' && e.tag.openings === 'yes'),
    cache,
  };
}

/** Edge strips + splays at height z (no 2:1). */
function stripShapes(p: Prepared, z: number): Shape {
  const out: Shape = [];
  for (const e of p.eg) {
    const d = bindingRule(edgeRules(e, z, p.ctx)).d;
    for (const r of capsuleCached(p.cache, e, d)) out.push(r);
  }
  for (const s of p.sp) out.push(s.tri);
  return out;
}

/** 2:1 forbidden shapes of one road at height z (only the parts beyond the edge strips' radius). */
function twoToOneShape(p: Prepared, it: TwoToOneItem, z: number): Shape {
  const out: Shape = [];
  if (it.edges.length) {
    const r = z / 2 - it.w;
    for (const e of it.edges) {
      const d = bindingRule(edgeRules(e, z, p.ctx)).d;
      if (r > d + 1e-9) for (const ring of P.capsule(e.a, e.b, r)) out.push(ring);
    }
  } else {
    const r = z / 2 - it.w / 2;
    if (r > 0) for (const line of it.lines) for (const ring of P.bufferLine(line, r)) out.push(ring);
  }
  return out;
}

function sliceShape(p: Prepared, z: number): Shape {
  // identical edge distances (and 2:1 radii) give identical slices, often across regimes: cache them
  const parts = p.eg.map((e) => bindingRule(edgeRules(e, z, p.ctx)).d.toFixed(5));
  const live = p.t21.filter((it) => z > it.zStart);
  for (const it of live) parts.push(`${it.key}@${z.toFixed(4)}`);
  const key = `s|${p.sp.length}|${parts.join(',')}`;
  const hit = p.cache.get(key);
  if (hit) return hit;
  const clip = stripShapes(p, z);
  for (const it of live) for (const r of twoToOneShape(p, it, z)) clip.push(r);
  const out = P.difference(p.plot, clip);
  p.cache.set(key, out);
  return out;
}

/** Heights at which slices are computed (each is the top of a band). */
function sliceTops(p: Prepared): number[] {
  const { hMax, brk } = p.ctx;
  const tops = new Set<number>([hMax]);
  if (p.hasYes && brk > 0 && brk < hMax) tops.add(brk);
  for (const it of p.t21) {
    const k0 = Math.max(1, Math.floor(it.zStart / SLICE_DZ));
    for (let k = k0; k * SLICE_DZ < hMax - 1e-9; k++) tops.add(Math.round(k * SLICE_DZ * 1e6) / 1e6);
  }
  return [...tops].sort((a, b) => a - b);
}

function guideLines(p: Prepared): Guide[] {
  const out: Guide[] = [];
  const { ring, eg, ctx } = p;
  const inward = (e: EdgeGeom, d: number): [Pt, Pt] => [
    [e.a[0] - e.n[0] * d, e.a[1] - e.n[1] * d],
    [e.b[0] - e.n[0] * d, e.b[1] - e.n[1] * d],
  ];
  const push = (kind: Guide['kind'], seg: [Pt, Pt], label: string) => {
    for (const s of clipSegmentToRing(seg[0], seg[1], ring)) out.push({ kind, line: s, label });
  };
  for (const e of eg) {
    const rule = bindingRule(edgeRules(e, 0, ctx));
    if (e.kind === 'road') {
      const s = roadSetback(e.width, ctx.cls);
      const lbl =
        rule.ruleId === 'bma50_setback'
          ? `Setback ${f2(rule.d)} m · ${e.name}`
          : `Clearance ${rule.d} m · ${e.name} (setback ${f2(s)} m)`;
      push('setback', inward(e, rule.d), lbl);
    } else if (e.kind === 'canal') {
      push('canal', inward(e, rule.d), `Planted strip ${f2(rule.d)} m · ${e.name}`);
    } else {
      if (needsRearWalkway(ctx.type) && !e.tag.internal) push('rear', inward(e, REAR_WALKWAY), `Rear walkway ${REAR_WALKWAY} m`);
      if (e.tag.openings === 'auto') {
        const dz = bindingRule(edgeRules(e, ctx.hMax, ctx)).d;
        if (OPEN_LO > rule.d + 1e-9)
          push('window', inward(e, OPEN_LO), `Windows allowed beyond ${OPEN_LO} m (up to ${f1(ctx.brk)} m)`);
        if (OPEN_HI > dz + 1e-9 && ctx.brk < ctx.hMax)
          push('window', inward(e, OPEN_HI), `Windows allowed beyond ${OPEN_HI} m (above ${f1(ctx.brk)} m)`);
      }
    }
  }
  for (const s of p.sp) push('splay', s.cut, s.label);
  return out;
}

function ruleRegions(p: Prepared): RuleRegion[] {
  const { ctx, eg, plot } = p;
  const intervals: [number, number][] =
    p.hasYes && ctx.brk > 0 && ctx.brk < ctx.hMax
      ? [
          [0, ctx.brk],
          [ctx.brk, ctx.hMax],
        ]
      : [[0, ctx.hMax]];
  // group edges by binding rule instance, per interval
  const groups = new Map<string, { rule: StripRule; edges: Set<number>; z0: number; z1: number }>();
  for (const [z0, z1] of intervals) {
    for (const e of eg) {
      const rule = bindingRule(edgeRules(e, z1, ctx));
      let g = groups.get(rule.key);
      if (!g) {
        g = { rule, edges: new Set(), z0, z1 };
        groups.set(rule.key, g);
      }
      g.edges.add(e.i);
      g.z0 = Math.min(g.z0, z0);
      g.z1 = Math.max(g.z1, z1);
    }
  }
  const out: RuleRegion[] = [];
  for (const g of groups.values()) {
    const ck = `g|${g.rule.d.toFixed(5)}|${[...g.edges].join(',')}`;
    let shape = p.cache.get(ck);
    if (!shape) {
      const caps: Shape = [];
      for (const i of g.edges) for (const r of capsuleCached(p.cache, eg[i], g.rule.d)) caps.push(r);
      shape = P.intersection(plot, caps);
      p.cache.set(ck, shape);
    }
    const a = P.area(shape);
    if (a <= 1e-4) continue;
    out.push({ ruleId: g.rule.ruleId, label: g.rule.label, clause: g.rule.clause, shape, z0: g.z0, z1: g.z1, areaAlone: a });
  }
  for (const s of p.sp) {
    const shape = P.intersection(plot, [s.tri]);
    const a = P.area(shape);
    if (a <= 1e-4) continue;
    out.push({ ruleId: 'bma51_splay', label: s.label, clause: CLAUSE.splay, shape, z0: 0, z1: ctx.hMax, areaAlone: a });
  }
  if (p.t21.length) {
    const top = ctx.hMax;
    const strips = stripShapes(p, top);
    for (const it of p.t21) {
      const s21 = twoToOneShape(p, it, top);
      if (!s21.length) continue;
      const shape = P.difference(P.intersection(plot, s21), strips);
      const a = P.area(shape);
      if (a <= 1e-3) continue;
      out.push({
        ruleId: 'bma49_2to1',
        label: `2:1 height plane from ${it.name} (${f1(it.w)} m road): height ≤ 2 × distance to its far side`,
        clause: CLAUSE.twoToOne,
        shape,
        z0: Math.max(0, it.zStart),
        z1: top,
        areaAlone: a,
      });
    }
  }
  return out;
}

/** The allowed space for one regime. */
export function computeEnvelope(input: EnvelopeInput, regime: RegimeId, cache: Cache = new Map()): Envelope {
  const hMax = regimeHeight(regime, input.type);
  const p = prepare(input, regime, cache);
  if (!p) return { regime, hMax, bands: [], regions: [], guides: [], groundArea: 0 };
  const bands: Band[] = [];
  let z0 = 0;
  for (const top of sliceTops(p)) {
    const shape = sliceShape(p, top);
    const a = P.area(shape);
    const last = bands[bands.length - 1];
    if (last && Math.abs(last.area - a) < SAME_AREA) last.z1 = top;
    else bands.push({ z0, z1: top, shape, area: a });
    z0 = top;
  }
  return {
    regime,
    hMax,
    bands,
    regions: ruleRegions(p),
    guides: guideLines(p),
    groundArea: bands.length ? bands[0].area : 0,
  };
}

/** All regimes that can apply to the type: R1 never for shop / office; hotel → {}. */
export function computeEnvelopes(input: EnvelopeInput): Partial<Record<RegimeId, Envelope>> {
  const out: Partial<Record<RegimeId, Envelope>> = {};
  const cache: Cache = new Map();
  for (const r of regimesFor(input.type)) out[r] = computeEnvelope(input, r, cache);
  return out;
}

/** The legal slice at height z: the band with z0 < z ≤ z1; z ≤ 0 → first band; above hMax → []. */
export function sliceAt(env: Envelope, z: number): Shape {
  if (!env.bands.length) return [];
  if (z <= 0) return env.bands[0].shape;
  if (z > env.hMax + 1e-9) return [];
  for (const b of env.bands) if (z > b.z0 && z <= b.z1 + 1e-9) return b.shape;
  return [];
}

/** Area of sliceAt(env, z). */
export function sliceAreaAt(env: Envelope, z: number): number {
  if (!env.bands.length || z > env.hMax + 1e-9) return 0;
  if (z <= 0) return env.bands[0].area;
  for (const b of env.bands) if (z > b.z0 && z <= b.z1 + 1e-9) return b.area;
  return 0;
}

// ---------------------------------------------------------------- helpers

/** Parts of segment ab inside ring (CCW or CW). */
export function clipSegmentToRing(a: Pt, b: Pt, ring: Ring): [Pt, Pt][] {
  const ts = [0, 1];
  const d = sub(b, a);
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const c = ring[i];
    const e = sub(ring[(i + 1) % n], c);
    const den = cross(d, e);
    if (Math.abs(den) < 1e-12) continue;
    const ca = sub(c, a);
    const t = cross(ca, e) / den;
    const s = cross(ca, d) / den;
    if (t > 0 && t < 1 && s >= -1e-12 && s <= 1 + 1e-12) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const at = (t: number): Pt => [a[0] + d[0] * t, a[1] + d[1] * t];
  const out: [Pt, Pt][] = [];
  for (let k = 0; k + 1 < ts.length; k++) {
    const t0 = ts[k];
    const t1 = ts[k + 1];
    if (t1 - t0 < 1e-9) continue;
    if (!P.pointInRing(at((t0 + t1) / 2), ring)) continue;
    const last = out[out.length - 1];
    if (last && P.dist(last[1], at(t0)) < 1e-9) last[1] = at(t1);
    else out.push([at(t0), at(t1)]);
  }
  return out.filter(([p, q]) => P.dist(p, q) > 0.05);
}

// ---------------------------------------------------------------- explanation (rules list, UI)

export interface EdgeRuleInfo {
  edge: number;
  kind: EdgeTag['kind'];
  name: string;
  width: number;
  roadKey: string;
  len: number;
  /** BMA 50 setback for road edges in this regime (0 if none) */
  setback: number;
  /** binding rule at ground level and at the top of the regime */
  ground: { ruleId: RuleId; d: number; label: string };
  top: { ruleId: RuleId; d: number; label: string };
}

export interface EnvelopeExplain {
  regime: RegimeId;
  hMax: number;
  /** height above which windows need 3 m (BMA 54) */
  openingsBreak: number;
  edges: EdgeRuleInfo[];
  splays: { vertex: number; angle: number; leg: number; area: number; marginal: number; label: string }[];
  /** 2:1 limit at each road edge's setback line: 2 × (distance + road width) */
  twoToOneAtSetback: { edge: number; name: string; limit: number }[];
  /** roads whose 2:1 plane can bind in this regime */
  twoToOneBinding: { name: string; width: number; zStart: number }[];
}

export function explainEnvelope(input: EnvelopeInput, regime: RegimeId): EnvelopeExplain | null {
  const p = prepare(input, regime, new Map());
  if (!p) return null;
  const { ctx } = p;
  const pick = (r: StripRule) => ({ ruleId: r.ruleId, d: r.d, label: r.label });
  const edges: EdgeRuleInfo[] = p.eg.map((e) => ({
    edge: e.i,
    kind: e.kind,
    name: e.name,
    width: e.width,
    roadKey: e.roadKey,
    len: e.len,
    setback: e.kind === 'road' ? roadSetback(e.width, ctx.cls) : 0,
    ground: pick(bindingRule(edgeRules(e, 0, ctx))),
    top: pick(bindingRule(edgeRules(e, ctx.hMax, ctx))),
  }));
  const ground: Shape = [];
  for (const e of p.eg) for (const r of capsuleCached(p.cache, e, bindingRule(edgeRules(e, 0, ctx)).d)) ground.push(r);
  const splaysOut = p.sp.map((s) => {
    const inPlot = P.intersection(p.plot, [s.tri]);
    return {
      vertex: s.vertex,
      angle: s.angle,
      leg: s.leg,
      area: P.area(inPlot),
      marginal: P.area(P.difference(inPlot, ground)),
      label: s.label,
    };
  });
  return {
    regime,
    hMax: ctx.hMax,
    openingsBreak: ctx.brk,
    edges,
    splays: splaysOut,
    twoToOneAtSetback: edges
      .filter((e) => e.kind === 'road')
      .map((e) => ({ edge: e.edge, name: e.name, limit: 2 * (e.ground.d + e.width) })),
    twoToOneBinding: p.t21.map((t) => ({ name: t.name, width: t.w, zStart: t.zStart })),
  };
}
