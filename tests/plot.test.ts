import { describe, expect, it } from 'vitest';
import { analysePlot, frontageIssues } from '../src/engine/plot';
import { toLonLat } from '../src/geo/project';
import type { LonLat, Pt, SiteContext } from '../src/types';
import { CORNER_LL, EMPTY_SITE, VACANT_LL, neighbour, rectRing, road, within } from './engineFixtures';

const ll = (r: Pt[]): LonLat[] => r.map((p) => toLonLat(p));

describe('analysePlot', () => {
  it('corner preset: 588.1 m², 103.3 m, Thai units, valid', () => {
    const p = analysePlot(CORNER_LL, EMPTY_SITE);
    expect(within(p.area, 588.1)).toBe(true);
    expect(within(p.perimeter, 103.3)).toBe(true);
    expect(p.thaiUnits).toMatch(/^0 rai 1 ngan 4[67]\.\d sq wah$/);
    expect(p.valid).toBe(true);
    expect(p.issues).toEqual([]);
    expect(p.ring).toHaveLength(6);
  });

  it('vacant lot: 2,022.9 m², 199.1 m', () => {
    const p = analysePlot(VACANT_LL, EMPTY_SITE);
    expect(within(p.area, 2022.9)).toBe(true);
    expect(within(p.perimeter, 199.1)).toBe(true);
    expect(p.thaiUnits.startsWith('1 rai 1 ngan')).toBe(true);
  });

  it('normalises winding and a repeated closing point', () => {
    const cw = [...CORNER_LL].reverse();
    const p = analysePlot([...cw, cw[0]], EMPTY_SITE);
    expect(p.ring).toHaveLength(6);
    expect(p.valid).toBe(true);
    let a = 0;
    for (let i = 0; i < p.ring.length; i++) {
      const [x1, y1] = p.ring[i];
      const [x2, y2] = p.ring[(i + 1) % p.ring.length];
      a += x1 * y2 - x2 * y1;
    }
    expect(a).toBeGreaterThan(0);
  });

  it('errors: < 3 vertices, self-intersecting, < 50 m²', () => {
    expect(analysePlot(CORNER_LL.slice(0, 2), EMPTY_SITE).valid).toBe(false);
    const bow = ll([[0, 0], [20, 20], [20, 0], [0, 20]]);
    const b = analysePlot(bow, EMPTY_SITE);
    expect(b.valid).toBe(false);
    expect(b.issues[0].message).toMatch(/crosses itself/);
    const tiny = analysePlot(ll(rectRing(0, 0, 5, 5)), EMPTY_SITE);
    expect(tiny.valid).toBe(false);
    expect(tiny.issues[0].level).toBe('error');
  });

  it('warns outside sub-area 1 and over a road corridor', () => {
    const site: SiteContext = {
      roads: [{ id: 'r', name: 'Test Road', width: 10, widthSource: 'manual', lines: [[[-50, 0], [50, 0]]] }],
      canals: [],
      zone: rectRing(-100, -100, 10, 100),
    };
    const p = analysePlot(ll(rectRing(0, 2, 20, 22)), site);
    expect(p.valid).toBe(true);
    const msgs = p.issues.map((i) => i.message).join(' | ');
    expect(msgs).toMatch(/Part of the plot is outside/);
    expect(msgs).toMatch(/reaches more than 1.5 m into Test Road .*about 30/);
    // touching the road line is fine
    const ok = analysePlot(ll(rectRing(-20, 5, 0, 25)), site);
    expect(ok.issues).toEqual([]);
  });

  it('flags thin plots (info, still valid)', () => {
    const p = analysePlot(ll(rectRing(0, 0, 40, 1.8)), EMPTY_SITE);
    expect(p.valid).toBe(true);
    expect(p.issues.some((i) => i.level === 'info' && /2 m wide/.test(i.message))).toBe(true);
    const q = analysePlot(ll(rectRing(0, 0, 60, 3)), EMPTY_SITE);
    expect(q.issues.some((i) => i.level === 'info' && /thin/.test(i.message))).toBe(true);
  });
});

describe('frontageIssues', () => {
  it('no road side → BMA 52(6)/53 warning', () => {
    const w = frontageIssues([neighbour(), neighbour(), neighbour()]);
    expect(w).toHaveLength(1);
    expect(w[0].message).toMatch(/52\(6\)/);
  });
  it('road without a width → warning; a normal road side → nothing', () => {
    expect(frontageIssues([road('a', 10), neighbour(), neighbour()])).toEqual([]);
    const noW = frontageIssues([{ kind: 'road', roadId: 'custom', openings: 'auto', auto: false }, neighbour(), neighbour()]);
    expect(noW.some((i) => /no width/.test(i.message))).toBe(true);
  });
});
