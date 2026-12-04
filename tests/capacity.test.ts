import { describe, expect, it } from 'vitest';
import { computeEnvelopes, type EnvelopeInput } from '../src/engine/envelope';
import {
  computeCapacity,
  openSpaceLimit,
  perStorey,
  storeyPlan,
  wideFrontage,
} from '../src/engine/capacity';
import { buildRuleRows } from '../src/engine/rulesList';
import { analysePlot } from '../src/engine/plot';
import type { EdgeTag } from '../src/types';
import { DEFAULT_ASSUMPTIONS } from '../src/types';
import { CORNER_LL, EMPTY_SITE, cornerInput, neighbour, rectRing, road, vacantInput, within } from './engineFixtures';

const cap = (input: EnvelopeInput, zone: 'S1' | 'S2' = 'S1') => computeCapacity(input, zone, computeEnvelopes(input));
const row = (c: ReturnType<typeof cap>, id: string) => c.rows.find((r) => r.id === id)!;

describe('corner site, residential (§14a)', () => {
  const input = cornerInput();
  const c = cap(input);

  it('FAR 1,764.3; envelope at 4 storeys 1,546.8; use cap 1,000 binds', () => {
    expect(within(row(c, 'far').gfa!, 1764.3)).toBe(true);
    expect(within(row(c, 'envelope').gfa!, 1546.8)).toBe(true);
    expect(row(c, 'envelope').note).toContain('4 storeys');
    expect(row(c, 'usecap').gfa).toBe(1000);
    expect(c.bindingId).toBe('usecap');
    expect(row(c, 'usecap').binding).toBe(true);
    expect(c.maxGfa).toBeCloseTo(1000, 6);
    expect(c.bestFloors).toBe(3); // the fewest storeys that reach the cap
  });

  it('open space: F ≤ 411.7 m² (BMA 52 30 % binds before the OSR at 4 storeys)', () => {
    const A = Math.abs(analysePlot(CORNER_LL, EMPTY_SITE).area);
    const os = openSpaceLimit('residential', 'S1', A, 4);
    expect(within(os.fMax, 411.7)).toBe(true);
    expect(os.fBma).toBeLessThan(os.fOsr);
  });

  it('storey plan: 4 residential storeys at the defaults (13.5 m + 1 m parapet)', () => {
    const p = storeyPlan('residential', DEFAULT_ASSUMPTIONS);
    expect(p.maxN).toBe(4);
    expect(p.roofDeck(4)).toBeCloseTo(12.5, 9);
    expect(p.height(4)).toBeCloseTo(13.5, 9);
    expect(storeyPlan('shop', DEFAULT_ASSUMPTIONS).maxN).toBe(4);
  });

  it('low-rise variant (V7): 3.0 m ground floor → 3 storeys at 10.0 m use class 1 (R1)', () => {
    const low = cornerInput('residential', 5, { ...DEFAULT_ASSUMPTIONS, groundFloor: 3.0 });
    const ps = perStorey(low, 'S1', computeEnvelopes(low));
    expect(ps[2].height).toBeCloseTo(10, 9);
    expect(ps[2].regime).toBe('R1');
    expect(ps[2].total).toBeCloseTo(1000, 6);
    // at the default 3.5 m ground floor, 3 storeys are 10.5 m: class 2
    expect(perStorey(input, 'S1', computeEnvelopes(input))[2].regime).toBe('R2');
  });
});

describe('other types on the corner site', () => {
  it('shop: use cap 1,000 binds; 15 m cliff note (4 storeys = 15.3 m → 2 m clearance)', () => {
    const c = cap(cornerInput('shop'));
    expect(c.bindingId).toBe('usecap');
    expect(c.maxGfa).toBe(1000);
    expect(c.note).toMatch(/15 m cliff/);
  });
  it('office: 300 m² (ordinance 5(12)) binds at 1 storey', () => {
    const c = cap(cornerInput('office'));
    expect(c.maxGfa).toBe(300);
    expect(c.bindingId).toBe('usecap');
    expect(c.bestFloors).toBe(1);
    expect(row(c, 'usecap').clause).toBe('Ord. 2530 cl. 5(12)');
  });
  it('house: no FAR, no cap; the envelope binds', () => {
    const c = cap(cornerInput('house'));
    expect(row(c, 'far').gfa).toBeNull();
    expect(row(c, 'usecap').gfa).toBeNull();
    expect(c.bindingId).toBe('envelope');
    expect(within(c.maxGfa, 1546.8)).toBe(true);
  });
  it('hotel: not permitted', () => {
    const c = cap(cornerInput('hotel'));
    expect(c.maxGfa).toBe(0);
    expect(c.bindingId).toBe('usecap');
    expect(c.note).toMatch(/5\(4\)/);
  });
});

describe('vacant lot (§14b)', () => {
  it('auto openings: 4 storeys = 7,312.8; all "yes": 6,213.4; use cap 1,000 binds', () => {
    const auto = vacantInput('auto');
    const pa = perStorey(auto, 'S1', computeEnvelopes(auto));
    expect(pa[3].regime).toBe('R2');
    expect(within(pa[3].env, 7312.8)).toBe(true);
    const yes = vacantInput('yes');
    const py = perStorey(yes, 'S1', computeEnvelopes(yes));
    expect(within(py[3].env, 6213.4)).toBe(true);
    const c = cap(auto);
    expect(within(row(c, 'far').gfa!, 6069)).toBe(true);
    expect(c.bindingId).toBe('usecap');
    expect(c.maxGfa).toBe(1000);
    // open space: max(30 % × A, 10 % × 1,000) = 607 → F ≤ 1,416
    expect(within(openSpaceLimit('residential', 'S1', 2022.9, 4).fMax, 1416)).toBe(true);
  });
});

