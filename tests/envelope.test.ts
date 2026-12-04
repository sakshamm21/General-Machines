import { describe, expect, it } from 'vitest';
import {
  computeEnvelope,
  computeEnvelopes,
  explainEnvelope,
  regimeFor,
  sliceAt,
  type EnvelopeInput,
} from '../src/engine/envelope';
import * as P from '../src/geo/poly';
import {
  REGIMES,
  REAR_WALKWAY,
  needsRearWalkway,
  openingsBreak,
  openingsDistance,
  roadSetback,
  upperFloorHeight,
} from '../src/rules/zone';
import type { EdgeTag, Envelope, Pt, RegimeId } from '../src/types';
import { DEFAULT_ASSUMPTIONS } from '../src/types';
import { EMPTY_SITE, cornerInput, neighbour, rectRing, road, vacantInput, within } from './engineFixtures';

const contiguous = (env: Envelope) => {
  expect(env.bands[0].z0).toBe(0);
  for (let i = 1; i < env.bands.length; i++) expect(env.bands[i].z0).toBeCloseTo(env.bands[i - 1].z1, 9);
  expect(env.bands[env.bands.length - 1].z1).toBeCloseTo(env.hMax, 9);
};

describe('corner site (§14a)', () => {
  const envs = computeEnvelopes(cornerInput());

  it('has three regimes with the right heights, contiguous bands', () => {
    expect(Object.keys(envs).sort()).toEqual(['R1', 'R2', 'R3']);
    expect(envs.R1!.hMax).toBe(10);
    expect(envs.R2!.hMax).toBe(15);
    expect(envs.R3!.hMax).toBe(16);
    for (const e of Object.values(envs)) contiguous(e!);
  });

  it('ground slices match the fixtures within 1 %', () => {
    expect(within(envs.R2!.groundArea, 386.7)).toBe(true);
    expect(within(envs.R3!.groundArea, 348.1)).toBe(true);
    expect(within(envs.R1!.groundArea, 488.4)).toBe(true); // with the splay
  });

  it('splay at vertex 0 (soi × Tanao): 88.9°, legs 2.86 m, 4.08 m²; costs ~0.4 m² in R1, nothing in R2', () => {
    const ex1 = explainEnvelope(cornerInput(), 'R1')!;
    expect(ex1.splays).toHaveLength(1);
    const s = ex1.splays[0];
    expect(s.vertex).toBe(0);
    expect(s.angle).toBeCloseTo(88.9, 1);
    expect(s.leg).toBeCloseTo(2.86, 2);
    expect(s.area).toBeCloseTo(4.08, 1);
    // R1 without a splay: a 9 m soi gives the same class 1 strips (setback 0 < 1 m clearance) but no splay
    const noSplay = computeEnvelope(cornerInput('residential', 9), 'R1');
    expect(within(noSplay.groundArea, 488.8)).toBe(true);
    const cost = noSplay.groundArea - envs.R1!.groundArea;
    expect(cost).toBeGreaterThan(0.2);
    expect(cost).toBeLessThan(0.8);
    const ex2 = explainEnvelope(cornerInput(), 'R2')!;
    expect(ex2.splays[0].marginal).toBeLessThan(0.05);
  });

  it('shop: always class 2, 2 m rear walkway → R2 slice 371.6', () => {
    const shop = computeEnvelopes(cornerInput('shop'));
    expect(Object.keys(shop).sort()).toEqual(['R2', 'R3']);
    expect(within(shop.R2!.groundArea, 371.6)).toBe(true);
    expect(shop.R2!.regions.some((r) => r.ruleId === 'bma52_7_rear')).toBe(true);
  });

  it('hotel → no envelopes', () => {
    expect(computeEnvelopes(cornerInput('hotel'))).toEqual({});
  });

  it('regions name each rule and carry clauses; guides include the Khaosan setback line', () => {
    const r2 = envs.R2!;
    const kh = r2.regions.find((r) => r.ruleId === 'bma50_setback' && r.label.includes('Khao San'))!;
    expect(kh.label).toContain('1.47 m');
    expect(kh.clause).toBe('BMA 2544 cl. 50');
    expect(kh.z0).toBe(0);
    expect(kh.z1).toBe(15);
    expect(r2.regions.some((r) => r.ruleId === 'bma55_clearance')).toBe(true);
    expect(r2.regions.some((r) => r.ruleId === 'bma51_splay')).toBe(true);
    const g = r2.guides.find((x) => x.kind === 'setback' && x.label.includes('Khao San'))!;
    expect(g).toBeTruthy();
    const ring = cornerInput().ring;
    const d = P.distPointSegment(g.line[0], ring[2], ring[3]);
    expect(d).toBeCloseTo(1.47, 2);
    // window guides on the auto neighbour edge
    expect(r2.guides.filter((x) => x.kind === 'window').length).toBe(2);
  });

  it('sliceAt picks the band with z0 < z ≤ z1', () => {
    const e = envs.R2!;
    expect(sliceAt(e, -1)).toBe(e.bands[0].shape);
    expect(sliceAt(e, 0)).toBe(e.bands[0].shape);
    expect(sliceAt(e, 15)).toBe(e.bands[e.bands.length - 1].shape);
    expect(sliceAt(e, 15.01)).toEqual([]);
  });
});

