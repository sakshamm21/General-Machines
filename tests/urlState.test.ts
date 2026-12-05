/**
 * Inputs in the link (v2, G7): a round trip keeps every input; malformed links never crash and never
 * smuggle in values outside the ranges the settings allow.
 */
import { describe, expect, it } from 'vitest';
import { decodeState, encodeState } from '../src/state/urlState';
import { DEFAULT_ASSUMPTIONS, type State } from '../src/types';
import { CORNER_EDGES, CORNER_RING } from './_designFixtures';

const base: State = { plot: CORNER_RING, edges: CORNER_EDGES, type: 'residential', zone: 'S1', assumptions: DEFAULT_ASSUMPTIONS };

describe('link state', () => {
  it('round-trips plot, sides, type, zone and settings', () => {
    const s: State = {
      ...base,
      type: 'shop',
      zone: 'S2',
      edges: CORNER_EDGES.map((e, i) => (i === 2 ? { ...e, width: 12.5, widthSource: 'user', auto: false } : e)),
      assumptions: {
        ...DEFAULT_ASSUMPTIONS,
        groundFloor: 4,
        efficiency: 0.8,
        targetGfa: 900,
        flatMix: DEFAULT_ASSUMPTIONS.flatMix.map((m) => (m.id === 'two' ? { ...m, size: 62 } : m)),
      },
    };
    const back = decodeState(`#${encodeState(s)}`)!;
    expect(back.type).toBe('shop');
    expect(back.zone).toBe('S2');
    expect(back.plot).toHaveLength(CORNER_RING.length);
    back.plot.forEach((p, i) => {
      expect(p[0]).toBeCloseTo(CORNER_RING[i][0], 7);
      expect(p[1]).toBeCloseTo(CORNER_RING[i][1], 7);
    });
    expect(back.edges[2]).toMatchObject({ kind: CORNER_EDGES[2].kind, width: 12.5, widthSource: 'user', auto: false });
    expect(back.edges.map((e) => e.kind)).toEqual(CORNER_EDGES.map((e) => e.kind));
    expect(back.assumptions).toMatchObject({ groundFloor: 4, efficiency: 0.8, targetGfa: 900 });
    expect(back.assumptions.flatMix.find((m) => m.id === 'two')?.size).toBe(62);
  });

  it('keeps the default link short: unchanged settings are left out', () => {
    expect(encodeState(base).length).toBeLessThan(1200);
  });

  it('returns null for missing or broken state', () => {
    for (const h of ['', '#', '#s=', '#s=!!!', '#s=bm90IGpzb24', '#x=abc', `#s=${btoa('{"p":[[1,2]]}')}`]) expect(decodeState(h)).toBeNull();
  });

  it('clamps or drops out-of-range values instead of trusting them', () => {
    const evil = {
      v: 2,
      p: [[100.4968, 13.7583], [100.497, 13.7583], [100.497, 13.7585]],
      e: [{ k: 'road', w: -5, ws: 'hacked' }, { k: 'lava' }, null],
      t: 'casino',
      z: 'S9',
      a: { groundFloor: 99, efficiency: 7, targetGfa: -1, roof: 'dome', flatMix: [{ id: 'two', size: 1e9, share: 4 }] },
    };
    const raw = btoa(JSON.stringify(evil)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const s = decodeState(`#s=${raw}`)!;
    expect(s.type).toBe('residential');
    expect(s.zone).toBe('S1');
    expect(s.edges[0].width).toBeUndefined();
    expect(s.edges[0].widthSource).toBeUndefined();
    expect(s.edges[1].kind).toBe('neighbour');
    expect(s.assumptions.groundFloor).toBe(DEFAULT_ASSUMPTIONS.groundFloor);
    expect(s.assumptions.efficiency).toBe(DEFAULT_ASSUMPTIONS.efficiency);
    expect(s.assumptions.roof).toBe('flat');
    expect(s.assumptions.flatMix.find((m) => m.id === 'two')?.size).toBe(55);
  });
});
