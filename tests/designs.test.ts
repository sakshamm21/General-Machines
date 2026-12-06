/**
 * Design generators on the two presets (architecture §7, §14) and on hand-built envelopes.
 * Every design is judged by the independent checker.
 */
import { describe, expect, it } from 'vitest';
import type { BuildingType, EdgeTag, Envelope, State } from '../src/types';
import { ringToLocal, toLonLat } from '../src/geo/project';
import * as P from '../src/geo/poly';
import { computeEnvelopes } from '../src/engine/envelope';
import { computeCapacity } from '../src/engine/capacity';
import { type DesignsMeta, generateDesigns } from '../src/engine/designs';
import { checkDesign } from '../src/engine/check';
import { CORNER_EDGES, CORNER_RING, EMPTY_SITE, VACANT_EDGES, VACANT_RING, state } from './_designFixtures';

function run(s: State) {
  const ring = ringToLocal(s.plot);
  const input = { ring, edges: s.edges, type: s.type, assumptions: s.assumptions, site: EMPTY_SITE };
  const envelopes = computeEnvelopes(input);
  const capacity = computeCapacity(input, s.zone, envelopes);
  const meta: DesignsMeta = {};
  const designs = generateDesigns({ ...input, zone: s.zone, envelopes, maxGfa: capacity.maxGfa }, meta);
  const ctx = { ring, edges: s.edges, type: s.type, zone: s.zone, assumptions: s.assumptions, site: EMPTY_SITE, plotArea: Math.abs(P.ringArea(ring)) };
  return { ring, envelopes, capacity, splitNote: meta.splitNote, designs: designs.map((d) => ({ d, rows: checkDesign(d, ctx) })) };
}

const ll = (pts: [number, number][]) => pts.map((p) => toLonLat(p));
const ROAD: EdgeTag = { kind: 'road', roadId: 'r', name: 'Test road', width: 10, widthSource: 'user', openings: 'auto', auto: false };
const NB: EdgeTag = { kind: 'neighbour', openings: 'auto', auto: false };

const passing = (r: ReturnType<typeof run>) => r.designs.filter(({ d, rows }) => d.status === 'ok' && rows.every((x) => x.status !== 'fail'));
const noFails = (r: ReturnType<typeof run>) => {
  for (const { d, rows } of r.designs)
    if (d.status === 'ok') expect(rows.filter((x) => x.status === 'fail').map((x) => `${d.id} ${x.id}: ${x.measured}`)).toEqual([]);
};

