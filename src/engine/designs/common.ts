/**
 * Shared machinery for the design generators (architecture §7, R7, R9). Pure TypeScript.
 *
 * A generator describes a one-parameter family of ground footprints F(t) (growing with t) inside the
 * regime's ground slab, plus a storey count. This module:
 * - picks the regime a storey stack implies (BMA 50 class + the 15 m clearance cliff) and clips every
 *   floor plate to the envelope band at that floor's top (the top floor at its parapet / ridge);
 * - binary-searches t so the design meets the GFA target, the use cap, BMA 52 open space and the plan OSR;
 * - applies the guards (largest component, no part narrower than 3.5 m, plates ≥ 25 m²);
 * - decides openings per façade (BMA 54: 2 / 3 m from the neighbour boundary a façade faces; never
 *   towards a side set to "no") and pulls a floor back from one boundary when no façade could have windows;
 * - builds the open space, the planted zone (open space − 3 m access path) and the metrics.
 *
 * The checker (../check.ts) never imports this file: it re-measures the final geometry on its own.
 */
import { Clipper, EndType, JoinType, type PathsD } from 'clipper2-ts';
import type {
  Assumptions,
  BuildingType,
  Design,
  DesignId,
  EdgeTag,
  Envelope,
  Facade,
  Floor,
  Pt,
  RegimeId,
  Ring,
  Shape,
  SiteContext,
  ZoneId,
} from '../../types';
import * as P from '../../geo/poly';
import {
  CLEARANCE_CLIFF,
  PLANTED_SHARE,
  ROOF_ALLOWANCE,
  ZONES,
  farApplies,
  isCommercial,
  isResidential,
  maxStoreys,
  openSpaceRatio,
  openingsDistance,
  upperFloorHeight,
} from '../../rules/zone';
import { fitFlats, parkingRequired } from '../flats';
import { edgeGeoms, normaliseInput, regimeFor, type EdgeGeom } from '../envelope';
import { class1GfaLimit } from '../capacity';

// ---------------------------------------------------------------- constants (design guards, R9.2)

/** Smallest floor plate kept (m²). */
export const MIN_PLATE = 25;
/** Narrowest part of a floor plate kept (m). */
export const MIN_WIDTH = 3.5;
/** Smallest wing depth (m). */
export const MIN_WING = 4;
/** Smallest court across (m). */
export const MIN_COURT = 3.5;
/** Access path width from the main road edge to the entrance (m). */
export const PATH_WIDTH = 3;
/** Shortest façade run that counts as a window wall (m); design choice, not a rule. */
export const MIN_WINDOW_RUN = 1;
/** Default GFA target for a detached house when the user gives none (m²); design choice. */
export const HOUSE_DEFAULT_GFA = 400;

/** Safety margins: the generator stays this far inside every limit the checker tests. */
const M_AREA = 0.05; // m²
export const M_DIST = 0.05; // m
export const FACING_DOT = 0.15; // the checker uses 0.2
/** Inset of every envelope band before use (m): covers the 0.02 m arc tolerance of the round joins. */
export const SLAB_INSET = 0.025;

// ---------------------------------------------------------------- inputs

export interface GenInput {
  ring: Ring; // local metres (any winding; normalised here)
  edges: EdgeTag[];
  type: BuildingType;
  zone: ZoneId;
  assumptions: Assumptions;
  site: SiteContext;
  envelopes: Partial<Record<RegimeId, Envelope>>;
  /** capacity.maxGfa */
  maxGfa: number;
}

export interface Frame {
  /** anchor edge index */
  edge: number;
  a: Pt;
  /** unit vector along the edge */
  t: Pt;
  /** inward unit normal */
  n: Pt;
  road: boolean;
  label: string;
}

export interface Prep {
  gin: GenInput;
  type: BuildingType;
  ring: Ring;
  edges: EdgeTag[];
  plot: Shape;
  A: number;
  eg: EdgeGeom[];
  roads: EdgeGeom[];
  neighbours: EdgeGeom[];
  noEdges: boolean;
  frame: Frame;
  landlocked: boolean;
  /** GFA target: min(capacity, user target) (houses: default 400 m²) */
  target: number;
  targetNote?: string;
  r52: number;
  osr: number | null;
  /** BMA 52: F ≤ (1 − r52) A */
  fBma: number;
  slabCache: Map<string, Shape>;
}

