/**
 * Scheme C · Bar + garden (architecture §7): a bar 8–12 m deep along the main road edge, as many storeys as
 * allowed, the largest garden behind. Fallbacks at each storey count: a bar shortened along the road
 * (8 m deep), then a narrower bar (4–8 m); then fewer storeys. A garden ≥ 3.5 m deep is always left behind.
 */
import type { Design, Shape } from '../../types';
import * as P from '../../geo/poly';
import {
  type Built,
  type Family,
  type Prep,
  type UV,
  MIN_COURT,
  MIN_PLATE,
  MIN_WING,
  assemble,
  defaultStacks,
  fmt1,
  infeasible,
  regimeOptions,
  solve,
  uvRect,
} from './common';
import { targetReason } from './a';

export const NAME_C = 'C · Bar + garden';
/** Bar depth range (m), architecture §7. */
export const BAR_MIN = 8;
export const BAR_MAX = 12;

function barFamilies(prep: Prep, E: Shape, uv: UV): Family[] | string {
  const f = prep.frame;
  const D = uv.u1 - uv.u0;
  const V = uv.v1 - uv.v0;
  const maxBar = Math.min(BAR_MAX, D - MIN_COURT);
  if (maxBar < MIN_WING)
    return `too shallow for a bar with a garden behind: the allowed space is ${fmt1(D)} m deep from ${f.label} (needs ≥ ${MIN_WING + MIN_COURT} m)`;
  const bar = (d: number, vEnd = uv.v1 + 1) => P.intersection(E, uvRect(f, uv.u0 - 1, uv.u0 + d, uv.v0 - 1, vEnd));
  const d0 = Math.min(BAR_MIN, maxBar);
  const sLo = Math.min(Math.max(MIN_WING, d0), V);
  const full: Family = { label: 'bar', lo: BAR_MIN, hi: maxBar, at: (d) => bar(d) };
  const short: Family = { label: 'short bar', lo: sLo, hi: V + 0.01, at: (s) => bar(d0, uv.v0 + s) };
  const narrow: Family = { label: 'narrow bar', lo: MIN_WING, hi: d0, at: (d) => bar(d) };
  // fallbacks at the same storey count: a shorter bar (8 m deep), then a narrower one (4–8 m deep);
  // on a plot too shallow for 8 m, the full-length narrow bar comes first
  if (maxBar >= BAR_MIN) return d0 > MIN_WING ? [full, short, narrow] : [full, short];
  return [narrow, short];
}

export function designC(prep: Prep, nCap = Infinity): Design {
  const { maxN, stack } = defaultStacks(prep);
  const nMax = Math.min(maxN, nCap);
  if (prep.target < MIN_PLATE) return infeasible(prep, 'C', NAME_C, targetReason(prep));
  if (nMax < 1) return infeasible(prep, 'C', NAME_C, 'not even one storey fits under the 16 m cap at these floor heights');
  let reason = '';
  for (let n = nMax; n >= 1; n--) {
    // most floor area first (R1 is looser, but its GFA may be capped lower)
    let best: { built: Built } | null = null;
    for (const opt of regimeOptions(prep, stack(n))) {
      const r = solve(prep, opt, (E, uv) => barFamilies(prep, E, uv));
      if ('reason' in r) {
        reason = r.reason;
        continue;
      }
      if (!best || r.built.gfa > best.built.gfa + 0.5) best = r;
    }
    if (best) {
      const b = best.built;
      const notes = [
        `A bar along ${prep.frame.label} with ${b.plates.length} storey${b.plates.length === 1 ? '' : 's'}, leaving the largest garden behind.`,
      ];
      const atTop = b.t !== undefined && b.tHi !== undefined && b.t >= b.tHi - 0.01;
      if (b.family === 'short bar' && !atTop)
        notes.push('The bar is shortened along the road to stay within the floor-area and open-space limits.');
      if (b.family === 'narrow bar')
        notes.push(
          `The bar is ${fmt1(b.t ?? MIN_WING)} m deep (under ${BAR_MIN} m): ${atTop ? 'the allowed space is too shallow for more with a garden behind' : 'to stay within the floor-area and open-space limits'}.`,
        );
      return assemble(prep, 'C', NAME_C, b, notes);
    }
  }
  return infeasible(prep, 'C', NAME_C, reason || 'no bar fits');
}
