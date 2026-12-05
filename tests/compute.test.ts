/**
 * compute(): the single entry point, State → Result. Full pipeline on the presets, hotel, memoisation,
 * edge alignment and robustness (never throws).
 */
import { describe, expect, it } from 'vitest';
import type { BuildingType, EdgeTag, LonLat, State } from '../src/types';
import { compute, computeUncached, alignEdges } from '../src/engine/compute';
import { ringToLocal } from '../src/geo/project';
import { DEFAULT_ASSUMPTIONS } from '../src/types';
import { CORNER_EDGES, CORNER_RING, EMPTY_SITE, HAS_REAL_SITE, VACANT_EDGES, VACANT_RING, realSite, state } from './_designFixtures';

describe('compute on the corner preset', () => {
  it('residential: valid plot, R1–R3 envelopes, capacity 1,000 m² (use cap), ≥ 2 passing designs', () => {
    const res = computeUncached(state(CORNER_RING, CORNER_EDGES, 'residential'), EMPTY_SITE);
    expect(res.plot.valid).toBe(true);
    expect(res.plot.area).toBeCloseTo(588.1, 0);
    expect(res.permitted).toBe(true);
    expect(Object.keys(res.envelopes).sort()).toEqual(['R1', 'R2', 'R3']);
    expect(res.capacity!.maxGfa).toBeCloseTo(1000, 0);
    expect(res.capacity!.bindingId).toBe('usecap');
    expect(res.designs.filter((d) => d.pass).length).toBeGreaterThanOrEqual(2);
    expect(res.designs.map((d) => d.design.id)).toEqual(['A', 'A_low', 'B', 'C', 'D']);
    expect(res.rules.length).toBeGreaterThan(0);
    expect(res.mainRegime).toBe(res.designs.find((d) => d.pass)!.design.regime);
    expect(res.ms).toBeLessThan(2000);
  });

  for (const type of ['shop', 'office', 'house'] as BuildingType[]) {
    it(`${type}: ≥ 2 passing designs, no failing rows`, () => {
      const res = computeUncached(state(CORNER_RING, CORNER_EDGES, type), EMPTY_SITE);
      expect(res.designs.filter((d) => d.pass).length).toBeGreaterThanOrEqual(2);
      for (const d of res.designs) if (d.design.status === 'ok') expect(d.pass).toBe(true);
    });
  }

  it('hotel: not permitted, with the ordinance reason; R2/R3 envelopes for context; no designs', () => {
    const res = computeUncached(state(CORNER_RING, CORNER_EDGES, 'hotel'), EMPTY_SITE);
    expect(res.permitted).toBe(false);
    expect(res.notPermittedReason).toMatch(/5\(4\)/);
    expect(res.designs).toEqual([]);
    expect(res.envelopes.R2).toBeDefined();
    expect(res.envelopes.R3).toBeDefined();
    expect(res.envelopes.R2!.groundArea).toBeGreaterThan(300);
  });

  it('ศ.2 changes FAR / OSR but the residential cap still binds', () => {
    const res = computeUncached(state(CORNER_RING, CORNER_EDGES, 'residential', 'S2'), EMPTY_SITE);
    expect(res.capacity!.maxGfa).toBeCloseTo(1000, 0);
    expect(res.designs.filter((d) => d.pass).length).toBeGreaterThanOrEqual(2);
  });

  it('a CW ring gives the same designs as the CCW ring (edges re-aligned)', () => {
    const cw = CORNER_RING.slice().reverse();
    // reversed: edge k of the CW ring is old edge (n − 2 − k) run backwards
    const n = CORNER_RING.length;
    const edges = cw.map((_, k) => CORNER_EDGES[(((n - 2 - k) % n) + n) % n]);
    const a = computeUncached(state(CORNER_RING, CORNER_EDGES, 'residential'), EMPTY_SITE);
    const b = computeUncached(state(cw, edges, 'residential'), EMPTY_SITE);
    expect(b.designs.map((d) => Math.round(d.design.metrics.gfa))).toEqual(a.designs.map((d) => Math.round(d.design.metrics.gfa)));
  });
});

describe('compute on the vacant lot (landlocked)', () => {
  it('residential passes at ≤ 3 storeys and warns about the frontage; shop is infeasible', () => {
    const res = computeUncached(state(VACANT_RING, VACANT_EDGES, 'residential'), EMPTY_SITE);
    expect(res.designs.filter((d) => d.pass).length).toBeGreaterThanOrEqual(2);
    expect(res.warnings.join(' ')).toMatch(/public road/);
    const shop = computeUncached(state(VACANT_RING, VACANT_EDGES, 'shop'), EMPTY_SITE);
    expect(shop.designs.every((d) => d.design.status === 'infeasible' && !d.pass)).toBe(true);
    expect(shop.warnings.join(' ')).toMatch(/No design fits/);
  });
});

