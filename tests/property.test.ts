/**
 * Property test (architecture §11, R9.4): random valid plots × every permitted type. Every result is
 * either designs that pass the independent checker (no 'fail' row) with |GFA − Σ floor areas| < 0.01 m²,
 * or 'infeasible' with a reason. compute() never throws. Invalid inputs give plot.valid = false.
 * Seeded, so a failure reproduces.
 */
import { describe, expect, it } from 'vitest';
import type { BuildingType, EdgeKind, EdgeTag, LonLat, Openings, Pt, SiteContext, State, ZoneId } from '../src/types';
import { DEFAULT_ASSUMPTIONS } from '../src/types';
import { toLonLat } from '../src/geo/project';
import * as P from '../src/geo/poly';
import { computeUncached } from '../src/engine/compute';
import { EMPTY_SITE, HAS_REAL_SITE, realSite } from './_designFixtures';
import { classifyEdges } from '../src/site/classifyEdges';

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;
const between = (r: Rng, a: number, b: number) => a + (b - a) * r();
const pick = <T,>(r: Rng, xs: T[]) => xs[Math.floor(r() * xs.length) % xs.length];

function star(r: Rng): Pt[] {
  const k = 5 + Math.floor(r() * 8);
  const angles = Array.from({ length: k }, () => r() * 2 * Math.PI).sort((a, b) => a - b);
  return angles.map((t) => {
    const rad = between(r, 0.45, 1);
    return [Math.cos(t) * rad, Math.sin(t) * rad] as Pt;
  });
}
function convex(r: Rng): Pt[] {
  const k = 3 + Math.floor(r() * 7);
  const pts: Pt[] = [];
  for (let i = 0; i < k; i++) {
    const t = (2 * Math.PI * (i + between(r, -0.3, 0.3))) / k;
    pts.push([Math.cos(t), Math.sin(t) * between(r, 0.4, 1)]);
  }
  return pts;
}
function lShape(r: Rng): Pt[] {
  const w = between(r, 0.3, 0.8);
  const h = between(r, 0.3, 0.8);
  return [[0, 0], [1, 0], [1, h], [w, h], [w, 1], [0, 1]];
}
function uShape(r: Rng): Pt[] {
  const a = between(r, 0.2, 0.4);
  const b = between(r, 0.6, 0.8);
  const d = between(r, 0.3, 0.8);
  return [[0, 0], [1, 0], [1, 1], [b, 1], [b, d], [a, d], [a, 1], [0, 1]];
}
function thin(r: Rng): Pt[] {
  const asp = between(r, 4, 14);
  const skew = between(r, -0.3, 0.3);
  return [[0, 0], [asp, 0], [asp + skew, 1], [skew, 1]];
}
function rect(r: Rng): Pt[] {
  const asp = between(r, 0.5, 3);
  return [[0, 0], [asp, 0], [asp, 1], [0, 1]];
}

const SHAPES = { star, convex, lShape, uShape, thin, rect };

/** A random simple polygon of the given area, rotated and placed inside the Khaosan area. */
export function randomPlot(r: Rng): { ring: LonLat[]; local: Pt[]; kind: string } | null {
  const kind = pick(r, Object.keys(SHAPES)) as keyof typeof SHAPES;
  let pts = SHAPES[kind](r);
  const ring0 = P.ccw(pts);
  if (ring0.length < 3 || !P.isSimpleRing(ring0)) return null;
  const a0 = Math.abs(P.ringArea(ring0));
  const target = Math.exp(between(r, Math.log(60), Math.log(3000)));
  const s = Math.sqrt(target / a0);
  const rot = r() * 2 * Math.PI;
  const cx = between(r, -300, 300);
  const cy = between(r, -300, 300);
  const local: Pt[] = ring0.map(([x, y]) => {
    const X = x * s;
    const Y = y * s;
    return [cx + X * Math.cos(rot) - Y * Math.sin(rot), cy + X * Math.sin(rot) + Y * Math.cos(rot)];
  });
  pts = local;
  return { ring: pts.map((p) => toLonLat(p)), local: pts, kind };
}

export function randomEdges(r: Rng, n: number): EdgeTag[] {
  const roads = ['r0', 'r1', 'r2', 'custom'];
  const out: EdgeTag[] = [];
  const widths = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const x = r();
    const kind: EdgeKind = x < 0.35 ? 'road' : x < 0.4 ? 'canal' : 'neighbour';
    if (kind === 'road') {
      const id = pick(r, roads);
      let w = widths.get(id);
      if (w === undefined || id === 'custom' || r() < 0.2) w = Math.round(between(r, 3, 25) * 10) / 10;
      widths.set(id, w);
      out.push({ kind, roadId: id, name: id === 'custom' ? `Custom ${i}` : `Road ${id}`, width: w, widthSource: 'user', openings: 'auto', auto: false });
    } else if (kind === 'canal') {
      out.push({ kind, roadId: 'canal', name: 'Canal', width: Math.round(between(r, 5, 20)), openings: 'auto', auto: false });
    } else {
      const o: Openings = pick(r, ['auto', 'auto', 'auto', 'auto', 'yes', 'no']);
      out.push({ kind, openings: o, auto: false });
    }
  }
  return out;
}

