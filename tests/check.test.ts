/**
 * The independent checker on hand-built designs: every rule row fails when its rule is broken and passes
 * when it isn't. The designs here are not from the generators.
 */
import { describe, expect, it } from 'vitest';
import type { BuildingType, CheckRow, Design, EdgeTag, Facade, Floor, Pt, Shape, SiteContext } from '../src/types';
import { DEFAULT_ASSUMPTIONS } from '../src/types';
import * as P from '../src/geo/poly';
import { ringToLocal } from '../src/geo/project';
import { checkDesign, passes, type CheckContext } from '../src/engine/check';
import { EMPTY_SITE, VACANT_EDGES, VACANT_RING } from './_designFixtures';

const road = (width: number, id = 'main'): EdgeTag => ({ kind: 'road', roadId: id, name: `Road ${id}`, width, openings: 'auto', auto: false });
const nb = (openings: EdgeTag['openings'] = 'auto'): EdgeTag => ({ kind: 'neighbour', openings, auto: false });

/** 20 × 30 m plot, edge 0 (y = 0) on a road, the rest neighbours. */
const RING: Pt[] = [[0, 0], [20, 0], [20, 30], [0, 30]];
const box = (x0: number, y0: number, x1: number, y1: number): Shape => P.rect(x0, y0, x1, y1);

function ctx(type: BuildingType, edges: EdgeTag[] = [road(8), nb(), nb(), nb()], ring: Pt[] = RING, site: SiteContext = EMPTY_SITE): CheckContext {
  return { ring, edges, type, zone: 'S1', assumptions: DEFAULT_ASSUMPTIONS, site, plotArea: Math.abs(P.ringArea(ring)) };
}

/** Windows on edges whose outward normal points to −y (the road side) unless `win` says otherwise. */
function design(
  plates: Shape[],
  o: { ground?: number; upper?: number; roof?: 'flat' | 'pitched'; win?: (f: number, a: Pt, b: Pt) => boolean; planted?: Shape; plot?: Pt[] } = {},
): Design {
  const ground = o.ground ?? 3.5;
  const upper = o.upper ?? 3.0;
  const roof = o.roof ?? 'flat';
  const allow = roof === 'flat' ? 1 : 2.5;
  let z = 0;
  const floors: Floor[] = plates.map((shape, i) => {
    const h = i === 0 ? ground : upper;
    const f = { index: i, z0: z, z1: z + h, shape, area: P.area(shape), use: 'x' };
    z += h;
    return f;
  });
  const facades: Facade[] = [];
  floors.forEach((f, i) =>
    P.edgesOf(f.shape).forEach(([a, b]) => {
      const front = Math.abs(a[1] - b[1]) < 1e-9 && b[0] > a[0] && Math.abs(a[1] - Math.min(...f.shape[0].map((p) => p[1]))) < 1e-9;
      facades.push({ a, b, floor: i, openings: o.win ? o.win(i, a, b) : front });
    }),
  );
  const plot: Shape = [o.plot ?? RING];
  const open = P.difference(plot, plates[0]);
  const gfa = floors.reduce((s, f) => s + f.area, 0);
  return {
    id: 'A',
    name: 'test',
    summary: '',
    status: 'ok',
    regime: 'R2',
    floors,
    facades,
    footprint: plates[0],
    openSpace: open,
    plantedZone: o.planted ?? open,
    roof: { type: roof, allowance: allow },
    height: z + allow,
    roofDeck: z,
    metrics: { gfa, footprint: P.area(plates[0]), floors: floors.length, far: 0, openSpace: P.area(open), planted: P.area(open) },
    notes: [],
  };
}

const rowOf = (rows: CheckRow[], id: string) => {
  const r = rows.find((x) => x.id === id || x.id.startsWith(id + ':'));
  if (!r) throw new Error(`no row ${id}: ${rows.map((x) => x.id).join(', ')}`);
  return r;
};
const failing = (rows: CheckRow[]) => rows.filter((r) => r.status === 'fail').map((r) => r.id);