export function prepare(gin: GenInput): Prep {
  const { ring, edges } = normaliseInput(gin.ring, gin.edges);
  const plot: Shape = [ring];
  const A = Math.abs(P.ringArea(ring));
  const eg = edgeGeoms(ring, edges, gin.site);
  const roads = eg.filter((e) => e.kind === 'road');
  const neighbours = eg.filter((e) => e.kind === 'neighbour');
  const r52 = openSpaceRatio(gin.type);
  const osr = farApplies(gin.type) ? ZONES[gin.zone].osr : null;
  let target = Math.max(0, gin.maxGfa);
  let targetNote: string | undefined;
  const user = gin.assumptions.targetGfa;
  if (user !== null && user !== undefined && user > 0) {
    if (user < target) targetNote = `Target GFA ${fmt0(user)} m² (your setting; legal capacity ${fmt0(target)} m²).`;
    target = Math.min(target, user);
  } else if (gin.type === 'house') {
    if (target > HOUSE_DEFAULT_GFA) {
      targetNote = `Target GFA ${HOUSE_DEFAULT_GFA} m², a default for a detached house (the envelope allows ${fmt0(target)} m²; set a target GFA to change it).`;
      target = HOUSE_DEFAULT_GFA;
    }
  }
  return {
    gin,
    type: gin.type,
    ring,
    edges,
    plot,
    A,
    eg,
    roads,
    neighbours,
    noEdges: neighbours.some((e) => e.tag.openings === 'no'),
    frame: anchorFrame(eg, gin.site),
    landlocked: roads.length === 0,
    target,
    targetNote,
    r52,
    osr,
    fBma: (1 - r52) * A,
    slabCache: new Map(),
  };
}

/** Main road edge (longest × widest), else the edge nearest a road, else the longest edge (§7). */
export function anchorFrame(eg: EdgeGeom[], site: SiteContext): Frame {
  const roads = eg.filter((e) => e.kind === 'road' && e.len > 0.5);
  let best: EdgeGeom | undefined;
  if (roads.length) {
    let s = -Infinity;
    for (const e of roads) {
      const v = e.len * Math.min(Math.max(e.width, 1), 20);
      if (v > s + 1e-9) {
        s = v;
        best = e;
      }
    }
  } else {
    const maxLen = Math.max(...eg.map((e) => e.len));
    const cands = eg.filter((e) => e.len >= 0.3 * maxLen);
    if (site.roads.length) {
      let dBest = Infinity;
      for (const e of cands) {
        const m: Pt = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
        let d = Infinity;
        for (const r of site.roads)
          for (const line of r.lines)
            for (let k = 0; k + 1 < line.length; k++) d = Math.min(d, P.distPointSegment(m, line[k], line[k + 1]));
        if (d < dBest - 1e-9) {
          dBest = d;
          best = e;
        }
      }
    }
    if (!best) best = cands.reduce((x, y) => (y.len > x.len ? y : x), cands[0]);
  }
  const e = best!;
  return {
    edge: e.i,
    a: e.a,
    t: e.u,
    n: [-e.n[0], -e.n[1]],
    road: e.kind === 'road',
    label: e.kind === 'road' ? e.name : `edge ${e.i + 1}`,
  };
}

// ---------------------------------------------------------------- frame geometry

export const uOf = (f: Frame, p: Pt) => (p[0] - f.a[0]) * f.n[0] + (p[1] - f.a[1]) * f.n[1];
export const vOf = (f: Frame, p: Pt) => (p[0] - f.a[0]) * f.t[0] + (p[1] - f.a[1]) * f.t[1];

export interface UV {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}
export function uvBounds(f: Frame, s: Shape): UV {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const r of s)
    for (const p of r) {
      const u = uOf(f, p);
      const v = vOf(f, p);
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
  return { u0, u1, v0, v1 };
}

/** Rectangle {uA ≤ u ≤ uB, vA ≤ v ≤ vB} in world coordinates (CCW). */
export function uvRect(f: Frame, uA: number, uB: number, vA: number, vB: number): Shape {
  const at = (u: number, v: number): Pt => [f.a[0] + f.t[0] * v + f.n[0] * u, f.a[1] + f.t[1] * v + f.n[1] * u];
  return [P.ccw([at(uA, vA), at(uA, vB), at(uB, vB), at(uB, vA)])];
}

// ---------------------------------------------------------------- shape cleaning

function toPaths(s: Shape): PathsD {
  return s.map((r) => r.map(([x, y]) => ({ x, y })));
}
function inflateMiter(s: Shape, delta: number): Shape {
  const res = Clipper.inflatePathsD(toPaths(s), delta, JoinType.Miter, EndType.Polygon, 2, P.PRECISION);
  return res
    .map((p) => p.map((q) => [q.x, q.y] as Pt))
    .filter((r) => r.length >= 3 && Math.abs(P.ringArea(r)) > 1e-6);
}

/** Remove parts narrower than w with a mitred opening (keeps square corners square). */
export function openMitre(s: Shape, w: number): Shape {
  if (!s.length) return [];
  const a = inflateMiter(s, -w / 2);
  if (!a.length) return [];
  return P.intersection(inflateMiter(a, w / 2), s);
}

/** Guards: no part narrower than 3.5 m, largest component only, ≥ 25 m² (else empty). */
export function clean(s: Shape): Shape {
  if (!s.length) return [];
  const c = P.largestComponent(openMitre(s, MIN_WIDTH));
  return P.area(c) >= MIN_PLATE ? c : [];
}