describe('2:1 plane (BMA 49)', () => {
  it('soi 3 m: R2 slice 352.3; just touches at 15 m in R2; a chamfer at the top of R3', () => {
    const envs = computeEnvelopes(cornerInput('residential', 3));
    const r2 = envs.R2!;
    expect(within(r2.groundArea, 352.3)).toBe(true);
    expect(P.area(sliceAt(r2, 15))).toBeCloseTo(r2.groundArea, 1);
    const r3 = envs.R3!;
    const top = P.area(sliceAt(r3, 16));
    expect(top).toBeLessThan(r3.groundArea - 5);
    expect(P.area(sliceAt(r3, 15))).toBeCloseTo(r3.groundArea, 1);
    const reg = r3.regions.find((r) => r.ruleId === 'bma49_2to1')!;
    expect(reg).toBeTruthy();
    expect(reg.z0).toBeCloseTo(15, 6);
    // 0.25 m slices only where the plane binds
    expect(r3.bands.length).toBe(5);
    contiguous(r3);
  });

  it('soi 5 m: never binds (limit 17 m at the setback line)', () => {
    const ex = explainEnvelope(cornerInput(), 'R3')!;
    expect(ex.twoToOneBinding).toHaveLength(0);
    const soi = ex.twoToOneAtSetback.find((x) => x.name.startsWith('Soi'))!;
    expect(soi.limit).toBeCloseTo(17, 6);
    expect(computeEnvelope(cornerInput(), 'R3').bands).toHaveLength(1);
  });

  it('a nearby road that is not on the plot cuts in from its centreline', () => {
    // 20 × 20 plot, all neighbour edges; a 2 m lane 1 m south of it (centreline at y = −2)
    const ring = rectRing(0, 0, 20, 20);
    const input: EnvelopeInput = {
      ring,
      edges: ring.map(() => neighbour()),
      type: 'residential',
      assumptions: DEFAULT_ASSUMPTIONS,
      site: { roads: [{ id: 'lane', name: 'Lane', width: 2, widthSource: 'manual', lines: [[[-30, -2], [50, -2]]] }], canals: [], zone: null },
    };
    const r3 = computeEnvelope(input, 'R3');
    // limit at distance t from the plot edge: z ≤ 2 (t + 2 + 1) → at 16 m forbidden for t < 5
    const top = sliceAt(r3, 16);
    const [, y0] = P.bbox(top);
    expect(y0).toBeGreaterThan(4.9);
    expect(y0).toBeLessThan(5.1);
    expect(r3.regions.some((r) => r.ruleId === 'bma49_2to1')).toBe(true);
  });
});

describe('vacant lot (§14b)', () => {
  it('insets 1 / 2 / 3 m: 1,828.2 / 1,642.1 / 1,464.6', () => {
    const auto = computeEnvelope(vacantInput('auto'), 'R2');
    expect(within(auto.groundArea, 1828.2)).toBe(true);
    const yes = computeEnvelope(vacantInput('yes'), 'R2');
    expect(within(P.area(sliceAt(yes, 6.5)), 1642.1)).toBe(true);
    expect(within(P.area(sliceAt(yes, 6.6)), 1464.6)).toBe(true);
    // the windows break is at storey 3 (3.5 + 3.0 = 6.5 m)
    expect(yes.bands.map((b) => b.z1)).toEqual([6.5, 15]);
    expect(yes.regions.filter((r) => r.ruleId === 'bma54_openings')).toHaveLength(2);
  });
});

