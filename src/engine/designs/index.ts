/**
 * All design generators for one input: A (+ A_low for residential), B, C, and D (separate buildings) where
 * the plot holds more than one capped building. Never throws: a generator that
 * fails becomes an 'infeasible' design carrying the error message.
 *
 * BMA 53 / 52(6) wrapper: a building whose road-facing side is ≤ 1/8 of its perimeter (or a landlocked
 * plot) needs the 52(6) front open space and a 6 m access road, which the tool can't model. Residential
 * ≤ 3 storeys is exempt, so residential designs are kept to 3 storeys there; shop and office are infeasible.
 */
import type { Design, DesignId } from '../../types';
import { isCommercial, isResidential } from '../../rules/zone';
import { type GenInput, type Prep, frontageOk, infeasible, prepare, subjectTo526 } from './common';
import { NAME_A, NAME_A_LOW, designA, designALow } from './a';
import { NAME_B, designB } from './b';
import { NAME_C, designC } from './c';
import { NAME_D, designDOrWhy } from './d';

export type { GenInput } from './common';

const NAMES: Record<DesignId, string> = { A: NAME_A, A_low: NAME_A_LOW, B: NAME_B, C: NAME_C, D: NAME_D };

const LANDLOCKED_COMMERCIAL =
  'no public-road frontage: a shop or office must have its road side > 1/8 of its perimeter (BMA 53), ' +
  'otherwise BMA 52(6) needs a ≥ 6 m front open space and a ≥ 6 m internal road to a public way, which the tool cannot model';
const SHORT_FRONTAGE =
  "the building's road-facing side is not more than 1/8 of its perimeter (BMA 53), so BMA 52(6) applies: a ≥ 6 m front open space " +
  'and a ≥ 6 m internal road to a public way, which the tool cannot model';

function guarded(prep: Prep | null, id: DesignId, fn: () => Design | null): Design | null {
  try {
    return fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return infeasible(prep, id, NAMES[id], `generator error: ${msg}`);
  }
}

/** Apply the BMA 53 / 52(6) rule to a generator (retry at ≤ 3 storeys for residential). */
function withFrontage(prep: Prep, id: DesignId, gen: (nCap: number) => Design | null): Design | null {
  const res = isResidential(prep.type);
  if (prep.landlocked && isCommercial(prep.type)) return infeasible(prep, id, NAMES[id], LANDLOCKED_COMMERCIAL);
  const cap0 = prep.landlocked && res ? 3 : Infinity;
  const d = gen(cap0);
  if (!d || d.status !== 'ok') return d;
  if (prep.landlocked && res) {
    d.notes.push('No road frontage: kept to ≤ 3 storeys, which BMA 52(6) exempts for residential buildings.');
    return d;
  }
  if (frontageOk(prep, d.footprint) || !subjectTo526(prep.type, d.floors.length, d.height)) return d;
  if (res && d.floors.length > 3) {
    const d2 = gen(3);
    if (!d2 || d2.status !== 'ok') return d2;
    if (frontageOk(prep, d2.footprint) || !subjectTo526(prep.type, d2.floors.length, d2.height)) {
      d2.notes.push('Kept to 3 storeys: its road side is ≤ 1/8 of its perimeter, and BMA 52(6) exempts residential ≤ 3 storeys.');
      return d2;
    }
  }
  return infeasible(prep, id, d.name, SHORT_FRONTAGE, d.regime);
}

/** Filled by generateDesigns: why there is no design D, when the use cap is what limits the plot. */
export interface DesignsMeta {
  splitNote?: string;
}

export function generateDesigns(gin: GenInput, meta?: DesignsMeta): Design[] {
  let prep: Prep;
  try {
    prep = prepare(gin);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return (['A', 'B', 'C'] as DesignId[]).map((id) => infeasible(null, id, NAMES[id], `generator error: ${msg}`));
  }
  const out: Design[] = [];
  const a = guarded(prep, 'A', () => withFrontage(prep, 'A', (n) => designA(prep, n)));
  if (a) out.push(a);
  if (prep.type === 'residential' && !(a && a.status === 'ok' && a.regime === 'R1')) {
    const low = guarded(prep, 'A_low', () => withFrontage(prep, 'A_low', (n) => designALow(prep, n)));
    if (low && low.status === 'ok') out.push(low);
  }
  const b = guarded(prep, 'B', () => withFrontage(prep, 'B', (n) => designB(prep, n)));
  if (b) out.push(b);
  const c = guarded(prep, 'C', () => withFrontage(prep, 'C', (n) => designC(prep, n)));
  if (c) out.push(c);
  // D · separate buildings: only when the plot holds more than one capped building (shown only when it works;
  // otherwise, when the use cap binds, the reason goes to meta.splitNote for the UI)
  let why: string | null = null;
  const d = guarded(prep, 'D', () => {
    const o = designDOrWhy(prep, (g) => {
      const p = prepare(g);
      return withFrontage(p, 'A', (n) => designA(p, n));
    });
    if (typeof o === 'string') why = o;
    return typeof o === 'string' ? null : o;
  });
  if (d && d.status === 'ok') out.push(d);
  else if (meta && why) meta.splitNote = why;
  return out;
}
