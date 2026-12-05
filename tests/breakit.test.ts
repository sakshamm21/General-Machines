/**
 * Break-it pass (v2): inputs a reviewer might throw at the tool. For every case the engine must not throw,
 * must not show NaN or Infinity, and every design it calls feasible must pass the independent checker
 * (infeasible ones carry a reason). Cases that the tool should refuse must say why.
 */
import { describe, expect, it } from 'vitest';
import type { Assumptions, BuildingType, EdgeTag, LonLat, Result, State } from '../src/types';
import { DEFAULT_ASSUMPTIONS, DEFAULT_FLAT_MIX } from '../src/types';
import { computeUncached } from '../src/engine/compute';
import { toLonLat } from '../src/geo/project';
import { decodeState, encodeState } from '../src/state/urlState';
import { CORNER_EDGES, CORNER_RING, EMPTY_SITE, HAS_REAL_SITE, realSite, state } from './_designFixtures';

const site = HAS_REAL_SITE ? realSite().site : EMPTY_SITE;
const TYPES: BuildingType[] = ['residential', 'house', 'shop', 'office', 'hotel'];
const nb = (): EdgeTag => ({ kind: 'neighbour', openings: 'auto', auto: false });
const road = (w: number | undefined, name = 'Test road'): EdgeTag => ({ kind: 'road', roadId: 'custom', name, width: w, openings: 'auto', auto: false });

/** Local metres → a lon/lat ring around the corner site. */
const ll = (pts: [number, number][], dx = 0, dy = 0): LonLat[] => pts.map(([x, y]) => toLonLat([x + dx, y + dy]));
const rect = (w: number, h: number, dx = 0, dy = 0) => ll([[0, 0], [w, 0], [w, h], [0, h]], dx, dy);

/** Every number reachable from the result is finite (null / undefined allowed). */
function finiteEverywhere(r: Result): string[] {
  const bad: string[] = [];
  const walk = (v: unknown, path: string) => {
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) bad.push(`${path}=${v}`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    else if (typeof v === 'string' && /\bNaN\b|Infinity|undefined/.test(v)) bad.push(`${path}="${v.slice(0, 80)}"`);
  };
  walk({ plot: r.plot, capacity: r.capacity, rules: r.rules, designs: r.designs.map((d) => ({ m: d.design.metrics, s: d.design.summary, n: d.design.notes, c: d.checks })), warnings: r.warnings }, 'r');
  return bad;
}

function sound(s: State, label: string): Result {
  let r: Result | undefined;
  expect(() => (r = computeUncached(s, site)), label).not.toThrow();
  const res = r!;
  expect(finiteEverywhere(res), label).toEqual([]);
  for (const d of res.designs) {
    if (d.design.status === 'ok') {
      const fails = d.checks.filter((c) => c.status === 'fail').map((c) => `${d.design.id} ${c.id}: ${c.measured} vs ${c.limit}`);
      expect(fails, label).toEqual([]);
    } else expect(d.design.reason, `${label} ${d.design.id}`).toBeTruthy();
  }
  return res;
}

const withA = (a: Partial<Assumptions>, type: BuildingType = 'residential') => state(CORNER_RING, CORNER_EDGES, type, 'S1', a);