describe('memoisation and robustness', () => {
  it('returns the same Result object for the same input objects', () => {
    const s = state(CORNER_RING, CORNER_EDGES, 'residential');
    const a = compute(s, EMPTY_SITE);
    const b = compute({ ...s }, EMPTY_SITE); // same field identities
    expect(b).toBe(a);
    const c = compute({ ...s, type: 'shop' }, EMPTY_SITE);
    expect(c).not.toBe(a);
  });

  it('never throws on garbage: NaN coordinates, wrong edge count, duplicates, empty', () => {
    const bad: State[] = [
      state([[NaN, NaN], [1, 1], [2, 2]] as LonLat[], [], 'residential'),
      state(CORNER_RING, CORNER_EDGES.slice(0, 2), 'residential'),
      state([...CORNER_RING, CORNER_RING[0]], CORNER_EDGES, 'shop'),
      state([CORNER_RING[0], CORNER_RING[0], CORNER_RING[1], CORNER_RING[1], CORNER_RING[2], CORNER_RING[3]], [], 'office'),
      state([], [], 'house'),
      state(CORNER_RING, CORNER_EDGES.map((e) => ({ ...e, width: undefined })), 'residential'),
      state(CORNER_RING, CORNER_EDGES.map((e) => ({ ...e, width: -5 })), 'shop'),
      state(CORNER_RING, CORNER_EDGES, 'residential', 'S1', { groundFloor: 20 }),
      state(CORNER_RING, CORNER_EDGES, 'residential', 'S1', { targetGfa: 1 }),
      state(CORNER_RING, CORNER_EDGES, 'residential', 'S1', { efficiency: 0 }),
      state(CORNER_RING, CORNER_EDGES, 'residential', 'S1', { flatMix: [] }),
      state(CORNER_RING, CORNER_EDGES, 'residential', 'S1', { flatMix: [{ id: 'two', label: '2-bed', size: 5000, share: 1 }] }),
    ];
    for (const s of bad) {
      const res = computeUncached(s, EMPTY_SITE);
      expect(res).toBeDefined();
      for (const d of res.designs) {
        if (d.design.status === 'ok') expect(d.pass).toBe(true);
        else expect(d.design.reason).toBeTruthy();
      }
    }
  });

  it('a closing duplicate vertex is dropped and the edges still line up', () => {
    const closed = [...CORNER_RING, CORNER_RING[0]];
    const res = computeUncached(state(closed, [...CORNER_EDGES, CORNER_EDGES[0]], 'residential'), EMPTY_SITE);
    expect(res.plot.ring.length).toBe(6);
    expect(res.designs.filter((d) => d.pass).length).toBeGreaterThanOrEqual(2);
  });

  it('alignEdges matches edges by their end points', () => {
    const ring = ringToLocal(CORNER_RING);
    const tags = alignEdges(CORNER_RING, CORNER_EDGES, ring.slice().reverse());
    // reversed ring edge 0 runs from old vertex 5 to old vertex 4 = old edge 4 (soi)
    expect((tags[0] as EdgeTag).roadId).toBe('soi-damnoen-klang-nuea');
    expect((tags[2] as EdgeTag).roadId).toBe('khaosan');
    expect((tags[1] as EdgeTag).kind).toBe('neighbour');
  });
});

describe.runIf(HAS_REAL_SITE)('compute with the real site data (pipeline output)', () => {
  it('both presets, every permitted type: designs pass or are infeasible with a reason; corner gives ≥ 2 passing', () => {
    const { site, presets } = realSite();
    for (const p of presets) {
      for (const type of ['residential', 'house', 'shop', 'office'] as BuildingType[]) {
        const res = computeUncached({ plot: p.ring, edges: p.edges, type, zone: 'S1', assumptions: DEFAULT_ASSUMPTIONS }, site);
        expect(res.plot.valid).toBe(true);
        for (const d of res.designs) {
          if (d.design.status === 'ok') expect(d.checks.filter((c) => c.status === 'fail').map((c) => `${p.id} ${type} ${d.design.id} ${c.id} ${c.measured}`)).toEqual([]);
          else expect(d.design.reason).toBeTruthy();
        }
        if (p.id === 'corner') expect(res.designs.filter((d) => d.pass).length).toBeGreaterThanOrEqual(2);
        expect(res.ms).toBeLessThan(1500);
      }
    }
  });
});
