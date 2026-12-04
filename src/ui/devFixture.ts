/**
 * DEV ONLY (loaded by main.tsx under `?mock` in `vite dev`; never in production builds).
 * A hand-made Result shaped like the corner-site numbers in architecture §14a, so the panels can be
 * built and screenshotted before the real engine lands. `?mock=invalid` shows the invalid-plot state.
 */
import { useStore } from '../state/store';
import type { CheckRow, DesignResult, Envelope, Result, RegimeId, Shape, State } from '../types';
import { area, ccw, offset, perimeter } from '../geo/poly';
import { ringToLocal } from '../geo/project';
import { thaiUnits } from '../rules/zone';

const mocks = new WeakSet<object>();

function env(regime: RegimeId, shape: Shape, hMax: number): Envelope {
  const a = area(shape);
  return { regime, hMax, bands: [{ z0: 0, z1: hMax, shape, area: a }], regions: [], guides: [], groundArea: a };
}

function checks(fail = false): CheckRow[] {
  const r = (id: string, label: string, status: CheckRow['status'], measured: string, limit: string, clause: string, explain: string): CheckRow => ({
    id,
    label,
    status,
    measured,
    limit,
    clause,
    explain,
  });
  return [
    r('use', 'Use permitted', 'pass', 'condo / apartment', 'not banned', 'Ord. 2530 cl. 5; Plan 2013 cl. 31', 'Multi-family residential is allowed in sub-area 1 and zone ศ.1 up to the size cap.'),
    r('usecap', 'Floor area within the use cap', 'pass', '1,000.0 m²', '≤ 1,000 m²', 'Plan 2013 cl. 31(11)', 'Condominiums and apartments over 1,000 m² of total floor area are banned in ศ.1.'),
    r('far', 'Floor area ratio', 'pass', '1.70', '≤ 3.00', 'Plan 2013 cl. 31', 'All floors of the building divided by the plot area.'),
    r('osr', 'Open space ratio', 'pass', '28.4 %', '≥ 10 % of GFA', 'Plan 2013 cl. 31', 'Uncovered open space as a share of the total floor area.'),
    r('planted', 'Planted share of open space', fail ? 'fail' : 'pass', fail ? '41.2 %' : '58.6 %', '≥ 50 %', 'Plan 2013 cl. 31', 'At least half of the open space provided must be planted or permeable; access path and parking excluded.'),
    r('open52', 'Open space on the land', 'pass', '48.3 %', '≥ 30 %', 'BMA 2544 cl. 52', 'Residential buildings keep at least 30 % of the plot open.'),
    r('height', 'Height to the highest point', 'pass', '13.5 m', '≤ 16 m', 'Ord. 2530 cl. 5(17); BMA 2544 def. 5(7)', 'Measured from road level to the top of the parapet.'),
    r('row', 'Free-standing, not row units', 'pass', 'one building', 'no new shophouses', 'Ord. 2530 cl. 5(10)', 'New row houses and shophouses are banned; the design is one free-standing block.'),
    r('2to1', '2 : 1 plane from the opposite road edge', 'pass', '13.5 m', '≤ 17.0 m', 'BMA 2544 cl. 49', 'Checked at every floor-plate corner at the top of each floor.'),
    r('setback', 'Road setbacks', 'pass', 'min 1.47 m', '≥ 1.47 m (Khao San)', 'BMA 2544 cl. 50', 'Class 2: road 10–20 m wide → width / 10 from the road edge; soi under 10 m → 6 m from the centreline.'),
    r('splay', 'Corner splay', 'na', 'inside setback', '4 m splay', 'BMA 2544 cl. 51', 'The splay at the soi × Tanao corner lies inside the 3.5 m soi setback.'),
    r('openings', 'Windows from neighbour boundaries', 'pass', 'min 3.0 m', '≥ 2 m / 3 m', 'BMA 2544 cl. 54', 'The façade facing the party wall is blank; windows face the roads.'),
    r('clearance', 'Clearance all round', 'pass', 'min 1.00 m', '≥ 1 m', 'BMA 2544 cl. 55', '1 m for buildings up to 15 m, 2 m above.'),
    r('frontage', 'Frontage on a public road', 'pass', '38 % of perimeter', '> 1/8, within 20 m', 'BMA 2544 cl. 53', 'The road-facing side is longer than one eighth of the building perimeter.'),
    r('large', 'Large building', 'info', '1,000 m², deck 12.5 m', '> 2,000 m², or ≥ 15 m and > 1,000 m²', 'BMA 2544 def. 101', 'Not a large building; no extra requirements.'),
    r('parking', 'Parking', 'info', '0 spaces', 'units ≥ 60 m² need 1 each', 'BMA 2544 cl. 83–84', 'Units average 35 m², so no parking is required. Layout not modelled.'),
    r('fire', 'Fire code, EIA', 'warn', 'not modelled', '', 'outside scope', 'Check with an architect before a permit application.'),
  ];
}