/** Sometimes a site road near the plot, to exercise the centreline 2:1 path. */
function randomSite(r: Rng, local: Pt[]): SiteContext {
  if (r() < 0.6) return EMPTY_SITE;
  const [x0, y0, x1, y1] = P.bbox([local]);
  const y = r() < 0.5 ? y0 - between(r, 1, 8) : y1 + between(r, 1, 8);
  const w = Math.round(between(r, 3, 12) * 10) / 10;
  return {
    roads: [{ id: 'site-road', name: 'Site road', width: w, widthSource: 'manual', lines: [[[x0 - 30, y - w / 2 * 0], [x1 + 30, y]]] }],
    canals: [],
    zone: null,
  };
}

const TYPES: BuildingType[] = ['residential', 'house', 'shop', 'office'];
const N_PLOTS = Number(process.env.PROP_N ?? 200);
const SEED = Number(process.env.PROP_SEED ?? 20261204);

describe('property: random plots × permitted types', () => {
  it(`${N_PLOTS} plots: designs pass the checker or are infeasible with a reason`, () => {
    const r = mulberry32(SEED);
    let ok = 0;
    let inf = 0;
    let plots = 0;
    let invalid = 0;
    const failures: string[] = [];
    const reasons = new Map<string, number>();
    const passing = new Map<number, number>(); // passing designs per result → count
    const t0 = performance.now();
    let slowest = 0;
    while (plots < N_PLOTS) {
      const p = randomPlot(r);
      if (!p) continue;
      plots++;
      const edges = randomEdges(r, p.local.length);
      const site = randomSite(r, p.local);
      const zone: ZoneId = r() < 0.7 ? 'S1' : 'S2';
      const assumptions = { ...DEFAULT_ASSUMPTIONS };
      if (r() < 0.2) assumptions.roof = 'pitched';
      if (r() < 0.15) assumptions.groundFloor = Math.round(between(r, 3, 4.5) * 10) / 10;
      if (r() < 0.1) assumptions.targetGfa = Math.round(between(r, 30, 2000));
      for (const type of TYPES) {
        const state: State = { plot: p.ring, edges, type, zone, assumptions };
        const t1 = performance.now();
        let res;
        try {
          res = computeUncached(state, site);
        } catch (e) {
          failures.push(`#${plots} ${p.kind} ${type}: compute threw ${String(e)}`);
          continue;
        }
        slowest = Math.max(slowest, performance.now() - t1);
        if (!res.plot.valid) {
          invalid++;
          continue;
        }
        if (res.designs.length === 0) failures.push(`#${plots} ${p.kind} ${type}: no designs at all`);
        const np = res.designs.filter((d) => d.pass).length;
        passing.set(np, (passing.get(np) ?? 0) + 1);
        for (const d of res.designs) {
          if (d.design.status === 'infeasible') {
            inf++;
            if (!d.design.reason || !d.design.reason.trim()) failures.push(`#${plots} ${type} ${d.design.id}: infeasible without a reason`);
            const key = (d.design.reason ?? '').replace(/[0-9.,]+/g, '#').slice(0, 70);
            reasons.set(key, (reasons.get(key) ?? 0) + 1);
            continue;
          }
          ok++;
          const sum = d.design.floors.reduce((s, f) => s + P.area(f.shape), 0);
          const fails = d.checks.filter((c) => c.status === 'fail');
          if (fails.length || Math.abs(sum - d.design.metrics.gfa) >= 0.01)
            failures.push(
              `#${plots} ${p.kind} A=${res.plot.area.toFixed(0)} ${type} ${zone} ${d.design.id} ${d.design.regime} n=${d.design.metrics.floors}: ` +
                fails.map((f) => `${f.id} [${f.measured} vs ${f.limit}]`).join('; '),
            );
        }
      }
    }
    const secs = (performance.now() - t0) / 1000;
    console.log(
      `property: ${plots} plots × ${TYPES.length} types, ${ok} feasible designs, ${inf} infeasible, ${invalid} invalid plots; ` +
        `${secs.toFixed(1)} s total, slowest compute ${slowest.toFixed(0)} ms`,
    );
    console.log('passing designs per result:', JSON.stringify([...passing].sort((a, b) => a[0] - b[0])));
    console.log('infeasible reasons:\n' + [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `  ${v} × ${k}`).join('\n'));
    if (failures.length) console.log(failures.slice(0, 40).join('\n'));
    expect(failures).toEqual([]);
    expect(ok).toBeGreaterThan(N_PLOTS);
  });

  it.runIf(HAS_REAL_SITE)(`${Math.ceil(N_PLOTS / 2)} plots against real roads, edges auto-tagged by classifyEdges`, () => {
    const { site } = realSite();
    const r = mulberry32(SEED + 777);
    const roads = site.roads.filter((x) => x.lines.some((l) => l.length >= 2));
    let ok = 0;
    let inf = 0;
    let plots = 0;
    let roadEdges = 0;
    const failures: string[] = [];
    const t0 = performance.now();
    while (plots < Math.ceil(N_PLOTS / 2)) {
      const road = pick(r, roads);
      const line = pick(r, road.lines);
      if (line.length < 2) continue;
      const k = Math.floor(r() * (line.length - 1));
      const c0 = line[k];
      const c1 = line[k + 1];
      const L = P.dist(c0, c1);
      if (L < 4) continue;
      const kind = pick(r, Object.keys(SHAPES)) as keyof typeof SHAPES;
      const ring0 = P.ccw(SHAPES[kind](r));
      if (ring0.length < 3 || !P.isSimpleRing(ring0)) continue;
      const s0 = Math.sqrt(Math.exp(between(r, Math.log(80), Math.log(2500))) / Math.abs(P.ringArea(ring0)));
      // rotate so edge 0 runs along the road, interior away from it, edge 0 on the road's side line
      const flip = r() < 0.5 ? 1 : -1;
      const t: Pt = [((c1[0] - c0[0]) / L) * flip, ((c1[1] - c0[1]) / L) * flip];
      const e0: Pt = [ring0[1][0] - ring0[0][0], ring0[1][1] - ring0[0][1]];
      const rot = Math.atan2(t[1], t[0]) - Math.atan2(e0[1], e0[0]);
      const left: Pt = [-t[1], t[0]];
      const tc = between(r, 0.1, 0.9);
      const c: Pt = [c0[0] + (c1[0] - c0[0]) * tc, c0[1] + (c1[1] - c0[1]) * tc];
      const anchor: Pt = [c[0] + left[0] * (road.width / 2), c[1] + left[1] * (road.width / 2)];
      const local: Pt[] = ring0.map(([x, y]) => {
        const X = (x - ring0[0][0]) * s0;
        const Y = (y - ring0[0][1]) * s0;
        return [anchor[0] + X * Math.cos(rot) - Y * Math.sin(rot), anchor[1] + X * Math.sin(rot) + Y * Math.cos(rot)];
      });
      const ring = P.ccw(local);
      if (!P.isSimpleRing(ring)) continue;
      plots++;
      const edges = classifyEdges(ring, site).map((e) =>
        e.kind === 'neighbour' ? { ...e, openings: pick(r, ['auto', 'auto', 'auto', 'yes', 'no'] as Openings[]) } : e,
      );
      roadEdges += edges.filter((e) => e.kind === 'road').length;
      for (const type of TYPES) {
        let res;
        try {
          res = computeUncached({ plot: ring.map((p) => toLonLat(p)), edges, type, zone: 'S1', assumptions: DEFAULT_ASSUMPTIONS }, site);
        } catch (e) {
          failures.push(`#${plots} ${type}: compute threw ${String(e)}`);
          continue;
        }
        if (!res.plot.valid) continue;
        for (const d of res.designs) {
          if (d.design.status === 'infeasible') {
            inf++;
            if (!d.design.reason) failures.push(`#${plots} ${type} ${d.design.id}: no reason`);
            continue;
          }
          ok++;
          const fails = d.checks.filter((x) => x.status === 'fail');
          const sum = d.design.floors.reduce((s2, f) => s2 + P.area(f.shape), 0);
          if (fails.length || Math.abs(sum - d.design.metrics.gfa) >= 0.01)
            failures.push(`#${plots} ${kind} ${road.name} ${type} ${d.design.id}: ${fails.map((f) => `${f.id} [${f.measured} vs ${f.limit}]`).join('; ')}`);
        }
      }
    }
    console.log(`real-site property: ${plots} plots, ${roadEdges} road edges auto-tagged, ${ok} feasible, ${inf} infeasible, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    if (failures.length) console.log(failures.slice(0, 30).join('\n'));
    expect(failures).toEqual([]);
  });

  it('invalid inputs: self-intersecting, tiny, too few points → plot.valid false with an issue', () => {
    const bow: Pt[] = [[0, 0], [20, 20], [20, 0], [0, 20]];
    const tiny: Pt[] = [[0, 0], [5, 0], [5, 5], [0, 5]];
    const two: Pt[] = [[0, 0], [10, 0]];
    for (const pts of [bow, tiny, two, []]) {
      const ring = pts.map((p) => toLonLat(p));
      const edges: EdgeTag[] = ring.map(() => ({ kind: 'neighbour', openings: 'auto', auto: false }));
      for (const type of [...TYPES, 'hotel' as BuildingType]) {
        const res = computeUncached({ plot: ring, edges, type, zone: 'S1', assumptions: DEFAULT_ASSUMPTIONS }, EMPTY_SITE);
        expect(res.plot.valid).toBe(false);
        expect(res.plot.issues.length).toBeGreaterThan(0);
        expect(res.designs).toEqual([]);
      }
    }
  });
});