/** Width of the widest part of a shape (2 × the largest inset that leaves something), m. */
export function maxWidth(s: Shape): number {
  if (!s.length || P.area(s) <= 0) return 0;
  let lo = 0;
  let hi = 30;
  for (let k = 0; k < 14; k++) {
    const mid = (lo + hi) / 2;
    if (P.offset(s, -mid).length) lo = mid;
    else hi = mid;
  }
  return 2 * lo;
}

// ---------------------------------------------------------------- storeys and regimes

export interface Stack {
  n: number;
  ground: number;
  upper: number;
  roof: number;
  roofType: Assumptions['roof'];
  levels: [number, number][];
  roofDeck: number;
  height: number;
}

export function makeStack(n: number, ground: number, upper: number, roofType: Assumptions['roof']): Stack {
  const roof = ROOF_ALLOWANCE[roofType];
  const levels: [number, number][] = [];
  let z = 0;
  for (let i = 0; i < n; i++) {
    const h = i === 0 ? ground : upper;
    levels.push([z, z + h]);
    z += h;
  }
  return { n, ground, upper, roof, roofType, levels, roofDeck: z, height: n > 0 ? z + roof : 0 };
}

/** Storey stack of the state's assumptions; maxN = most storeys under 16 m. */
export function defaultStacks(prep: Prep, ground?: number): { maxN: number; stack: (n: number) => Stack } {
  const a = prep.gin.assumptions;
  const g = ground ?? a.groundFloor;
  const u = upperFloorHeight(prep.type, a);
  const roof = ROOF_ALLOWANCE[a.roof];
  return { maxN: maxStoreys(g, u, roof), stack: (n) => makeStack(n, g, u, a.roof) };
}

export interface Option {
  regime: RegimeId;
  env: Envelope;
  /** GFA cap for this option: target, and for R1 the class-1 limit */
  cap: number;
  st: Stack;
}

/**
 * The regimes a stack can be built in: R1 when the building can stay class 1 (GFA capped so it does),
 * then R2 / R3 by height. A design built in a stricter regime than its final metrics imply is still legal
 * (R3 ⊆ R2 ⊆ R1 at every height), so the GFA cap is the only thing that needs care.
 */
export function regimeOptions(prep: Prep, st: Stack, only?: RegimeId): Option[] {
  const out: Option[] = [];
  const envs = prep.gin.envelopes;
  const loose = regimeFor(prep.type, st.n, st.height, 0, st.roofDeck);
  if (loose === 'R1' && envs.R1 && st.height <= envs.R1.hMax + 1e-9 && (!only || only === 'R1')) {
    const cap = Math.min(prep.target, class1GfaLimit(prep.type, st.n, st.height, st.roofDeck));
    if (cap >= MIN_PLATE) out.push({ regime: 'R1', env: envs.R1, cap, st });
    if (cap >= prep.target - 0.5 || only === 'R1') return out;
  }
  if (only === 'R1') return out;
  const r: RegimeId = st.height > CLEARANCE_CLIFF ? 'R3' : 'R2';
  const env = envs[r];
  if (env && st.height <= env.hMax + 1e-9 && (!only || only === r)) out.push({ regime: r, env, cap: prep.target, st });
  return out;
}

/** Band shape whose (z0, z1] contains z (z ≤ 0 → the first band; above the top → empty). */
export function slabAt(prep: Prep, env: Envelope, z: number): Shape {
  if (!env.bands.length || z > env.hMax + 1e-9) return [];
  let idx = 0;
  if (z > 0) {
    idx = env.bands.findIndex((b) => z > b.z0 + 1e-9 && z <= b.z1 + 1e-9);
    if (idx < 0) return [];
  }
  const key = `${env.regime}|${env.hMax}|${env.bands.length}|${idx}|${env.bands[idx].area.toFixed(4)}`;
  let s = prep.slabCache.get(key);
  if (!s) {
    // The envelope's round ends are chords up to the arc tolerance (2 cm) inside the true capsule, so a
    // plate that fills a band exactly can sit 2 cm too close to an edge. Inset the band by 2.5 cm.
    s = P.offset(env.bands[idx].shape, -SLAB_INSET);
    prep.slabCache.set(key, s);
  }
  return s;
}

/** Clipping slab per floor: band at the floor's top; the top floor at its parapet / ridge. */
export function slabsFor(prep: Prep, opt: Option): Shape[] {
  const { st, env } = opt;
  return st.levels.map(([, z1], i) => slabAt(prep, env, z1 + (i === st.n - 1 ? st.roof : 0)));
}

// ---------------------------------------------------------------- footprint families and the search

export interface Family {
  label: string;
  lo: number;
  hi: number;
  at(t: number): Shape;
}

interface Eval {
  plates: Shape[];
  F: number;
  gfa: number;
}

function evalFast(F0: Shape, slabs: Shape[]): Eval {
  const plates: Shape[] = [];
  let gfa = 0;
  let prev = F0;
  let prevSlab: Shape | null = null;
  for (let i = 0; i < slabs.length; i++) {
    const s = slabs[i];
    const p = i > 0 && s === prevSlab ? prev : P.largestComponent(P.intersection(prev, s));
    const a = P.area(p);
    if (a < MIN_PLATE) break;
    plates.push(p);
    gfa += a;
    prev = p;
    prevSlab = s;
  }
  return { plates, F: plates.length ? P.area(plates[0]) : 0, gfa };
}