describe('ศ.2 shop cap (plan 32(12), 36(3))', () => {
  const ring = rectRing(0, 0, 20, 30);
  const mk = (w: number, frontage: 'long' | 'short'): EnvelopeInput => {
    if (frontage === 'long') {
      const edges: EdgeTag[] = [road('wide', w), neighbour(), neighbour(), neighbour()];
      return { ring, edges, type: 'shop', assumptions: DEFAULT_ASSUMPTIONS, site: EMPTY_SITE };
    }
    const r = rectRing(0, 0, 12, 40);
    const edges: EdgeTag[] = [road('wide', w), neighbour(), neighbour(), neighbour()];
    return { ring: r, edges, type: 'shop', assumptions: DEFAULT_ASSUMPTIONS, site: EMPTY_SITE };
  };
  it('2,000 m² with ≥ 16 m frontage on a ≥ 16 m road', () => {
    const input = mk(20, 'long');
    expect(wideFrontage(input)).toBe(true);
    expect(row(cap(input, 'S2'), 'usecap').gfa).toBe(2000);
    expect(row(cap(input, 'S1'), 'usecap').gfa).toBe(1000);
  });
  it('1,000 m² without it (road < 16 m, or frontage < 16 m)', () => {
    expect(row(cap(mk(14.7, 'long'), 'S2'), 'usecap').gfa).toBe(1000);
    expect(wideFrontage(mk(20, 'short'))).toBe(false);
    expect(row(cap(mk(20, 'short'), 'S2'), 'usecap').gfa).toBe(1000);
  });
  it('ศ.2 changes FAR to 4 : 1 and OSR to 7.5 %', () => {
    const c = cap(cornerInput(), 'S2');
    expect(within(row(c, 'far').gfa!, 4 * 588.1)).toBe(true);
    const os = openSpaceLimit('shop', 'S2', 800, 4);
    expect(os.fOsr).toBeCloseTo(800 / 1.3, 6);
  });
});

describe('coupled open space (R6)', () => {
  it('800 m² condo: open space max(240, 10 % of GFA) → footprint ≤ 560', () => {
    const os = openSpaceLimit('residential', 'S1', 800, 4);
    expect(os.fMax).toBeCloseTo(560, 6);
  });
  it('shop: the OSR binds before the 10 % land rule as floors increase', () => {
    const os = openSpaceLimit('shop', 'S1', 1000, 4);
    expect(os.fBma).toBeCloseTo(900, 6);
    expect(os.fOsr).toBeCloseTo(1000 / 1.4, 6);
    expect(os.fMax).toBeCloseTo(1000 / 1.4, 6);
    expect(os.gfa).toBeCloseTo((4 * 1000) / 1.4, 6);
  });
  it('house: no OSR', () => {
    expect(openSpaceLimit('house', 'S1', 500, 4).fOsr).toBe(Infinity);
  });
});

describe('rules list', () => {
  it('lists the rules with clauses, costs and the binding flag', () => {
    const input = cornerInput();
    const envs = computeEnvelopes(input);
    const c = computeCapacity(input, 'S1', envs);
    const rows = buildRuleRows(input, 'S1', envs, c, analysePlot(CORNER_LL, EMPTY_SITE));
    const ids = rows.map((r) => r.id);
    for (const id of ['far', 'osr', 'planted', 'usecap', 'hotel', 'rowhouse', 'height', '2to1', 'openings', 'clearance', 'openspace52', 'large', 'parking'])
      expect(ids).toContain(id);
    expect(rows.filter((r) => r.id.startsWith('setback:'))).toHaveLength(3);
    expect(rows.find((r) => r.id === 'setback:khaosan')!.value).toContain('1.47 m');
    expect(rows.find((r) => r.id === 'setback:soi')!.value).toContain('6 m from the centreline');
    expect(rows.find((r) => r.id === 'setback:khaosan')!.costM2!).toBeGreaterThan(40);
    expect(rows.filter((r) => r.id.startsWith('splay:'))).toHaveLength(1);
    expect(rows.find((r) => r.binding)!.id).toBe('usecap');
    expect(rows.every((r) => r.clause.length > 0)).toBe(true);
    // shop adds the rear walkway
    const s = cornerInput('shop');
    const se = computeEnvelopes(s);
    const sr = buildRuleRows(s, 'S1', se, computeCapacity(s, 'S1', se), analysePlot(CORNER_LL, EMPTY_SITE));
    expect(sr.find((r) => r.id === 'rear')!.costM2!).toBeGreaterThan(30);
  });
  it('hotel: the ban row binds; no geometry rows', () => {
    const h = cornerInput('hotel');
    const he = computeEnvelopes(h);
    const rows = buildRuleRows(h, 'S1', he, computeCapacity(h, 'S1', he), analysePlot(CORNER_LL, EMPTY_SITE));
    expect(rows.find((r) => r.id === 'hotel')!.binding).toBe(true);
    expect(rows.some((r) => r.id.startsWith('setback:'))).toBe(false);
  });
});