describe('corner preset (Khaosan × Tanao, 588 m²)', () => {
  it('residential: ≥ 2 passing designs, GFA ≤ 1,000 m², A′ is ~1,000 m² over 3 storeys at 10.0 m (V7)', () => {
    const r = run(state(CORNER_RING, CORNER_EDGES, 'residential'));
    noFails(r);
    expect(passing(r).length).toBeGreaterThanOrEqual(2);
    // one building each, except D (several buildings, each under the cap)
    for (const { d } of r.designs)
      if (d.status === 'ok') {
        if (d.id === 'D') for (const b of d.buildings!) expect(b.gfa).toBeLessThanOrEqual(1000);
        else expect(d.metrics.gfa).toBeLessThanOrEqual(1000);
      }
    const low = r.designs.find(({ d }) => d.id === 'A_low')!.d;
    expect(low.status).toBe('ok');
    expect(low.regime).toBe('R1');
    expect(low.metrics.floors).toBe(3);
    expect(low.height).toBeCloseTo(10.0, 6);
    expect(low.metrics.gfa).toBeGreaterThan(990);
    expect(low.notes.join(' ')).toMatch(/3\.0 m ground floor/);
    // §14a: 30 % open space caps the class 1 footprint at 411.7 m² (envelope R1 488 m²)
    expect(low.metrics.footprint).toBeLessThanOrEqual(411.7);
  });

  it('residential: A is front-anchored on Khaosan (at its 1.47 m setback line), C is an 8–12 m bar with a garden', () => {
    const r = run(state(CORNER_RING, CORNER_EDGES, 'residential'));
    const k = r.ring;
    const A = r.designs.find(({ d }) => d.id === 'A')!.d;
    const C = r.designs.find(({ d }) => d.id === 'C')!.d;
    const dA = P.minDistShapeToSegment(A.footprint, k[2], k[3]);
    expect(dA).toBeGreaterThan(1.47 - 0.02);
    expect(dA).toBeLessThan(1.6);
    // C's bar: everything within 1.47 + 12 m of the Khaosan edge line
    let far = 0;
    for (const ring of C.footprint) for (const p of ring) far = Math.max(far, P.distPointSegment(p, k[2], k[3]));
    expect(far).toBeLessThanOrEqual(1.47 + 12 + 0.05);
    expect(C.metrics.floors).toBe(4);
    expect(C.metrics.openSpace).toBeGreaterThan(A.metrics.openSpace);
  });

  it('residential: B has a court (open space enclosed on three sides) and differs from A', () => {
    const r = run(state(CORNER_RING, CORNER_EDGES, 'residential'));
    const A = r.designs.find(({ d }) => d.id === 'A')!.d;
    const B = r.designs.find(({ d }) => d.id === 'B')!.d;
    expect(B.status).toBe('ok');
    expect(B.name).toMatch(/Court|court/);
    // the footprint's convex hull is clearly bigger than the footprint: there is a court
    const hull = P.offset(P.offset(B.footprint, 3), -3);
    expect(P.area(hull) - B.metrics.footprint).toBeGreaterThan(20);
    expect(Math.abs(B.metrics.footprint - A.metrics.footprint)).toBeGreaterThan(5);
  });

  for (const type of ['shop', 'office', 'house'] as BuildingType[]) {
    it(`${type}: ≥ 2 designs pass every check`, () => {
      const r = run(state(CORNER_RING, CORNER_EDGES, type));
      noFails(r);
      expect(passing(r).length).toBeGreaterThanOrEqual(2);
      for (const { d } of r.designs) {
        if (d.status !== 'ok') continue;
        if (type === 'office') for (const b of d.buildings ?? [{ gfa: d.metrics.gfa }]) expect(b.gfa).toBeLessThanOrEqual(300);
        if (type === 'shop') {
          expect(d.metrics.gfa).toBeLessThanOrEqual(1000);
          expect(d.regime).not.toBe('R1');
        }
      }
    });
  }

  it('house: default 400 m² target, said in the notes', () => {
    const r = run(state(CORNER_RING, CORNER_EDGES, 'house'));
    for (const { d } of passing(r)) {
      expect(d.metrics.gfa).toBeLessThanOrEqual(400);
      expect(d.notes.join(' ')).toMatch(/400 m²/);
    }
  });

  it('a user target GFA is respected', () => {
    const r = run(state(CORNER_RING, CORNER_EDGES, 'residential', 'S1', { targetGfa: 600 }));
    noFails(r);
    for (const { d } of r.designs) if (d.status === 'ok') expect(d.metrics.gfa).toBeLessThanOrEqual(600);
    expect(passing(r).length).toBeGreaterThanOrEqual(2);
  });

  it('pitched roof and a 4.5 m ground floor still give passing designs', () => {
    const r = run(state(CORNER_RING, CORNER_EDGES, 'residential', 'S1', { roof: 'pitched', groundFloor: 4.5 }));
    noFails(r);
    expect(passing(r).length).toBeGreaterThanOrEqual(2);
    for (const { d } of passing(r)) expect(d.height).toBeLessThanOrEqual(16);
  });

  it('windows on a "yes" side keep 2 / 3 m; designs still pass', () => {
    const edges = CORNER_EDGES.map((e) => (e.kind === 'neighbour' ? { ...e, openings: 'yes' as const } : e));
    const r = run(state(CORNER_RING, edges, 'residential'));
    noFails(r);
    expect(passing(r).length).toBeGreaterThanOrEqual(2);
  });

  it('every storey of every design has a window façade, and façades sit on the plates', () => {
    const r = run(state(CORNER_RING, CORNER_EDGES, 'residential'));
    for (const { d } of r.designs) {
      if (d.status !== 'ok') continue;
      for (const f of d.floors) expect(d.facades.some((x) => x.floor === f.index && x.openings)).toBe(true);
      expect(d.metrics.planted).toBeGreaterThanOrEqual(0.5 * d.metrics.openSpace);
      expect(Math.abs(d.metrics.gfa - d.floors.reduce((s, f) => s + f.area, 0))).toBeLessThan(0.01);
    }
  });
});

describe('vacant lot (landlocked, 2,023 m²)', () => {
  it('residential: designs pass, all ≤ 3 storeys, the 52(6) row passes (exempt)', () => {
    const r = run(state(VACANT_RING, VACANT_EDGES, 'residential'));
    noFails(r);
    expect(passing(r).length).toBeGreaterThanOrEqual(2);
    for (const { d, rows } of r.designs) {
      if (d.status !== 'ok') continue;
      expect(d.metrics.floors).toBeLessThanOrEqual(3);
      expect(rows.find((x) => x.id === 'frontage')!.status).toBe('pass');
    }
  });

  it('shop and office: infeasible, citing BMA 52(6)', () => {
    for (const type of ['shop', 'office'] as BuildingType[]) {
      const r = run(state(VACANT_RING, VACANT_EDGES, type));
      expect(r.designs.length).toBeGreaterThan(0);
      for (const { d } of r.designs) {
        expect(d.status).toBe('infeasible');
        expect(d.reason).toMatch(/52\(6\)/);
      }
    }
  });
});