/** True when the design is too big for any limit (monotone in the footprint). */
function tooBig(prep: Prep, ev: Eval, cap: number): boolean {
  if (ev.gfa > cap - M_AREA) return true;
  if (ev.F > prep.fBma - M_AREA) return true;
  if (prep.osr !== null && prep.A - ev.F < prep.osr * ev.gfa + M_AREA) return true;
  return false;
}

function overLimits(prep: Prep, opt: Option, plates: Shape[]): boolean {
  if (!plates.length) return false;
  let gfa = 0;
  for (const p of plates) gfa += P.area(p);
  return tooBig(prep, { plates, F: P.area(plates[0]), gfa }, opt.cap + M_AREA / 2);
}

/** Largest t in [lo, hi] whose footprint is not too big; null if even lo is too big. */
export function searchFamily(prep: Prep, fam: Family, slabs: Shape[], cap: number): { t: number; ev: Eval } | null {
  const evAt = (t: number) => evalFast(fam.at(t), slabs);
  const eHi = evAt(fam.hi);
  if (!tooBig(prep, eHi, cap)) return { t: fam.hi, ev: eHi };
  const eLo = evAt(fam.lo);
  if (tooBig(prep, eLo, cap)) return null;
  let lo = fam.lo;
  let hi = fam.hi;
  let best = { t: lo, ev: eLo };
  for (let k = 0; k < 22 && hi - lo > 1e-4; k++) {
    const mid = (lo + hi) / 2;
    const e = evAt(mid);
    if (tooBig(prep, e, cap)) hi = mid;
    else {
      lo = mid;
      best = { t: mid, ev: e };
    }
  }
  return best;
}

// ---------------------------------------------------------------- final plates

/** Clean plates bottom-up, nested; the top floor re-clipped at its parapet height. */
function finalPlates(prep: Prep, opt: Option, F0: Shape, slabs: Shape[]): Shape[] {
  const plates: Shape[] = [];
  let prev = F0;
  for (let i = 0; i < slabs.length; i++) {
    const p = clean(P.intersection(prev, slabs[i]));
    if (!p.length) break;
    plates.push(p);
    prev = p;
  }
  retop(prep, opt, plates);
  return plates;
}

/** If the building ends below its planned top, the new top floor carries the parapet: re-clip it. */
function retop(prep: Prep, opt: Option, plates: Shape[]): boolean {
  let changed = false;
  while (plates.length > 0 && plates.length < opt.st.n) {
    const k = plates.length - 1;
    const z = opt.st.levels[k][1] + opt.st.roof;
    const p = clean(P.intersection(plates[k], slabAt(prep, opt.env, z)));
    if (Math.abs(P.area(p) - P.area(plates[k])) < 1e-6) break;
    changed = true;
    if (p.length) {
      plates[k] = p;
      break;
    }
    plates.pop();
  }
  return changed;
}

// ---------------------------------------------------------------- openings (BMA 54)

const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];

export function rayHit(p: Pt, d: Pt, a: Pt, b: Pt): number {
  // p + s d = a + r (b − a), s > 0, r ∈ [0, 1]
  const e: Pt = [b[0] - a[0], b[1] - a[1]];
  const den = d[0] * e[1] - d[1] * e[0];
  if (Math.abs(den) < 1e-12) return Infinity;
  const w: Pt = [a[0] - p[0], a[1] - p[1]];
  const s = (w[0] * e[1] - w[1] * e[0]) / den;
  const r = (w[0] * d[1] - w[1] * d[0]) / den;
  if (s <= 1e-9 || r < -1e-9 || r > 1 + 1e-9) return Infinity;
  return s;
}

/** Can a window sit at p (outward normal n) on a floor that needs `req` m from the boundaries it faces? */
function windowOk(prep: Prep, p: Pt, n: Pt, req: number, near: EdgeGeom[]): boolean {
  for (const e of near) {
    const { pt } = P.closestOnSegment(p, e.a, e.b);
    const dx = pt[0] - p[0];
    const dy = pt[1] - p[1];
    const d = Math.hypot(dx, dy);
    if (d >= req + M_DIST) continue;
    if (d < 1e-6) return false;
    if ((n[0] * dx + n[1] * dy) / d > FACING_DOT) return false;
  }
  if (prep.noEdges) {
    // never put windows towards a side the user set to "no"
    let sBest = Infinity;
    let hit: EdgeGeom | null = null;
    for (const e of prep.eg) {
      const s = rayHit(p, n, e.a, e.b);
      if (s < sBest) {
        sBest = s;
        hit = e;
      }
    }
    if (hit && hit.kind === 'neighbour' && hit.tag.openings === 'no') return false;
  }
  return true;
}