describe('checker on a 20 × 30 m plot with an 8 m road (class 2 setback 2 m)', () => {
  const ok3 = () => design([box(1, 2, 19, 20), box(1, 2, 19, 20), box(1, 2, 19, 20)]);

  it('a legal 3-storey block passes every row', () => {
    const rows = checkDesign(ok3(), ctx('residential'));
    expect(failing(rows)).toEqual([]);
    expect(passes(rows)).toBe(true);
    expect(rowOf(rows, 'setback').status).toBe('pass');
    expect(rowOf(rows, 'gfa').status).toBe('pass');
    // v2: the default mix keeps every flat under 60 m², so no parking is needed; the flats fit the net area
    expect(rowOf(rows, 'parking').status).toBe('pass');
    expect(rowOf(rows, 'flats').status).toBe('pass');
    expect(rowOf(rows, 'splay').status).toBe('na');
  });

  it('every row has a status, values, a clause and an explanation', () => {
    for (const r of checkDesign(ok3(), ctx('residential'))) {
      expect(['pass', 'fail', 'warn', 'info', 'na']).toContain(r.status);
      expect(r.label.length).toBeGreaterThan(0);
      expect(r.clause.length).toBeGreaterThan(0);
      expect(r.explain.length).toBeGreaterThan(0);
    }
  });

  it('road setback: 1.5 m from an 8 m road fails class 2 (needs 2 m)', () => {
    const d = design([box(1, 1.5, 19, 20), box(1, 1.5, 19, 20), box(1, 1.5, 19, 20)]);
    expect(rowOf(checkDesign(d, ctx('residential')), 'setback').status).toBe('fail');
  });

  it('road setback: class 1 (2 storeys, 7.5 m) on an 8 m road needs none', () => {
    const d = design([box(1, 1, 19, 20), box(1, 1, 19, 20)]);
    const rows = checkDesign(d, ctx('residential'));
    expect(rowOf(rows, 'setback').status).toBe('pass');
    expect(failing(rows)).toEqual([]);
  });

  it('openings: a window façade 1 m from the side boundary fails; on the far rear it passes', () => {
    const side = design([box(1, 2, 19, 20), box(1, 2, 19, 20), box(1, 2, 19, 20)], {
      win: (_f, a, b) => Math.abs(a[0] - 19) < 1e-9 && Math.abs(b[0] - 19) < 1e-9,
    });
    expect(rowOf(checkDesign(side, ctx('residential')), 'openings').status).toBe('fail');
    const rear = design([box(1, 2, 19, 20), box(1, 2, 19, 20), box(1, 2, 19, 20)], {
      win: (_f, a, b) => Math.abs(a[1] - 20) < 1e-9 && Math.abs(b[1] - 20) < 1e-9,
    });
    expect(rowOf(checkDesign(rear, ctx('residential')), 'openings').status).toBe('pass');
  });

  it('openings: the front façade may run to 1 m from a perpendicular side boundary (it does not face it)', () => {
    const rows = checkDesign(ok3(), ctx('residential'));
    expect(rowOf(rows, 'openings').status).toBe('pass');
  });

  it('openings: storey 3 needs 3 m: a rear façade 2.5 m from the rear boundary fails on storey 3 only', () => {
    const p = box(1, 2, 19, 27.5);
    const d = design([p, p, p], { win: (_f, a, b) => Math.abs(a[1] - 27.5) < 1e-9 && Math.abs(b[1] - 27.5) < 1e-9 });
    const two = design([p, p], { win: (_f, a, b) => Math.abs(a[1] - 27.5) < 1e-9 && Math.abs(b[1] - 27.5) < 1e-9 });
    expect(rowOf(checkDesign(d, ctx('residential')), 'openings').status).toBe('fail');
    expect(rowOf(checkDesign(two, ctx('residential')), 'openings').status).toBe('pass');
  });

  it('openings: a storey without any window façade fails', () => {
    const d = design([box(1, 2, 19, 20), box(1, 2, 19, 20)], { win: (f) => f === 0 });
    expect(rowOf(checkDesign(d, ctx('residential')), 'openings').status).toBe('fail');
  });

  it('openings: a façade that is not on its floor plate fails', () => {
    const d = ok3();
    d.facades.push({ a: [5, 10], b: [8, 10], floor: 0, openings: true });
    expect(rowOf(checkDesign(d, ctx('residential')), 'openings').status).toBe('fail');
  });

  it('GFA arithmetic: a card GFA that differs from the plates fails', () => {
    const d = ok3();
    d.metrics.gfa += 5;
    expect(rowOf(checkDesign(d, ctx('residential')), 'gfa').status).toBe('fail');
  });

  it('use cap: residential over 1,000 m² fails, office over 300 m² fails, house has none', () => {
    const big = design([box(1, 2, 19, 21), box(1, 2, 19, 21), box(1, 2, 19, 21)]); // 1,026 m²
    expect(rowOf(checkDesign(big, ctx('residential')), 'usecap').status).toBe('fail');
    expect(rowOf(checkDesign(big, ctx('house')), 'usecap').status).toBe('na');
    const off = design([box(2, 2, 18, 22), box(2, 2, 18, 22)], { upper: 3.6 }); // 640 m²
    expect(rowOf(checkDesign(off, ctx('office')), 'usecap').status).toBe('fail');
  });

  it('hotel: use not permitted', () => {
    expect(rowOf(checkDesign(ok3(), ctx('hotel')), 'use').status).toBe('fail');
  });

  it('height: 5 storeys at 3.5 + 4 × 3.0 + 1.0 = 16.5 m fails the 16 m cap', () => {
    const p = box(2, 2, 18, 12);
    const rows = checkDesign(design([p, p, p, p, p]), ctx('residential'));
    expect(rowOf(rows, 'height').status).toBe('fail');
    expect(rowOf(rows, 'height').measured).toBe('16.50 m');
  });

  it('clearance: above 15 m it is 2 m, so a block 1 m from the sides fails', () => {
    const p = box(1, 2.5, 19, 12);
    const d = design([p, p, p, p], { upper: 3.6 }); // 3.5 + 3 × 3.6 + 1 = 15.3 m
    const rows = checkDesign(d, ctx('shop'));
    expect(rowOf(rows, 'clearance').status).toBe('fail');
    expect(rowOf(rows, 'clearance').limit).toBe('≥ 2 m');
  });

  it('rear walkway (shop): 2 m from every neighbour side', () => {
    const near = design([box(1, 2, 19, 20)]);
    expect(rowOf(checkDesign(near, ctx('shop')), 'rear').status).toBe('fail');
    const far = design([box(2, 2, 18, 20)]);
    expect(rowOf(checkDesign(far, ctx('shop')), 'rear').status).toBe('pass');
    expect(rowOf(checkDesign(far, ctx('residential')), 'rear').status).toBe('na');
  });

  it('BMA 52 open space: residential needs 30 % of the land open', () => {
    const p = box(1, 2, 19, 29); // 486 m² of 600: 19 % open
    expect(rowOf(checkDesign(design([p]), ctx('residential')), 'bma52').status).toBe('fail');
    expect(rowOf(checkDesign(design([p]), ctx('shop')), 'bma52').status).toBe('pass');
  });

  it('OSR: open space ≥ 10 % of GFA (not for houses)', () => {
    // 100 m² plot-ish case: big GFA on a small open space
    const ring: Pt[] = [[0, 0], [12, 0], [12, 12], [0, 12]];
    const p = box(1, 2, 11, 10); // 80 m², open 64 m²
    const d = design([p, p, p, p, p], { ground: 3.0, upper: 2.75, plot: ring }); // 400 m² GFA → OSR needs 40 m²
    const c = ctx('residential', [road(20), nb(), nb(), nb()], ring);
    expect(rowOf(checkDesign(d, c), 'osr').status).toBe('pass');
    const d2 = design([p, p, p, p, p, p, p, p], { ground: 1.8, upper: 1.7, plot: ring }); // 640 m² → needs 64.0
    const r2 = rowOf(checkDesign(d2, c), 'osr');
    expect(r2.status).toBe('pass'); // exactly at the limit (64 m²) within tolerance
    expect(rowOf(checkDesign(d2, ctx('house', [road(20), nb(), nb(), nb()], ring)), 'osr').status).toBe('na');
  });

  it('planted zone: < 50 % of the open space fails', () => {
    const d = ok3();
    d.plantedZone = box(0, 25, 20, 30); // 100 m² of 276 m² open
    expect(rowOf(checkDesign(d, ctx('residential')), 'planted').status).toBe('fail');
  });

  it('inside the plot / free-standing', () => {
    const out = design([box(1, 2, 19, 31)]);
    expect(rowOf(checkDesign(out, ctx('residential')), 'inplot').status).toBe('fail');
    // two blocks are two buildings (design D): free-standing when each keeps its own clearance
    const two = design([[...box(1, 2, 8, 10), ...box(12, 2, 19, 10)]]);
    const rows2 = checkDesign(two, ctx('residential'));
    expect(rowOf(rows2, 'freestanding').status).toBe('pass');
    expect(rowOf(rows2, 'separation').status).toBe('pass');
    // 1.5 m apart: the 1 m clearances would overlap (BMA 55 ¶3)
    const close = design([[...box(1, 2, 9, 10), ...box(10.5, 2, 19, 10)]]);
    const rowsC = checkDesign(close, ctx('residential'));
    expect(rowOf(rowsC, 'freestanding').status).toBe('fail');
    expect(rowOf(rowsC, 'separation').status).toBe('fail');
    // one building whose upper storey breaks into two blocks is still not free-standing
    const split = design([box(1, 2, 19, 10), [...box(1, 2, 8, 10), ...box(12, 2, 19, 10)]]);
    expect(rowOf(checkDesign(split, ctx('residential')), 'freestanding').status).toBe('fail');
  });

  it('several buildings: the use cap is read per building and flagged; separation is the sum of clearances', () => {
    // two 3-storey blocks of 7 × 8 m on a 20 × 30 plot
    const a = box(1, 3, 8, 11);
    const b = box(12, 3, 19, 11);
    const d = design([[...a, ...b], [...a, ...b], [...a, ...b]]);
    const rows = checkDesign(d, ctx('residential'));
    expect(rowOf(rows, 'usecap').status).toBe('pass');
    expect(rowOf(rows, 'usecap').measured).toMatch(/B1 168 m², B2 168 m²/);
    expect(rowOf(rows, 'capreading').status).toBe('warn');
    expect(rowOf(rows, 'separation').measured).toMatch(/^4\.00 m/);
    expect(rowOf(rows, 'separation').limit).toMatch(/≥ 2\.00 m/);
    // shops share one cap (operating area): no per-building reading
    expect(rows.some((r) => r.id === 'capreading')).toBe(true);
    expect(checkDesign(d, ctx('shop')).some((r) => r.id === 'capreading')).toBe(false);
  });

  it('large building: > 2,000 m² warns (house, no cap)', () => {
    const p = box(1, 1, 19, 29);
    const ring: Pt[] = RING;
    const rows = checkDesign(design([p, p, p, p]), ctx('house', [road(8), nb(), nb(), nb()], ring));
    expect(rowOf(rows, 'large').status).toBe('warn');
  });

  it('canal strip: 3 m along a canal < 10 m wide', () => {
    const canal: EdgeTag = { kind: 'canal', roadId: 'c', name: 'Khlong', width: 8, openings: 'auto', auto: false };
    const c = ctx('residential', [road(8), nb(), canal, nb()]);
    expect(rowOf(checkDesign(ok3(), c), 'canal').status).toBe('pass'); // rear at y = 20, canal at y = 30
    const near = design([box(1, 2, 19, 28), box(1, 2, 19, 28)]);
    expect(rowOf(checkDesign(near, c), 'canal').status).toBe('fail');
  });
});