describe('regimes', () => {
  it('regimeFor uses the setback class and the 15 m cliff', () => {
    expect(regimeFor('residential', 3, 10, 1000, 9)).toBe('R1');
    expect(regimeFor('residential', 3, 10.5, 1000, 9.5)).toBe('R2');
    expect(regimeFor('residential', 4, 14.5, 1000, 13.5)).toBe('R2');
    expect(regimeFor('residential', 5, 16, 1000, 15)).toBe('R3');
    expect(regimeFor('shop', 1, 4.5, 300, 3.5)).toBe('R2');
    expect(regimeFor('house', 2, 7, 1500, 6.5)).toBe('R1');
    expect(regimeFor('house', 3, 10, 1500, 9)).toBe('R2');
  });
});

describe('setback per width class (BMA 50)', () => {
  const cases: [number, number, number][] = [
    // width, class 2, class 1
    [5, 3.5, 0.5],
    [9.99, 1.005, 0],
    [10, 1.0, 0],
    [14.7, 1.47, 0],
    [20, 2.0, 0],
    [21, 2.0, 0],
  ];
  for (const [w, c2, c1] of cases) {
    it(`${w} m road → ${c2} m (class 2), ${c1} m (class 1), and the envelope keeps it`, () => {
      expect(roadSetback(w, 2)).toBeCloseTo(c2, 9);
      expect(roadSetback(w, 1)).toBeCloseTo(c1, 9);
      const ring = rectRing(0, 0, 30, 20);
      const edges: EdgeTag[] = [road('r', w), neighbour(), neighbour(), neighbour()];
      const input: EnvelopeInput = { ring, edges, type: 'residential', assumptions: DEFAULT_ASSUMPTIONS, site: EMPTY_SITE };
      const r2 = computeEnvelope(input, 'R2');
      const [, y0] = P.bbox(r2.bands[0].shape);
      expect(y0).toBeCloseTo(Math.max(c2, 1), 3);
    });
  }
});

describe('rule attribution (V1)', () => {
  it('per-rule areas add up to plot − envelope, less the known corner overlaps', () => {
    const ring = rectRing(0, 0, 40, 20);
    const edges: EdgeTag[] = [road('kh', 14.7, 'Khao San Road'), neighbour(), neighbour(), neighbour()];
    const input: EnvelopeInput = { ring, edges, type: 'residential', assumptions: DEFAULT_ASSUMPTIONS, site: EMPTY_SITE };
    const r2 = computeEnvelope(input, 'R2');
    const sum = r2.regions.reduce((s, r) => s + r.areaAlone, 0);
    const removed = 800 - r2.groundArea;
    // setback (1.47 m) and clearance (1 m) strips overlap in the two road-side corners
    expect(sum - removed).toBeCloseTo(2 * 1.47 * 1, 2);
    expect(r2.regions.map((r) => r.ruleId).sort()).toEqual(['bma50_setback', 'bma55_clearance']);
    const sb = r2.regions.find((r) => r.ruleId === 'bma50_setback')!;
    expect(sb.areaAlone).toBeCloseTo(40 * 1.47, 2);
  });
});

/** Independent re-derivation of each edge's required distance at height z (not the engine's code path). */
function required(e: EdgeTag, z: number, regime: RegimeId, input: EnvelopeInput): number {
  const reg = REGIMES[regime];
  let d = reg.clearance;
  if (e.kind === 'road') d = Math.max(d, roadSetback(e.width!, reg.cls));
  if (e.kind === 'neighbour') {
    if (needsRearWalkway(input.type)) d = Math.max(d, REAR_WALKWAY);
    if (e.openings === 'yes') {
      const brk = openingsBreak(input.assumptions.groundFloor + upperFloorHeight(input.type, input.assumptions));
      d = Math.max(d, openingsDistance(z > brk ? 3 : 1, 0));
    }
  }
  return d;
}