/** Façades of one floor plate: every boundary edge, split into window and blank runs. */
export function facadesFor(prep: Prep, plate: Shape, floor: number, zTop: number): Facade[] {
  const req = openingsDistance(floor + 1, zTop);
  const out: Facade[] = [];
  for (const ring of plate) {
    const m = ring.length;
    for (let k = 0; k < m; k++) {
      const a = ring[k];
      const b = ring[(k + 1) % m];
      const L = P.dist(a, b);
      if (L < 1e-6) continue;
      // interior on the left (outer CCW, holes CW), so the outward normal is on the right
      const n: Pt = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L];
      const near = prep.neighbours.filter((e) => P.distSegmentSegment(a, b, e.a, e.b) < req + M_DIST + 0.05);
      if (!near.length && !prep.noEdges) {
        out.push({ a, b, floor, openings: L >= MIN_WINDOW_RUN });
        continue;
      }
      const N = Math.max(2, Math.ceil(L / 0.2) + 1);
      const at = (j: number): Pt => [a[0] + ((b[0] - a[0]) * j) / (N - 1), a[1] + ((b[1] - a[1]) * j) / (N - 1)];
      const ok: boolean[] = [];
      for (let j = 0; j < N; j++) ok.push(windowOk(prep, at(j), n, req, near));
      // runs of ok samples → window façades (≥ MIN_WINDOW_RUN, shrunk one sample at each end); rest blank
      const cuts: { t0: number; t1: number; open: boolean }[] = [];
      let j = 0;
      while (j < N) {
        if (!ok[j]) {
          j++;
          continue;
        }
        let k2 = j;
        while (k2 + 1 < N && ok[k2 + 1]) k2++;
        const s0 = j === 0 ? 0 : j + 1;
        const s1 = k2 === N - 1 ? N - 1 : k2 - 1;
        if (s1 > s0 && ((s1 - s0) / (N - 1)) * L >= MIN_WINDOW_RUN) cuts.push({ t0: s0, t1: s1, open: true });
        j = k2 + 1;
      }
      let cur = 0;
      for (const c of cuts) {
        if (c.t0 > cur) out.push({ a: at(cur), b: at(c.t0), floor, openings: false });
        out.push({ a: at(c.t0), b: at(c.t1), floor, openings: true });
        cur = c.t1;
      }
      if (cur < N - 1) out.push({ a: at(cur), b: at(N - 1), floor, openings: false });
    }
  }
  return out;
}

const hasWindow = (f: Facade[]) => f.some((x) => x.openings);

/** Pull a floor back from one neighbour side (or all) so at least one façade can have windows. */
function fixWindows(prep: Prep, plate: Shape, floor: number, zTop: number): Shape | null {
  const req = openingsDistance(floor + 1, zTop);
  const cands: Shape[] = [];
  const usable = prep.neighbours.filter((e) => e.tag.openings !== 'no');
  for (const e of usable) cands.push(P.capsule(e.a, e.b, req + 0.15));
  if (usable.length > 1) cands.push(usable.flatMap((e) => P.capsule(e.a, e.b, req + 0.15)));
  let best: Shape | null = null;
  let bestA = 0;
  for (const cut of cands) {
    const p = clean(P.difference(plate, cut));
    const a = P.area(p);
    if (a <= bestA) continue;
    if (!hasWindow(facadesFor(prep, p, floor, zTop))) continue;
    best = p;
    bestA = a;
  }
  return best;
}

// ---------------------------------------------------------------- BMA 53 frontage (generator's own test)

/** Ground-plate length facing a road edge within 20 m, and the outer perimeter. */
export function roadFacing(prep: Prep, plate: Shape): { L: number; perim: number } {
  let L = 0;
  let perim = 0;
  for (const ring of plate) {
    if (P.ringArea(ring) <= 0) continue;
    const m = ring.length;
    for (let k = 0; k < m; k++) {
      const a = ring[k];
      const b = ring[(k + 1) % m];
      const len = P.dist(a, b);
      perim += len;
      if (len < 1e-6 || !prep.roads.length) continue;
      const n: Pt = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
      const N = Math.max(2, Math.ceil(len / 0.2) + 1);
      let hits = 0;
      for (let j = 0; j < N; j++) {
        const p: Pt = [a[0] + ((b[0] - a[0]) * j) / (N - 1), a[1] + ((b[1] - a[1]) * j) / (N - 1)];
        for (const e of prep.roads) {
          const { pt } = P.closestOnSegment(p, e.a, e.b);
          const dx = pt[0] - p[0];
          const dy = pt[1] - p[1];
          const d = Math.hypot(dx, dy);
          if (d > 19.9 || d < 1e-6) continue;
          if ((n[0] * dx + n[1] * dy) / d > 0.25) {
            hits++;
            break;
          }
        }
      }
      // count only the interior samples' share (conservative at the ends)
      L += len * Math.max(0, hits - 1) / (N - 1);
    }
  }
  return { L, perim };
}

/** BMA 52(6) applies to this building unless it fronts a road (53); residential ≤ 3 storeys is exempt. */
export function subjectTo526(type: BuildingType, storeys: number, height: number): boolean {
  if (isResidential(type) && storeys <= 3) return false;
  return isCommercial(type) || storeys > 2 || height > 8;
}