describe('corner splay (BMA 51) and the 2:1 plane (BMA 49)', () => {
  // two roads meet at (0,0): edge 0 (y = 0) 5 m wide, edge 3 (x = 0) 6 m wide; 90° → splay legs 2.83 m
  const edges = [road(5, 'south'), nb(), nb(), road(6, 'west')];

  it('a 1-storey class 1 building in the splay triangle fails; with the corner cut it passes', () => {
    // class 1 setbacks: 3 − 2.5 = 0.5 m (south) → the 1 m clearance governs; 0 m (west, 6 m road)
    const inCorner = design([box(1, 1, 12, 12)], { win: () => true });
    const rows = checkDesign(inCorner, ctx('residential', edges));
    expect(rowOf(rows, 'splay').status).toBe('fail');
    const cut: Shape = [P.ccw([[3.2, 1], [12, 1], [12, 12], [1, 12], [1, 3.2]])];
    const rows2 = checkDesign(design([cut], { win: () => true }), ctx('residential', edges));
    expect(rowOf(rows2, 'splay').status).toBe('pass');
  });

  it('2:1: on a 3 m road, class 2 setback 4.5 m allows 15 m at the setback line', () => {
    const e = [road(3, 's'), nb(), nb(), nb()];
    const p = box(1, 4.5, 19, 16);
    const flat = design([p, p, p, p], { upper: 3.3 }); // 3.5 + 3 × 3.3 + 1 = 14.4 m ≤ 2 × (4.5 + 3) = 15
    expect(rowOf(checkDesign(flat, ctx('residential', e)), 'twoToOne').status).toBe('pass');
    const pitched = design([p, p, p, p], { upper: 3.3, roof: 'pitched' }); // 13.4 + 2.5 = 15.9 m > 15
    const r = rowOf(checkDesign(pitched, ctx('residential', e)), 'twoToOne');
    expect(r.status).toBe('fail');
  });

  it('2:1 from a site road that is not a plot edge (centreline + w/2)', () => {
    const site: SiteContext = {
      roads: [{ id: 'lane', name: 'Lane', width: 2, widthSource: 'manual', lines: [[[-50, 33], [80, 33]]] }],
      canals: [],
      zone: null,
    };
    // rear of the building at y = 29 → 4 m to the centreline + 1 m half width = 5 m → max 10 m there
    const p = box(1, 2, 19, 29);
    const rows = checkDesign(design([p, p, p, p]), { ...ctx('shop', [road(8), nb(), nb(), nb()]), site });
    expect(rowOf(rows, 'twoToOne').status).toBe('fail');
  });
});