export function makeMock(state: State, variant = ''): Result {
  const ring = ccw(ringToLocal(state.plot));
  const plot: Shape = [ring];
  const A = area(plot);
  const r2 = offset(plot, -1.6);
  const r1 = offset(plot, -1.0);
  const r3 = offset(plot, -2.2);
  const invalid = variant === 'invalid';
  const hotel = state.type === 'hotel';
  const fp = offset(plot, -3);
  const design = (id: DesignResult['design']['id'], name: string, summary: string, floors: number, h: number, gfa: number, footA: number, regime: RegimeId, fail = false): DesignResult => ({
    design: {
      id,
      name,
      summary,
      status: 'ok',
      regime,
      floors: Array.from({ length: floors }, (_, i) => ({ index: i, z0: i * 3, z1: i * 3 + 3, shape: fp, area: footA, use: i === 0 ? 'lobby + units' : 'units' })),
      facades: [],
      footprint: fp,
      openSpace: [],
      plantedZone: [],
      roof: { type: 'flat', allowance: 1 },
      height: h,
      roofDeck: h - 1,
      metrics: { gfa, footprint: footA, floors, far: gfa / A, openSpace: A - footA, planted: (A - footA) * 0.58, units: Math.floor(gfa / 35 / 1.15), parking: 0 },
      notes: ['Front-anchored on Khao San Road; garden behind.', 'Blank wall on the party-wall side (BMA cl. 54).'],
    },
    checks: checks(fail),
    pass: !fail,
  });

  return {
    plot: {
      ring,
      area: A,
      perimeter: perimeter(plot),
      thaiUnits: thaiUnits(A),
      valid: !invalid && A >= 50,
      issues: invalid
        ? [{ level: 'error', message: 'The outline crosses itself between corners 2 and 5. Drag a corner to untangle it.' }]
        : [{ level: 'info', message: 'Plot lies inside Outer Rattanakosin sub-area 1.' }],
    },
    permitted: !hotel,
    notPermittedReason: hotel
      ? 'New hotels are banned in Outer Rattanakosin sub-area 1, at any size (Ord. 2530 cl. 5(4)). The 2013 plan alone would allow up to 50 rooms in ศ.1. Existing Khaosan guesthouses predate 1987 (cl. 10–13 let them continue) or fall outside the Hotel Act.'
      : undefined,
    rules: [
      { id: 'far', group: 'zoning', label: 'Max floor area ratio', value: `3 : 1 → ${Math.round(A * 3).toLocaleString('en-US')} m²`, clause: 'Plan 2013 cl. 31' },
      { id: 'osr', group: 'zoning', label: 'Min open space ratio', value: '10 % of GFA', clause: 'Plan 2013 cl. 31' },
      { id: 'planted', group: 'zoning', label: 'Planted share of open space', value: '≥ 50 %', clause: 'Plan 2013 cl. 31' },
      { id: 'usecap', group: 'zoning', label: 'Condo / apartment size cap', value: '1,000 m² GFA', clause: 'Plan 2013 cl. 31(11)', binding: true, note: 'Binding: smaller than FAR and the envelope.' },
      { id: 'height', group: 'ordinance', label: 'Height cap', value: '16 m to the highest point', clause: 'Ord. 2530 cl. 5(17)', ruleId: 'ord5_17_height' },
      { id: 'hotel', group: 'ordinance', label: 'Hotels', value: 'not permitted', clause: 'Ord. 2530 cl. 5(4)' },
      { id: 'row', group: 'ordinance', label: 'Row houses / shophouses', value: 'not permitted', clause: 'Ord. 2530 cl. 5(10)' },
      { id: 'setback-khaosan', group: 'building', label: 'Setback from Khao San Road (14.7 m)', value: '1.47 m', clause: 'BMA 2544 cl. 50', ruleId: 'bma50_setback', costM2: 72.4 },
      { id: 'splay', group: 'building', label: 'Corner splay, soi × Tanao', value: '4 m cut', clause: 'BMA 2544 cl. 51', ruleId: 'bma51_splay', costM2: 4.1 },
      { id: 'clearance', group: 'building', label: 'Clearance all round', value: '1 m (2 m above 15 m)', clause: 'BMA 2544 cl. 55', ruleId: 'bma55_clearance', costM2: 20.5 },
      { id: 'openings', group: 'building', label: 'Windows from private boundaries', value: '2 m / 3 m', clause: 'BMA 2544 cl. 54', ruleId: 'bma54_openings', costM2: 0 },
      { id: 'twotoone', group: 'building', label: '2 : 1 plane from the opposite road edge', value: '17.0 m at the soi setback', clause: 'BMA 2544 cl. 49', ruleId: 'bma49_2to1', note: 'Does not bind on this plot.' },
      { id: 'open52', group: 'building', label: 'Open space on the land', value: '30 % → 176.4 m²', clause: 'BMA 2544 cl. 52' },
    ],
    envelopes: { R1: env('R1', r1, 10), R2: env('R2', r2, 15), R3: env('R3', r3, 16) },
    mainRegime: 'R2',
    capacity: {
      rows: [
        { id: 'far', label: 'Floor area ratio 3 : 1', gfa: A * 3, clause: 'Plan 2013 cl. 31', binding: false },
        { id: 'usecap', label: 'Condo size cap', gfa: 1000, clause: 'Plan 2013 cl. 31(11)', binding: true },
        { id: 'openspace', label: 'Open space (30 % land, 10 % GFA)', gfa: (A * 0.7) * 4, clause: 'BMA 2544 cl. 52; Plan cl. 31', binding: false },
        { id: 'envelope', label: 'Allowed envelope, 4 storeys', gfa: area(r2) * 4, clause: 'BMA 2544 cl. 49–55; Ord. cl. 5(17)', binding: false },
      ],
      maxGfa: 1000,
      bindingId: 'usecap',
      bestFloors: 4,
      note: 'A 5th storey would pass 15 m, which doubles the side clearance to 2 m (BMA cl. 55) and is capped at 16 m anyway.',
    },
    designs: hotel
      ? []
      : [
          design('A', 'A · Compact block', 'Four storeys on the full allowed footprint, front-anchored on Khao San.', 4, 13.5, 1000, 250, 'R2'),
          design('A_low', 'A low · Low-rise block', 'Three storeys at 3.0 m under class 1 setbacks, wider and lower.', 3, 10, 1000, 333.3, 'R1'),
          design('C', 'C · Bar and garden', 'A 10 m deep bar along Khao San, largest garden behind.', 4, 13.5, 980.2, 245, 'R2', true),
          {
            ...design('B', 'B · Court', '', 4, 13.5, 0, 0, 'R2'),
            design: { ...design('B', 'B · Court', 'Front and rear wings around a planted court.', 4, 13.5, 0, 0, 'R2').design, status: 'infeasible', reason: 'Plot too shallow for two wings and a 3.5 m court: the envelope is 14.2 m deep.' },
            checks: [],
            pass: false,
          },
        ],
    warnings: variant === 'warn' ? ['Road widths are estimates; check them before relying on the setbacks.'] : [],
    ms: 3.4,
  };
}

export function installMock(variant: string) {
  const swap = () => {
    const s = useStore.getState();
    if (!s.result || mocks.has(s.result)) return;
    const r = makeMock(s.state, variant);
    mocks.add(r);
    const ok = r.designs.filter((d) => d.design.status === 'ok').map((d) => d.design.id);
    useStore.setState({ result: r, selectedDesign: s.selectedDesign && ok.includes(s.selectedDesign) ? s.selectedDesign : ok[0] ?? null });
  };
  useStore.subscribe(swap);
  swap();
}