export function frontageOk(prep: Prep, plate: Shape): boolean {
  if (!prep.roads.length) return false;
  const { L, perim } = roadFacing(prep, plate);
  return L > perim / 8 + 0.1;
}

// ---------------------------------------------------------------- assembly

export interface Built {
  opt: Option;
  plates: Shape[];
  facades: Facade[];
  gfa: number;
  F: number;
  notes: string[];
  /** label of the footprint family that produced it, and where in its range the search ended */
  family?: string;
  t?: number;
  tLo?: number;
  tHi?: number;
}

/**
 * From a footprint at the chosen parameter to final plates and façades.
 * Returns null (with a reason) when the guards remove everything or no façade can have windows.
 */
export function finish(
  prep: Prep,
  opt: Option,
  F0: Shape,
  slabs: Shape[],
): { built: Built } | { reason: string } {
  const notes: string[] = [];
  const plates = finalPlates(prep, opt, F0, slabs);
  if (!plates.length) return { reason: 'the footprint is too small or too narrow once slivers are removed (< 25 m² or < 3.5 m wide)' };
  const zTop = (i: number) => opt.st.levels[i][1];
  for (let iter = 0; iter < 4; iter++) {
    let changed = false;
    for (let i = 0; i < plates.length; i++) {
      if (hasWindow(facadesFor(prep, plates[i], i, zTop(i)))) continue;
      const fixed = fixWindows(prep, plates[i], i, zTop(i));
      changed = true;
      if (!fixed) {
        if (i === 0)
          return {
            reason:
              'no façade can have windows: every side of the floor plate is within 2 m of a neighbour boundary it faces (BMA 54)',
          };
        notes.push(`Storeys ${i + 1}+ dropped: no façade could keep ${openingsDistance(i + 1, zTop(i))} m from the boundaries it faces (BMA 54).`);
        plates.length = i;
        break;
      }
      notes.push(`Storey ${i + 1} pulled back from one side so it can have windows (BMA 54).`);
      plates[i] = fixed;
      for (let j = i + 1; j < plates.length; j++) {
        const p = clean(P.intersection(plates[j], fixed));
        if (!p.length) {
          plates.length = j;
          break;
        }
        plates[j] = p;
      }
    }
    if (retop(prep, opt, plates)) changed = true;
    // The search measures the fast (largest-component) plates; cleaning can keep a different component that
    // survives more storeys, so re-enforce the limits on the final plates by dropping top storeys.
    while (plates.length && overLimits(prep, opt, plates)) {
      plates.pop();
      retop(prep, opt, plates);
      changed = true;
      if (!notes.some((x) => x.startsWith('Top storey')))
        notes.push('Top storey dropped to stay within the floor-area and open-space limits.');
    }
    if (!plates.length) return { reason: 'the floor plates vanish once the parapet, window distances and limits are applied' };
    if (!changed) break;
  }
  if (overLimits(prep, opt, plates)) return { reason: 'the footprint is over the open-space limits' };
  const facades: Facade[] = [];
  for (let i = 0; i < plates.length; i++) facades.push(...facadesFor(prep, plates[i], i, zTop(i)));
  for (let i = 0; i < plates.length; i++)
    if (!facades.some((f) => f.floor === i && f.openings))
      return { reason: `storey ${i + 1} has no façade that can have windows (BMA 54)` };
  let gfa = 0;
  for (const p of plates) gfa += P.area(p);
  return { built: { opt, plates, facades, gfa, F: P.area(plates[0]), notes } };
}

/**
 * Access path from the anchor edge to the footprint, 3 m wide with flat ends: straight in from the middle
 * of the anchor edge when that hits the building, else between the closest points of edge and footprint.
 */
export function accessPath(prep: Prep, footprint: Shape, open: Shape): Shape {
  const e = prep.eg[prep.frame.edge];
  // closest pair between the anchor edge and the footprint boundary (attained at a segment end)
  let best = Infinity;
  let pA: Pt = e.a;
  let pB: Pt = e.a;
  for (const r of footprint)
    for (let k = 0; k < r.length; k++) {
      const a = r[k];
      const b = r[(k + 1) % r.length];
      const c1 = P.closestOnSegment(a, e.a, e.b).pt;
      const d1 = P.dist(a, c1);
      if (d1 < best) {
        best = d1;
        pA = c1;
        pB = a;
      }
      for (const q of [e.a, e.b]) {
        const c2 = P.closestOnSegment(q, a, b).pt;
        const d2 = P.dist(q, c2);
        if (d2 < best) {
          best = d2;
          pA = q;
          pB = c2;
        }
      }
    }
  // prefer a straight path from the middle of the anchor edge
  const m: Pt = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
  const nIn = prep.frame.n;
  let sHit = Infinity;
  for (const r of footprint)
    for (let k = 0; k < r.length; k++) sHit = Math.min(sHit, rayHit(m, nIn, r[k], r[(k + 1) % r.length]));
  if (sHit < best + 1.0) {
    pA = m;
    pB = [m[0] + nIn[0] * sHit, m[1] + nIn[1] * sHit];
  }
  const L = P.dist(pA, pB);
  if (L < 1e-3) return [];
  const u: Pt = [(pB[0] - pA[0]) / L, (pB[1] - pA[1]) / L];
  const w: Pt = [-u[1] * (PATH_WIDTH / 2), u[0] * (PATH_WIDTH / 2)];
  const end: Pt = [pB[0] + u[0] * 0.3, pB[1] + u[1] * 0.3];
  const start: Pt = [pA[0] - u[0] * 0.3, pA[1] - u[1] * 0.3];
  const rect: Shape = [
    P.ccw([
      [start[0] + w[0], start[1] + w[1]],
      [end[0] + w[0], end[1] + w[1]],
      [end[0] - w[0], end[1] - w[1]],
      [start[0] - w[0], start[1] - w[1]],
    ]),
  ];
  return P.intersection(rect, open);
}