describe('degenerate inputs', () => {
  it('no envelopes / zero capacity → infeasible designs with reasons, never a throw', () => {
    const ring = ringToLocal(CORNER_RING);
    const base = { ring, edges: CORNER_EDGES, type: 'residential' as BuildingType, zone: 'S1' as const, assumptions: state(CORNER_RING, CORNER_EDGES, 'residential').assumptions, site: EMPTY_SITE };
    for (const envelopes of [{}, { R2: { regime: 'R2', hMax: 15, bands: [], regions: [], guides: [], groundArea: 0 } as Envelope }]) {
      const ds = generateDesigns({ ...base, envelopes, maxGfa: 1000 });
      expect(ds.length).toBeGreaterThan(0);
      for (const d of ds) {
        expect(d.status).toBe('infeasible');
        expect(d.reason && d.reason.length).toBeTruthy();
      }
    }
    const zero = generateDesigns({ ...base, envelopes: computeEnvelopes(base), maxGfa: 0 });
    for (const d of zero) expect(d.status).toBe('infeasible');
  });

  it('a hand-built envelope (plot inset 1 m, one band) gives passing designs', () => {
    const ring: [number, number][] = [[0, 0], [24, 0], [24, 30], [0, 30]];
    const edges = [
      { kind: 'road' as const, roadId: 'r', name: 'R', width: 20, openings: 'auto' as const, auto: false },
      { kind: 'neighbour' as const, openings: 'auto' as const, auto: false },
      { kind: 'neighbour' as const, openings: 'auto' as const, auto: false },
      { kind: 'neighbour' as const, openings: 'auto' as const, auto: false },
    ];
    const slice = P.offset([ring], -2); // 2 m: covers the 20 m road's class 2 setback and the 1 m clearance
    const env = (regime: 'R2' | 'R3', hMax: number): Envelope => ({ regime, hMax, bands: [{ z0: 0, z1: hMax, shape: regime === 'R3' ? P.offset([ring], -2.5) : slice, area: P.area(slice) }], regions: [], guides: [], groundArea: P.area(slice) });
    const a = state(CORNER_RING, CORNER_EDGES, 'residential').assumptions;
    const ds = generateDesigns({ ring, edges, type: 'residential', zone: 'S1', assumptions: a, site: EMPTY_SITE, envelopes: { R2: env('R2', 15), R3: env('R3', 16) }, maxGfa: 1000 });
    const ctx = { ring, edges, type: 'residential' as BuildingType, zone: 'S1' as const, assumptions: a, site: EMPTY_SITE, plotArea: 720 };
    const ok = ds.filter((d) => d.status === 'ok');
    expect(ok.length).toBeGreaterThanOrEqual(2);
    for (const d of ok) expect(checkDesign(d, ctx).filter((x) => x.status === 'fail')).toEqual([]);
  });
});

