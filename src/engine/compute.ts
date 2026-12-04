/**
 * TEMPORARY STUB so the UI can be built in parallel. The designs/check agent replaces this file
 * with the real pipeline: validate plot → envelopes (R1–R3) → capacity → designs → check.
 * Signature and return shape are fixed by src/types.ts and must not change.
 */
import type { Result, SiteContext, State } from '../types';
import { area, ccw, offset, perimeter } from '../geo/poly';
import { ringToLocal } from '../geo/project';
import { thaiUnits } from '../rules/zone';

export function compute(state: State, _site: SiteContext): Result {
  const t0 = performance.now();
  const ring = ccw(ringToLocal(state.plot));
  const plotShape = [ring];
  const A = area(plotShape);
  const slice = offset(plotShape, -1.5);
  const sliceA = area(slice);
  return {
    plot: { ring, area: A, perimeter: perimeter(plotShape), thaiUnits: thaiUnits(A), valid: A >= 50, issues: [] },
    permitted: state.type !== 'hotel',
    notPermittedReason: state.type === 'hotel' ? 'Hotels are banned (stub)' : undefined,
    rules: [{ id: 'stub', group: 'ordinance', label: 'Height cap (stub)', value: '16 m', clause: 'Ord. 2530 cl. 5(17)' }],
    envelopes: {
      R2: {
        regime: 'R2',
        hMax: 15,
        bands: [{ z0: 0, z1: 15, shape: slice, area: sliceA }],
        regions: [],
        guides: [],
        groundArea: sliceA,
      },
    },
    mainRegime: 'R2',
    capacity: null,
    designs: [],
    warnings: ['compute() is a stub'],
    ms: performance.now() - t0,
  };
}