const fmt0 = (x: number) => Math.round(x).toLocaleString('en-US');
const fmt1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
export { fmt0, fmt1 };

function floorUse(type: BuildingType, i: number): string {
  switch (type) {
    case 'residential':
      return i === 0 ? 'Lobby + apartments' : 'Apartments';
    case 'house':
      return 'House';
    case 'shop':
      return i === 0 ? 'Shop' : 'Shop / storage';
    case 'office':
      return 'Office';
    default:
      return 'Other';
  }
}

/** Turn a built massing into a Design with open space, planted zone and metrics. */
export function assemble(
  prep: Prep,
  id: DesignId,
  name: string,
  built: Built,
  extraNotes: string[] = [],
): Design {
  const { opt, plates, facades } = built;
  const a = prep.gin.assumptions;
  const areas = plates.map((shape) => P.area(shape));
  const fit = prep.type === 'residential' ? fitFlats(areas, a.efficiency, a.flatMix) : null;
  const floors: Floor[] = plates.map((shape, i) => ({
    index: i,
    z0: opt.st.levels[i][0],
    z1: opt.st.levels[i][1],
    shape,
    area: areas[i],
    use: floorUse(prep.type, i),
    net: areas[i] * a.efficiency,
    ...(fit ? { flats: fit.floors[i].counts } : {}),
  }));
  const gfa = floors.reduce((s, f) => s + f.area, 0);
  const footprint = plates[0];
  const F = P.area(footprint);
  const openSpace = P.difference(prep.plot, footprint);
  const path = accessPath(prep, footprint, openSpace);
  const plantedZone = path.length ? P.difference(openSpace, path) : openSpace;
  const n = floors.length;
  const roofDeck = floors[n - 1].z1;
  const height = roofDeck + opt.st.roof;
  const units = fit ? fit.flats : prep.type === 'house' ? 1 : undefined;
  const usable = fit ? fit.sellable : gfa * a.efficiency;
  const park = parkingRequired(prep.type, fit, usable, a.flatMix);
  const openA = P.area(openSpace);
  const planted = P.area(plantedZone);
  const notes = [...extraNotes, ...built.notes];
  if (prep.targetNote) notes.push(prep.targetNote);
  if (gfa < prep.target - 1)
    notes.push(`GFA ${fmt0(gfa)} m² is below the ${fmt0(prep.target)} m² target: this scheme's form and the envelope limit it.`);
  if (fit)
    notes.push(
      `${units} flats (${fit.counts.studio} studio, ${fit.counts.one} 1-bed, ${fit.counts.two} 2-bed) on ${fmt0(fit.sellable)} m² sellable: ${Math.round(a.efficiency * 100)} % of each floor is net, the rest is corridor, stairs, lift and lobby.`,
    );
  if (park.spaces) notes.push(`Parking: ${park.spaces} spaces needed (BMA 83–85, ${park.basis}), not laid out.`);
  if (!prep.frame.road) notes.push(`No road frontage: anchored on ${prep.frame.label}, the side nearest a road.`);
  notes.push(`Planted zone = open space − a ${PATH_WIDTH} m access path; ≥ ${PLANTED_SHARE * 100} % of the open space is required.`);
  return {
    id,
    name,
    summary: `${n} storey${n === 1 ? '' : 's'} · ${fmt0(gfa)} m² GFA · ${fmt1(height)} m · footprint ${fmt0(F)} m²`,
    status: 'ok',
    regime: opt.regime,
    floors,
    facades,
    footprint,
    openSpace,
    plantedZone,
    roof: { type: opt.st.roofType, allowance: opt.st.roof },
    height,
    roofDeck,
    metrics: {
      gfa,
      footprint: F,
      floors: n,
      far: prep.A > 0 ? gfa / prep.A : 0,
      openSpace: openA,
      planted,
      sellable: usable,
      units,
      ...(fit ? { flatCounts: fit.counts } : {}),
      parking: prep.type === 'house' || prep.type === 'hotel' ? undefined : park.spaces,
      ...(park.strict !== undefined ? { parkingStrict: park.strict } : {}),
    },
    notes,
  };
}

