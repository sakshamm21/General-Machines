/**
 * Scheme A · Compact block (architecture §7): front-anchored, the largest footprint the envelope and the
 * open-space limits allow, and as few storeys as reach the GFA target.
 *
 * A_low (V7, D27): the class 1 variant for residential. A 3.0 m ground floor keeps 3 storeys at
 * 3 × 3.0 + 1.0 = 10.0 m, so with ≤ 1,000 m² the BMA 50 ¶2 exemption holds under the strict reading (D19)
 * and the R1 envelope (class 1 setbacks) applies.
 */
import type { Design, Envelope, RegimeId, Shape } from '../../types';
import * as P from '../../geo/poly';
import { computeEnvelope } from '../envelope';
import { class1GfaLimit } from '../capacity';
import { r1Height } from '../../rules/zone';
import {
  type Built,
  type Option,
  type Prep,
  assemble,
  defaultStacks,
  fmt1,
  frontFamilies,
  groundReason,
  infeasible,
  MIN_PLATE,
  regimeOptions,
  solve,
} from './common';

export const NAME_A = 'A · Compact block';
export const NAME_A_LOW = 'A′ · Low-rise block (class 1)';
/** D27: the low-rise variant's ground floor-to-floor height (m). */
export const A_LOW_GROUND = 3.0;

/** Has the design reached its target (allowing for the guards' trimming)? */
export const reached = (gfa: number, target: number) => gfa >= Math.min(target - 1, 0.97 * target);

export function designA(prep: Prep, nCap = Infinity): Design {
  const { maxN, stack } = defaultStacks(prep);
  const nMax = Math.min(maxN, nCap);
  if (prep.target < MIN_PLATE) return infeasible(prep, 'A', NAME_A, targetReason(prep));
  if (nMax < 1) return infeasible(prep, 'A', NAME_A, 'not even one storey fits under the 16 m cap at these floor heights');
  let best: Built | null = null;
  let reason = '';
  for (let n = 1; n <= nMax; n++) {
    for (const opt of regimeOptions(prep, stack(n))) {
      const r = solve(prep, opt, (E, uv) => frontFamilies(prep, E, uv));
      if ('reason' in r) {
        reason = r.reason;
        continue;
      }
      if (!best || r.built.gfa > best.gfa + 0.5) best = r.built;
      if (reached(r.built.gfa, prep.target)) return assemble(prep, 'A', NAME_A, r.built, notesA(r.built));
    }
  }
  if (best) return assemble(prep, 'A', NAME_A, best, notesA(best));
  return infeasible(prep, 'A', NAME_A, reason || 'no storey count fits');
}

function notesA(b: Built): string[] {
  return [`Front-anchored on the main road; ${b.plates.length} storey${b.plates.length === 1 ? '' : 's'}, the fewest that reach the target.`];
}

export function targetReason(prep: Prep): string {
  if (prep.target <= 0) {
    // say why: usually the setbacks and clearances leave no room at ground level
    let best: { E: Shape; regime: RegimeId } | null = null;
    for (const r of ['R1', 'R2', 'R3'] as RegimeId[]) {
      const env = prep.gin.envelopes[r];
      if (env && env.bands.length && (!best || env.groundArea > P.area(best.E))) best = { E: env.bands[0].shape, regime: r };
    }
    if (best && P.area(best.E) < MIN_PLATE * 4) return groundReason(prep, best.E, defaultStacks(prep).stack(1), best.regime);
    return 'the legal capacity for this type on this plot is 0 m²';
  }
  return `the GFA target (${Math.round(prep.target)} m²) is below the smallest floor plate (${MIN_PLATE} m²)`;
}

/** A_low, or null when it doesn't apply (not residential) or can't be built. */
export function designALow(prep: Prep, nCap = Infinity): Design | null {
  if (prep.type !== 'residential' || prep.target < MIN_PLATE) return null;
  const a = prep.gin.assumptions;
  const g = Math.min(A_LOW_GROUND, a.groundFloor);
  const { maxN, stack } = defaultStacks(prep, g);
  const hTop = r1Height(prep.type);
  let env: Envelope | undefined = prep.gin.envelopes.R1;
  const yes = prep.neighbours.some((e) => e.tag.openings === 'yes');
  if (yes && g !== a.groundFloor) {
    // the BMA 54 3 m break moves down with the ground floor: use an R1 envelope at these heights
    env = computeEnvelope(
      { ring: prep.ring, edges: prep.edges, type: prep.type, assumptions: { ...a, groundFloor: g }, site: prep.gin.site },
      'R1',
    );
  }
  if (!env) return null;
  let best: Built | null = null;
  for (let n = 1; n <= Math.min(3, maxN, nCap); n++) {
    const st = stack(n);
    if (st.height > hTop + 1e-9) break;
    const cap = Math.min(prep.target, class1GfaLimit(prep.type, n, st.height, st.roofDeck));
    if (cap < MIN_PLATE) continue;
    const opt: Option = { regime: 'R1', env, cap, st };
    const r = solve(prep, opt, (E, uv) => frontFamilies(prep, E, uv));
    if ('reason' in r) continue;
    if (!best || r.built.gfa > best.gfa + 0.5) best = r.built;
    if (reached(r.built.gfa, prep.target)) break;
  }
  if (!best) return null;
  const n = best.plates.length;
  const h = best.opt.st.levels[n - 1][1] + best.opt.st.roof;
  return assemble(prep, 'A_low', NAME_A_LOW, best, [
    `${fmt1(g)} m ground floor (assumption ${fmt1(a.groundFloor)} m) keeps ${n} storey${n === 1 ? '' : 's'} at ${fmt1(h)} m incl. the roof, so the BMA 50 ¶2 exemption (residential ≤ 3 storeys, ≤ 10 m, ≤ 1,000 m²) gives class 1 setbacks (D27).`,
  ]);
}
