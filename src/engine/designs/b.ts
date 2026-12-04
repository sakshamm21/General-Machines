/**
 * Scheme B · Court (architecture §7): a front wing on the main road, a rear wing, and a planted court
 * ≥ 3.5 m deep between them, joined by a side wing (U). If no U fits: a front block with a side wing
 * and a side court (L), so it stays different from A. Wings ≥ 4 m deep.
 */
import type { Design, Shape } from '../../types';
import * as P from '../../geo/poly';
import {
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
  uvBounds,
  uvRect,
} from './common';
import { targetReason } from './a';

export const NAME_B = 'B · Court';
/** Deepest rear wing (m) and the frontage windows tried on wide plots (design choices, not rules). */
const REAR_MAX = 12;
const WINDOWS = [Infinity, 48, 36, 27, 20, 14];

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

function pickSide(E: Shape, make: (side: 0 | 1) => Family): Family {
  const f0 = make(0);
  const f1 = make(1);
  return P.area(f1.at(f1.hi)) > P.area(f0.at(f0.hi)) + 1e-6 ? f1 : f0;
}

export function courtFamilies(prep: Prep, E: Shape, uv: UV): Family[] | string {
  const f = prep.frame;
  const { u0, u1 } = uv;
  const D = u1 - u0;
  const fams: Family[] = [];
  const wide = (uA: number, uB: number) => uvRect(f, uA, uB, uv.v0 - 1, uv.v1 + 1);

  // U: front wing d1, court c, rear wing r (anchored at the back), side wing s
  const c0 = clamp(0.25 * D, MIN_COURT, 6);
  let d10 = clamp(0.35 * D, MIN_WING, 9);
  let rMax = Math.min(D - d10 - c0, REAR_MAX);
  const uBack = u0 + d10 + c0 + rMax; // back of the rear wing (≤ u1)
  let uB = uBack;
  if (rMax < MIN_WING) {
    d10 = Math.max(MIN_WING, D - c0 - MIN_WING);
    rMax = D - d10 - c0;
    uB = u1;
  }
  if (rMax >= MIN_WING - 1e-9) {
    const band = P.intersection(E, wide(u0 + d10, uB - MIN_WING));
    if (band.length) {
      const b = uvBounds(f, band);
      const s = MIN_WING;
      if (b.v1 - b.v0 - s >= MIN_COURT) {
        fams.push(
          pickSide(E, (side) => {
            const sideV: [number, number] = side === 0 ? [b.v0 - 1, b.v0 + s] : [b.v1 - s, b.v1 + 1];
            return {
              label: 'U-shaped court building',
              lo: 0,
              hi: 2,
              at: (t) => {
                const d1 = t >= 1 ? d10 : MIN_WING + t * (d10 - MIN_WING);
                const r = t >= 1 ? MIN_WING + (t - 1) * (rMax - MIN_WING) : MIN_WING;
                const parts: Shape = [
                  ...wide(u0 - 1, u0 + d1),
                  ...wide(uB - r, uB),
                  ...uvRect(f, u0 + d1 - 0.01, uB - r + 0.01, sideV[0], sideV[1]),
                ];
                return P.intersection(E, parts);
              },
            };
          }),
        );
      }
    }
  }

  // L: front wing + side wing, side court beside it
  const d1L = clamp(0.4 * D, MIN_WING, 9);
  const rest = Math.min(D - d1L, REAR_MAX + 6);
  if (rest >= MIN_COURT) {
    const behind = P.intersection(E, wide(u0 + d1L, u1 + 1));
    if (behind.length) {
      const b = uvBounds(f, behind);
      const Wb = b.v1 - b.v0;
      const sw = clamp(0.4 * Wb, MIN_WING, 9);
      if (Wb - sw >= MIN_COURT) {
        fams.push(
          pickSide(E, (side) => {
            const sideV: [number, number] = side === 0 ? [b.v0 - 1, b.v0 + sw] : [b.v1 - sw, b.v1 + 1];
            return {
              label: 'L-shaped building with a side court',
              lo: Math.min(MIN_WING, rest),
              hi: rest + 0.01,
              at: (t) =>
                P.intersection(E, [...wide(u0 - 1, u0 + d1L), ...uvRect(f, u0 + d1L - 0.01, u0 + d1L + t, sideV[0], sideV[1])]),
            };
          }),
        );
      }
    }
  }
  if (!fams.length) {
    const W = uv.v1 - uv.v0;
    return D < MIN_WING + MIN_COURT
      ? `too shallow for a court: the allowed space is ${fmt1(D)} m deep from ${f.label} (a wing and a court need ≥ ${MIN_WING + MIN_COURT} m)`
      : `too narrow for a court: the allowed space is ${fmt1(W)} m wide along ${f.label} (a wing and a court need ≥ ${MIN_WING + MIN_COURT} m)`;
  }
  return fams;
}

export function designB(prep: Prep, nCap = Infinity): Design {
  const { maxN, stack } = defaultStacks(prep);
  const nMax = Math.min(maxN, nCap);
  if (prep.target < MIN_PLATE) return infeasible(prep, 'B', NAME_B, targetReason(prep));
  if (nMax < 1) return infeasible(prep, 'B', NAME_B, 'not even one storey fits under the 16 m cap at these floor heights');
  let reason = '';
  for (let n = nMax; n >= 1; n--) {
    let best: { built: import('./common').Built } | null = null;
    let narrowed = false;
    for (const W of WINDOWS) {
      for (const opt of regimeOptions(prep, stack(n))) {
        let skip = false;
        const r = solve(prep, opt, (E, uv) => {
          if (!Number.isFinite(W)) return courtFamilies(prep, E, uv);
          // on a wide plot, a court building on a stretch of the frontage W m long, centred on the anchor edge
          if (uv.v1 - uv.v0 <= W + 1) {
            skip = true;
            return 'window wider than the plot';
          }
          const vm = clamp(prep.eg[prep.frame.edge].len / 2, uv.v0 + W / 2, uv.v1 - W / 2);
          const Ew = P.intersection(E, uvRect(prep.frame, uv.u0 - 1, uv.u1 + 1, vm - W / 2, vm + W / 2));
          if (!Ew.length) return 'no space in the window';
          return courtFamilies(prep, Ew, uvBounds(prep.frame, Ew));
        });
        if (skip) continue;
        if ('reason' in r) {
          if (Number.isFinite(W) && reason) continue; // keep the full-width reason
          reason = r.reason;
          continue;
        }
        if (!best || r.built.gfa > best.built.gfa + 0.5) best = r;
        narrowed = Number.isFinite(W);
      }
      if (best) break;
    }
    if (best) {
      const b = best.built;
      const u = b.family?.startsWith('U');
      const name = u ? NAME_B : 'B · L + side court';
      const notes = [
        u
          ? `Front wing on ${prep.frame.label}, a rear wing and a side wing round a planted court ≥ ${MIN_COURT} m deep.`
          : `No U-shaped court fits: a front wing on ${prep.frame.label} with a side wing and a planted side court ≥ ${MIN_COURT} m across.`,
      ];
      if (narrowed) notes.push('Built on part of the frontage: across the full width even the smallest court building is over the limits.');
      return assemble(prep, 'B', name, b, notes);
    }
  }
  return infeasible(prep, 'B', NAME_B, reason || 'no court fits');
}