describe('reflex corners (R3): every slice point keeps each edge’s distance', () => {
  // L-shaped plot; reflex vertex at (12, 12); road on the south edge (8 m: class 2 setback 2 m)
  const ring: Pt[] = [
    [0, 0],
    [30, 0],
    [30, 12],
    [12, 12],
    [12, 30],
    [0, 30],
  ];
  const edges: EdgeTag[] = [road('s', 8), neighbour('auto'), neighbour('yes'), neighbour('yes'), neighbour('no'), neighbour('auto')];
  for (const type of ['residential', 'shop'] as const) {
    it(`${type}: sampled points of every band in every regime`, () => {
      const input: EnvelopeInput = { ring, edges, type, assumptions: DEFAULT_ASSUMPTIONS, site: EMPTY_SITE };
      const envs = computeEnvelopes(input);
      let checked = 0;
      for (const [rid, env] of Object.entries(envs) as [RegimeId, Envelope][]) {
        for (const band of env.bands) {
          const pts: Pt[] = [];
          for (const r of band.shape) for (const p of r) pts.push(p);
          const [x0, y0, x1, y1] = P.bbox(band.shape);
          for (let x = x0; x <= x1; x += 0.37) for (let y = y0; y <= y1; y += 0.37) if (P.pointInShape([x, y], band.shape)) pts.push([x, y]);
          for (const p of pts) {
            for (let i = 0; i < ring.length; i++) {
              const d = P.distPointSegment(p, ring[i], ring[(i + 1) % ring.length]);
              expect(d).toBeGreaterThanOrEqual(required(edges[i], band.z1, rid, input) - 0.02);
              checked++;
            }
          }
          // the reflex corner itself is cut round: the slice gets no closer to (12, 12) than the 'yes' distance
          const dCorner = Math.min(...pts.map((p) => P.dist(p, [12, 12])));
          expect(dCorner).toBeGreaterThanOrEqual(required(edges[2], band.z1, rid, input) - 0.02);
        }
      }
      expect(checked).toBeGreaterThan(10000);
    });
  }
});

describe('robustness', () => {
  it('a clockwise ring with matching tags gives the same envelope', () => {
    const inp = cornerInput();
    const n = inp.ring.length;
    const ring = inp.ring.slice().reverse();
    // reversed edge k = original edge n − 2 − k
    const edges = ring.map((_, k) => inp.edges[(n - 2 - k + n) % n]);
    const cw = computeEnvelope({ ...inp, ring, edges }, 'R2');
    expect(cw.groundArea).toBeCloseTo(computeEnvelope(inp, 'R2').groundArea, 3);
  });

  it('missing tags default to neighbour; degenerate rings give empty envelopes', () => {
    const ring = rectRing(0, 0, 10, 10);
    const e = computeEnvelope({ ring, edges: [], type: 'house', assumptions: DEFAULT_ASSUMPTIONS, site: EMPTY_SITE }, 'R2');
    expect(e.groundArea).toBeCloseTo(64, 1);
    const d = computeEnvelope({ ring: [[0, 0], [1, 1]], edges: [], type: 'house', assumptions: DEFAULT_ASSUMPTIONS, site: EMPTY_SITE }, 'R2');
    expect(d.bands).toEqual([]);
  });

  it('a plot narrower than twice the clearance has empty slices, not an error', () => {
    const ring = rectRing(0, 0, 40, 1.8);
    const e = computeEnvelope({ ring, edges: ring.map(() => neighbour()), type: 'residential', assumptions: DEFAULT_ASSUMPTIONS, site: EMPTY_SITE }, 'R2');
    expect(e.groundArea).toBe(0);
    expect(e.bands.length).toBeGreaterThan(0);
  });
});

describe('performance', () => {
  const time = (f: () => void, n = 30) => {
    for (let i = 0; i < 5; i++) f();
    const ts: number[] = [];
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      f();
      ts.push(performance.now() - t0);
    }
    ts.sort((a, b) => a - b);
    return ts[Math.floor(n / 2)];
  };
  it('computeEnvelopes: a few ms for 6–30 vertices without the 2:1', () => {
    const corner = time(() => computeEnvelopes(cornerInput()));
    // 30-vertex star-ish plot, a road on two edges, 'yes' openings elsewhere
    const ring: Pt[] = [];
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * 2 * Math.PI;
      const r = i % 2 ? 22 : 16;
      ring.push([r * Math.cos(a), r * Math.sin(a)]);
    }
    const edges = ring.map((_, i) => (i < 2 ? road('r', 12) : neighbour(i % 3 ? 'auto' : 'yes')));
    const star = time(() => computeEnvelopes({ ring, edges, type: 'residential', assumptions: DEFAULT_ASSUMPTIONS, site: EMPTY_SITE }));
    const soi3 = time(() => computeEnvelopes(cornerInput('residential', 3)));
    console.log(`computeEnvelopes median: corner ${corner.toFixed(2)} ms, 30-vertex ${star.toFixed(2)} ms, corner + 2:1 (soi 3 m) ${soi3.toFixed(2)} ms`);
    expect(corner).toBeLessThan(25);
    expect(star).toBeLessThan(50);
  });
});