describe('break-it: plots', () => {
  it('a bow-tie (self-crossing) plot is refused with a reason', () => {
    const r = sound(state(ll([[0, 0], [30, 30], [30, 0], [0, 30]]), [nb(), nb(), nb(), nb()], 'residential'), 'bowtie');
    expect(r.plot.valid).toBe(false);
    expect(r.plot.issues[0].message).toMatch(/crosses itself/);
  });

  it('two points, a line (zero area) and a 5 × 5 m plot are refused', () => {
    for (const [lbl, p] of [
      ['two points', ll([[0, 0], [10, 0]])],
      ['collinear', ll([[0, 0], [10, 0], [20, 0]])],
      ['tiny', rect(5, 5)],
    ] as const) {
      const r = sound(state(p, p.map(nb), 'residential'), lbl);
      expect(r.plot.valid, lbl).toBe(false);
      expect(r.plot.issues.length, lbl).toBeGreaterThan(0);
    }
  });

  it('duplicate corners and a closing point repeated are tolerated', () => {
    const p = rect(20, 30);
    const dup: LonLat[] = [p[0], p[0], p[1], p[2], p[2], p[3], p[0]];
    sound(state(dup, dup.map(() => nb()), 'residential'), 'duplicates');
  });

  it('a 1 × 60 m sliver: valid but nothing fits, every design says why', () => {
    const r = sound(state(rect(1.5, 60), [road(10), nb(), nb(), nb()], 'residential'), 'sliver');
    expect(r.designs.every((d) => d.design.status !== 'ok')).toBe(true);
  });

  it('a 220 × 220 m plot (4.8 ha) is designed in bounded time; an outline round whole blocks is refused', () => {
    const t0 = performance.now();
    sound(state(rect(220, 220), [road(20), nb(), nb(), nb()], 'residential'), 'large plot');
    expect(performance.now() - t0).toBeLessThan(15000);
    const r = sound(state(rect(400, 400), [road(20), nb(), nb(), nb()], 'residential'), 'huge');
    expect(r.plot.valid).toBe(false);
    expect(r.plot.issues[0].message).toMatch(/up to 5 ha/);
  });

  it('a circle with 200 corners', () => {
    const pts: [number, number][] = Array.from({ length: 200 }, (_, k) => [25 * Math.cos((2 * Math.PI * k) / 200), 25 * Math.sin((2 * Math.PI * k) / 200)]);
    const p = ll(pts);
    sound(state(p, p.map((_, i) => (i < 40 ? road(12) : nb())), 'residential'), 'circle');
  });

  it('a plot far outside sub-area 1 warns that the rules may not apply', () => {
    const p = rect(20, 30, 3000, 3000);
    const r = sound(state(p, [road(10), nb(), nb(), nb()], 'residential'), 'far away');
    if (HAS_REAL_SITE) expect(r.plot.issues.some((i) => /outside Outer Rattanakosin sub-area 1/.test(i.message))).toBe(true);
  });

  it('a star, a comb and a U: concave plots for every type, design D included', () => {
    const star: [number, number][] = Array.from({ length: 16 }, (_, k) => {
      const rr = k % 2 ? 14 : 32;
      return [rr * Math.cos((Math.PI * k) / 8), rr * Math.sin((Math.PI * k) / 8)];
    });
    const comb: [number, number][] = [[0, 0], [50, 0], [50, 30], [42, 30], [42, 10], [34, 10], [34, 30], [26, 30], [26, 10], [18, 10], [18, 30], [10, 30], [10, 10], [0, 10]];
    const u: [number, number][] = [[0, 0], [60, 0], [60, 40], [45, 40], [45, 15], [15, 15], [15, 40], [0, 40]];
    for (const [lbl, pts] of [['star', star], ['comb', comb], ['u', u]] as const) {
      const p = ll(pts as [number, number][]);
      for (const type of TYPES) sound(state(p, p.map((_, i) => (i === 0 ? road(12) : nb())), type), `${lbl} ${type}`);
    }
  });
});

describe('break-it: sides', () => {
  it('road widths 0, negative, 0.1, 1,000 m and missing', () => {
    for (const w of [0, -5, 0.1, 1000, undefined]) {
      const edges = [...CORNER_EDGES];
      edges[0] = { ...edges[0], kind: 'road', width: w };
      for (const type of ['residential', 'shop'] as BuildingType[]) sound(state(CORNER_RING, edges, type), `width ${w} ${type}`);
    }
  });

  it('every side a road; every side a canal; every neighbour side "no windows"', () => {
    const p = rect(24, 30);
    sound(state(p, p.map(() => road(8)), 'residential'), 'all roads');
    sound(state(p, p.map(() => ({ kind: 'canal', roadId: 'custom', name: 'Khlong', width: 8, openings: 'auto', auto: false }) as EdgeTag), 'residential'), 'all canals');
    const r = sound(state(p, [road(10), ...[1, 2, 3].map(() => ({ ...nb(), openings: 'no' as const }))], 'residential'), 'all no');
    expect(r.designs.length).toBeGreaterThan(0);
  });

  it('fewer or more edge tags than corners', () => {
    sound(state(CORNER_RING, CORNER_EDGES.slice(0, 2), 'residential'), 'too few tags');
    sound(state(CORNER_RING, [...CORNER_EDGES, road(10), road(10)], 'residential'), 'too many tags');
  });
});