describe('BMA 53 / 52(6) frontage', () => {
  const ring = ringToLocal(VACANT_RING);
  const c = (type: BuildingType): CheckContext => ({
    ring,
    edges: VACANT_EDGES,
    type,
    zone: 'S1',
    assumptions: DEFAULT_ASSUMPTIONS,
    site: EMPTY_SITE,
    plotArea: Math.abs(P.ringArea(ring)),
  });
  // a plate well inside the landlocked lot: the lot inset by 6 m, with windows everywhere
  const plate = P.largestComponent(P.offset([ring], -6));
  const mk = (n: number) => design(Array.from({ length: n }, () => plate), { win: () => true, plot: ring });

  it('landlocked residential ≤ 3 storeys passes (exempt); 4 storeys fails', () => {
    expect(rowOf(checkDesign(mk(3), c('residential')), 'frontage').status).toBe('pass');
    expect(rowOf(checkDesign(mk(4), c('residential')), 'frontage').status).toBe('fail');
  });

  it('landlocked shop fails even at 1 storey; a 2-storey house (≤ 8 m) is not subject', () => {
    expect(rowOf(checkDesign(mk(1), c('shop')), 'frontage').status).toBe('fail');
    expect(rowOf(checkDesign(mk(2), c('house')), 'frontage').status).toBe('pass');
  });

  it('a building fronting its road passes', () => {
    const rows = checkDesign(design([box(1, 2, 19, 20)]), ctx('shop', [road(8), nb(), nb(), nb()]));
    // shop 1 m from neighbours fails the rear walkway, but frontage itself passes
    expect(rowOf(rows, 'frontage').status).toBe('pass');
  });
});

describe('robustness', () => {
  it('an infeasible design has no rows; a design without floors fails', () => {
    const d = design([box(1, 2, 19, 20)]);
    expect(checkDesign({ ...d, status: 'infeasible', reason: 'x' }, ctx('residential'))).toEqual([]);
    const rows = checkDesign({ ...d, floors: [] }, ctx('residential'));
    expect(rows[0].status).toBe('fail');
  });

  it('a CW plot ring gives the same verdict as the CCW one', () => {
    const d = design([box(1, 2, 19, 20), box(1, 2, 19, 20), box(1, 2, 19, 20)]);
    const cw = RING.slice().reverse();
    // reversed ring: edge k = old edge (n − 2 − k): the road (old edge 0) becomes edge 2
    const edges = [nb(), nb(), road(8), nb()];
    const a = checkDesign(d, ctx('residential'));
    const b = checkDesign(d, ctx('residential', edges, cw));
    expect(b.map((r) => r.status)).toEqual(a.map((r) => r.status));
  });
});
