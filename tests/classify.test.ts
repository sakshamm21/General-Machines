import { describe, expect, it } from 'vitest';
import { classifyEdges } from '../src/site/classifyEdges';
import type { Pt, SiteContext } from '../src/types';
import { rectRing } from './engineFixtures';

/** A 10 m road along y = 0 and a 6 m canal along x = 100. */
const site: SiteContext = {
  roads: [{ id: 'main', name: 'Main Road', width: 10, widthSource: 'polygon', lines: [[[-50, 0], [0, 0], [60, 0]]] }],
  canals: [{ id: 'khlong', name: 'Khlong Test', width: 6, lines: [[[100, -50], [100, 50]]] }],
  zone: null,
};

describe('classifyEdges (architecture §4, R2)', () => {
  it('the edge facing the road is a road edge with its name, width and source', () => {
    const tags = classifyEdges(rectRing(0, 6, 20, 26), site);
    expect(tags[0]).toEqual({
      kind: 'road',
      roadId: 'main',
      name: 'Main Road',
      width: 10,
      widthSource: 'polygon',
      openings: 'auto',
      auto: true,
    });
    expect(tags.slice(1).every((t) => t.kind === 'neighbour' && t.auto && t.openings === 'auto')).toBe(true);
  });

  it('a rear edge parallel to the road and within reach is NOT a road edge (faces away)', () => {
    // 2 m deep plot: its north edge (y = 7.5) is within w/2 + 3 = 8 m of the centreline but faces north
    const tags = classifyEdges(rectRing(0, 5.5, 20, 7.5), site);
    expect(tags[0].kind).toBe('road');
    expect(tags[2].kind).toBe('neighbour');
  });

  it('a plot on the other side of the road: its north edge faces the road', () => {
    const tags = classifyEdges(rectRing(0, -26, 20, -6), site);
    expect(tags.map((t) => t.kind)).toEqual(['neighbour', 'neighbour', 'road', 'neighbour']);
  });

  it('too far (> w/2 + 3 m) or not parallel (≥ 30°) → neighbour', () => {
    expect(classifyEdges(rectRing(0, 8.5, 20, 28), site)[0].kind).toBe('neighbour');
    const rot = (deg: number): Pt[] => {
      const a = (deg * Math.PI) / 180;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const base: Pt[] = [[-10, 0], [10, 0], [10, 20], [-10, 20]];
      return base.map(([x, y]) => [10 + x * c - y * s, 7 + x * s + y * c] as Pt);
    };
    expect(classifyEdges(rot(20), site)[0].kind).toBe('road');
    expect(classifyEdges(rot(35), site)[0].kind).toBe('neighbour');
  });

  it('an inner edge whose link to the road crosses the plot is a neighbour', () => {
    // a C shape open to the east: the top arm's lower edge (y = 7.5) faces the road but the bottom arm is in the way
    const c: Pt[] = [[0, 5.5], [20, 5.5], [20, 6.5], [5, 6.5], [5, 7.5], [20, 7.5], [20, 12], [0, 12]];
    const tags = classifyEdges(c, site);
    expect(tags[0].kind).toBe('road');
    expect(tags[4].kind).toBe('neighbour');
    expect(tags[2].kind).toBe('neighbour'); // faces north, away from the road
  });

  it('canal edges are tagged canal', () => {
    const tags = classifyEdges(rectRing(80, 10, 96, 30), site);
    expect(tags[1]).toMatchObject({ kind: 'canal', roadId: 'khlong', name: 'Khlong Test', width: 6 });
  });

  it('the nearest qualifying road wins', () => {
    const two: SiteContext = {
      ...site,
      roads: [...site.roads, { id: 'soi', name: 'Soi', width: 4, widthSource: 'gap_p25', lines: [[[-50, 5], [60, 5]]] }],
    };
    expect(classifyEdges(rectRing(0, 7, 20, 27), two)[0].roadId).toBe('soi');
  });

  it('a clockwise ring keeps the caller’s edge order', () => {
    const ccw = rectRing(0, 6, 20, 26);
    const cw = [ccw[0], ccw[3], ccw[2], ccw[1]];
    // cw edges: 0: (0,6)→(0,26) west, 1: north, 2: east, 3: (20,6)→(0,6) south
    const tags = classifyEdges(cw, site);
    expect(tags.map((t) => t.kind)).toEqual(['neighbour', 'neighbour', 'neighbour', 'road']);
  });

  it('an empty site tags everything neighbour', () => {
    expect(classifyEdges(rectRing(0, 0, 10, 10), { roads: [], canals: [], zone: null }).every((t) => t.kind === 'neighbour')).toBe(true);
  });
});