describe('D · separate buildings (v2)', () => {
  it('corner site, residential: 2 buildings, each ≤ 1,000 m², more floor area than one building, passes with the reading flagged', () => {
    const r = run(state(CORNER_RING, CORNER_EDGES, 'residential'));
    noFails(r);
    const D = r.designs.find(({ d }) => d.id === 'D')!;
    expect(D.d.status).toBe('ok');
    expect(D.d.buildings!.length).toBe(2);
    for (const b of D.d.buildings!) expect(b.gfa).toBeLessThanOrEqual(1000);
    expect(D.d.metrics.gfa).toBeGreaterThan(1300);
    // the floors hold the union of the buildings' plates
    const sumB = D.d.buildings!.reduce((s, b) => s + b.gfa, 0);
    expect(D.d.metrics.gfa).toBeCloseTo(sumB, 6);
    const row = (id: string) => D.rows.find((x) => x.id === id)!;
    expect(row('capreading').status).toBe('warn');
    expect(row('usecap').status).toBe('pass');
    expect(row('separation').status).toBe('pass');
    expect(row('freestanding').status).toBe('pass');
    // FAR and open space count the whole plot
    expect(row('far').status).toBe('pass');
    expect(row('bma52').status).toBe('pass');
    // flats are fitted building by building, and the card agrees with the checker
    expect(row('flats').status).toBe('pass');
  });

  it('buildings stand ≥ 2 m apart (1 m clearance each, BMA 55 ¶3), measured independently', () => {
    const r = run(state(CORNER_RING, CORNER_EDGES, 'residential'));
    const D = r.designs.find(({ d }) => d.id === 'D')!.d;
    const [a, b] = D.buildings!;
    let gap = Infinity;
    for (const [p, q] of P.edgesOf(a.floors[0].shape)) gap = Math.min(gap, P.minDistShapeToSegment(b.floors[0].shape, p, q));
    expect(gap).toBeGreaterThanOrEqual(2 - 0.02);
  });

  it('office: buildings each ≤ 300 m² (ordinance 5(12) per building)', () => {
    const r = run(state(CORNER_RING, CORNER_EDGES, 'office'));
    noFails(r);
    const D = r.designs.find(({ d }) => d.id === 'D')?.d;
    expect(D?.status).toBe('ok');
    for (const b of D!.buildings!) expect(b.gfa).toBeLessThanOrEqual(300);
    expect(D!.metrics.gfa).toBeGreaterThan(300);
  });

  it('not offered for a shop (the cap counts operating area), a house or a small target', () => {
    for (const type of ['shop', 'house'] as BuildingType[]) {
      const r = run(state(CORNER_RING, CORNER_EDGES, type));
      expect(r.designs.some(({ d }) => d.id === 'D')).toBe(false);
    }
    const s = state(CORNER_RING, CORNER_EDGES, 'residential');
    const r = run({ ...s, assumptions: { ...s.assumptions, targetGfa: 800 } });
    expect(r.designs.some(({ d }) => d.id === 'D')).toBe(false);
  });

  it('says why D is missing when the cap binds: shop, a small target, or a plot too small to gain', () => {
    expect(run(state(CORNER_RING, CORNER_EDGES, 'shop')).splitNote).toMatch(/operating area/);
    const s = state(CORNER_RING, CORNER_EDGES, 'residential');
    expect(run({ ...s, assumptions: { ...s.assumptions, targetGfa: 800 } }).splitNote).toMatch(/target floor area \(800 m²\)/);
    // D shown: no note; a house has no cap: no note
    expect(run(s).splitNote).toBeUndefined();
    expect(run(state(CORNER_RING, CORNER_EDGES, 'house')).splitNote).toBeUndefined();
    // small plots on one road where the cap binds: 14 × 30 m, two buildings hold less than one;
    // 20 × 18 m, FAR etc. leave barely more than one building's 1,000 m²
    for (const [w, h, re] of [
      [14, 30, /not more than one 1,000 m² building/],
      [20, 18, /only 1,0\d\d m² in all/],
    ] as const) {
      const r = run(state(ll([[0, 0], [w, 0], [w, h], [0, h]]), [ROAD, NB, NB, NB], 'residential'));
      expect(r.capacity.bindingId).toBe('usecap');
      expect(r.designs.some(({ d }) => d.id === 'D')).toBe(false);
      expect(r.splitNote).toMatch(re);
    }
  });

  it('a user target above the cap is shared between the buildings', () => {
    const s = state(CORNER_RING, CORNER_EDGES, 'residential');
    const r = run({ ...s, assumptions: { ...s.assumptions, targetGfa: 1200 } });
    const D = r.designs.find(({ d }) => d.id === 'D')!.d;
    expect(D.metrics.gfa).toBeLessThanOrEqual(1200 + 1);
    expect(D.metrics.gfa).toBeGreaterThan(1000);
  });
});

describe('D on a deep, narrow plot (v2 fix)', () => {
  // 16 m on the road, 85 m deep: too narrow to split side by side, so D cuts front to back
  const deep = ll([[0, 0], [16, 0], [16, 85], [0, 85]]);
  it('residential: two or more buildings front to back, the back ones ≤ 3 storeys, no failed check', () => {
    const r = run(state(deep, [ROAD, NB, NB, NB], 'residential'));
    noFails(r);
    const D = r.designs.find(({ d }) => d.id === 'D')?.d;
    expect(D?.status).toBe('ok');
    expect(D!.buildings!.length).toBeGreaterThanOrEqual(2);
    expect(D!.metrics.gfa).toBeGreaterThan(1000);
    for (const b of D!.buildings!) expect(b.gfa).toBeLessThanOrEqual(1000);
    expect(D!.notes.join(' ')).toMatch(/front to back/);
    expect(r.splitNote).toBeUndefined();
  });
});