describe('break-it: settings', () => {
  it('target floor area 0, 1, negative, huge', () => {
    for (const t of [0, 1, -100, 1e7]) sound(withA({ targetGfa: t }), `target ${t}`);
  });

  it('floor heights at the extremes: 0, 2.4, 6, 20 m', () => {
    for (const h of [0, 2.4, 6, 20]) {
      sound(withA({ groundFloor: h }), `ground ${h}`);
      sound(withA({ upperResidential: h }), `upper ${h}`);
      sound(withA({ upperCommercial: h }, 'office'), `upper commercial ${h}`);
    }
  });

  it('net-to-gross 0, 1, 1.5', () => {
    for (const e of [0, 1, 1.5]) sound(withA({ efficiency: e }), `efficiency ${e}`);
  });

  it('flat mix: all shares 0, one size 0, a flat bigger than a floor, 60 m² flats (parking)', () => {
    const mix = (f: (m: (typeof DEFAULT_FLAT_MIX)[number]) => Partial<(typeof DEFAULT_FLAT_MIX)[number]>) => DEFAULT_FLAT_MIX.map((m) => ({ ...m, ...f(m) }));
    sound(withA({ flatMix: mix(() => ({ share: 0 })) }), 'shares 0');
    sound(withA({ flatMix: mix((m) => (m.id === 'studio' ? { size: 0 } : {})) }), 'size 0');
    sound(withA({ flatMix: mix(() => ({ size: 2000 })) }), 'huge flats');
    const r = sound(withA({ flatMix: mix(() => ({ size: 60 })) }), '60 m² flats');
    const a = r.designs.find((d) => d.design.id === 'A')!.design;
    expect(a.metrics.parking).toBe(a.metrics.units);
  });

  it('pitched roofs, zone ศ.2, every type', () => {
    for (const type of TYPES) {
      sound(state(CORNER_RING, CORNER_EDGES, type, 'S2', { roof: 'pitched' }), `pitched S2 ${type}`);
    }
  });

  it('a state with missing fields (an old or hand-edited link) does not crash the engine', () => {
    const s = { plot: CORNER_RING, edges: undefined, type: 'residential', zone: 'S1', assumptions: DEFAULT_ASSUMPTIONS } as unknown as State;
    sound(s, 'no edges');
  });
});

describe('break-it: share links', () => {
  const good = encodeState(state(CORNER_RING, CORNER_EDGES, 'office', 'S2', { targetGfa: 250 }));

  it('round-trips, and garbage gives null (the app then opens the default site)', () => {
    expect(decodeState(`#${good}`)?.type).toBe('office');
    for (const h of ['', '#', '#s=', '#s=@@@', '#s=bm90IGpzb24', '#s=e30', `#${good.slice(0, 30)}`, '#s=' + 'A'.repeat(5000)]) expect(decodeState(h), h.slice(0, 20)).toBeNull();
  });

  it('out-of-range values are clamped to defaults, and the result is still sound', () => {
    const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const p = CORNER_RING.map(([x, y]) => [x, y]);
    const evil = {
      v: 2,
      p,
      e: p.map(() => ({ k: 'road', o: 'sideways', w: -3, n: '<img src=x onerror=alert(1)>', r: 'x'.repeat(500) })),
      t: 'casino',
      z: 'S9',
      a: { groundFloor: 99, efficiency: 7, targetGfa: -1, roof: 'dome', flatMix: [{ id: 'studio', size: -1, share: 9 }] },
    };
    const s = decodeState(`#s=${b64(evil)}`)!;
    expect(s).not.toBeNull();
    expect(s.type).toBe('residential');
    expect(s.zone).toBe('S1');
    expect(s.assumptions.groundFloor).toBe(DEFAULT_ASSUMPTIONS.groundFloor);
    expect(s.assumptions.efficiency).toBe(DEFAULT_ASSUMPTIONS.efficiency);
    expect(s.edges.every((e) => e.openings === 'auto' && e.roadId === undefined)).toBe(true);
    sound(s, 'evil link');
  });

  it('a link with 10,000 corners is cut to 200 and still sound', () => {
    const pts: [number, number][] = Array.from({ length: 10000 }, (_, k) => [30 * Math.cos((2 * Math.PI * k) / 10000), 30 * Math.sin((2 * Math.PI * k) / 10000)]);
    const many = encodeState(state(ll(pts), [], 'residential'));
    const s = decodeState(`#${many}`);
    expect(s === null || s.plot.length <= 200).toBe(true);
    if (s) sound(s, 'many corners');
  });
});