export function infeasible(prep: Prep | null, id: DesignId, name: string, reason: string, regime: RegimeId = 'R2'): Design {
  const r = reason.trim() || 'no design fits';
  const plot = prep ? prep.plot : [];
  const roofType = prep ? prep.gin.assumptions.roof : 'flat';
  return {
    id,
    name,
    summary: `Doesn't fit: ${r}`,
    status: 'infeasible',
    reason: r.charAt(0).toUpperCase() + r.slice(1),
    regime,
    floors: [],
    facades: [],
    footprint: [],
    openSpace: plot,
    plantedZone: [],
    roof: { type: roofType, allowance: ROOF_ALLOWANCE[roofType] },
    height: 0,
    roofDeck: 0,
    metrics: { gfa: 0, footprint: 0, floors: 0, far: 0, openSpace: prep ? prep.A : 0, planted: 0 },
    notes: [],
  };
}

/** Planted-share check the generator applies to its own result (the checker re-measures it). */
export function plantedOk(d: Design): boolean {
  return d.metrics.planted >= PLANTED_SHARE * d.metrics.openSpace + M_AREA;
}

/** Why nothing fits at ground level, in words ("plot too narrow: ..."). */
export function groundReason(prep: Prep, E: Shape, st: Stack, regime: RegimeId): string {
  const a = P.area(E);
  if (a < 1e-3) return `nothing can be built: setbacks and clearances (${regime}) cover the whole plot`;
  const w = maxWidth(E);
  if (w < MIN_WIDTH)
    return `plot too narrow: the allowed space is at most ${fmt1(w)} m wide at ground level (${regime}); a floor plate needs ≥ ${MIN_WIDTH} m`;
  if (a < MIN_PLATE)
    return `plot too small: the allowed space is ${fmt1(a)} m² at ground level (${regime}); a floor plate needs ≥ ${MIN_PLATE} m²`;
  const parts = P.components(openMitre(E, MIN_WIDTH));
  const big = parts.length ? Math.max(...parts.map((c) => P.area(c))) : 0;
  return `the allowed space (${fmt0(a)} m², ${regime}) breaks into parts under ${MIN_PLATE} m² once strips narrower than ${MIN_WIDTH} m are removed (largest ${fmt1(big)} m²)`;
}

export { dot };

// ---------------------------------------------------------------- generic solve

/**
 * Build one option (storey stack + regime) from a list of footprint families, tried in order:
 * the first family whose smallest member fits the limits is binary-searched and finished.
 */
export function solve(
  prep: Prep,
  opt: Option,
  makeFamilies: (E: Shape, uv: UV) => Family[] | string,
): { built: Built } | { reason: string } {
  const slabs = slabsFor(prep, opt);
  const E = slabs[0];
  if (!E.length || P.area(E) < MIN_PLATE || !clean(E).length) return { reason: groundReason(prep, E, opt.st, opt.regime) };
  const uv = uvBounds(prep.frame, E);
  const fams = makeFamilies(E, uv);
  if (typeof fams === 'string') return { reason: fams };
  let reason = '';
  for (const fam of fams) {
    const s = searchFamily(prep, fam, slabs, opt.cap);
    if (!s) {
      reason = `even the smallest ${fam.label} is over the limits (GFA ≤ ${fmt0(opt.cap)} m², open space ≥ ${Math.round(prep.r52 * 100)} % of the land${prep.osr !== null ? ` and ≥ ${prep.osr * 100} % of GFA` : ''})`;
      continue;
    }
    if (!s.ev.plates.length) {
      reason = `the ${fam.label} that fits the limits is under ${MIN_PLATE} m²`;
      continue;
    }
    const r = finish(prep, opt, fam.at(s.t), slabs);
    if ('built' in r) {
      r.built.family = fam.label;
      r.built.t = s.t;
      r.built.tLo = fam.lo;
      r.built.tHi = fam.hi;
      return r;
    }
    reason = r.reason;
  }
  return { reason: reason || 'no footprint fits' };
}

/** Front-anchored block: depth from the setback line (A); fallback: a 4 m strip shortened along the edge. */
export function frontFamilies(prep: Prep, E: Shape, uv: UV, minDepth = MIN_WING): Family[] {
  const f = prep.frame;
  const D = uv.u1 - uv.u0;
  const V = uv.v1 - uv.v0;
  const lo = Math.min(minDepth, D);
  return [
    {
      label: 'front block',
      lo,
      hi: D + 0.01,
      at: (t) => P.intersection(E, uvRect(f, uv.u0 - 1, uv.u0 + t, uv.v0 - 1, uv.v1 + 1)),
    },
    {
      label: 'shortened front block',
      lo: Math.min(MIN_WING, V),
      hi: V + 0.01,
      at: (s) => P.intersection(E, uvRect(f, uv.u0 - 1, uv.u0 + lo, uv.v0 - 1, uv.v0 + s)),
    },
  ];
}
