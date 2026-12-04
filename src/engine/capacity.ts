/**
 * Capacity and the binding constraint (architecture §6, R6). Pure TypeScript.
 *
 * For N storeys (1 … the most that fit under 16 m at the assumed floor heights):
 * - FAR (not houses): far × A
 * - use cap: plan 31/32 or ordinance 5(12); ศ.2 shop 2,000 m² with a ≥ 16 m frontage on a ≥ 16 m road
 * - open space, both conditions coupled: F ≤ (1 − r52) A (BMA 52) and A − F ≥ osr × GFA (plan; not houses).
 *   With N equal floors: F ≤ min((1 − r52) A, A / (1 + osr N)), GFA = N F
 * - envelope: Σ over storeys of the slice area at each storey's top, in the regime that building implies
 * total(N) = the smallest; the best N is the fewest storeys that reach the largest total.
 */
import type {
  Assumptions,
  BuildingType,
  Capacity,
  CapacityRow,
  Envelope,
  RegimeId,
  ZoneId,
} from '../types';
import * as P from '../geo/poly';
import {
  CLAUSE,
  CLEARANCE_CLIFF,
  ROOF_ALLOWANCE,
  WIDE_FRONTAGE,
  WIDE_ROAD,
  ZONES,
  farApplies,
  maxStoreys,
  openSpaceRatio,
  r1Height,
  setbackClass,
  storeyLevels,
  upperFloorHeight,
  useCap,
} from '../rules/zone';
import { typeLabel } from '../rules/buildingTypes';
import { edgeGeoms, normaliseInput, sliceAreaAt, type EnvelopeInput } from './envelope';

// ---------------------------------------------------------------- storeys

export interface StoreyPlan {
  ground: number;
  upper: number;
  roofType: Assumptions['roof'];
  roof: number;
  /** most storeys under 16 m incl. the roof allowance */
  maxN: number;
  /** [z0, z1] per storey for n storeys */
  levels(n: number): [number, number][];
  /** top of the top storey (= roof deck / top of the top-storey wall, BMA def. 101) */
  roofDeck(n: number): number;
  /** highest point incl. parapet / ridge (ordinance 5(17), BMA def. 5(7)) */
  height(n: number): number;
}

export function storeyPlan(type: BuildingType, a: Assumptions): StoreyPlan {
  const ground = a.groundFloor;
  const upper = upperFloorHeight(type, a);
  const roof = ROOF_ALLOWANCE[a.roof];
  const deck = (n: number) => (n <= 0 ? 0 : ground + (n - 1) * upper);
  return {
    ground,
    upper,
    roofType: a.roof,
    roof,
    maxN: maxStoreys(ground, upper, roof),
    levels: (n) => storeyLevels(n, ground, upper),
    roofDeck: deck,
    height: (n) => (n <= 0 ? 0 : deck(n) + roof),
  };
}

// ---------------------------------------------------------------- limits

/** Plot frontage test for the ศ.2 2,000 m² shop cap (plan 32(12), 36(3)): ≥ 16 m along one road ≥ 16 m wide. */
export function wideFrontage(input: EnvelopeInput): boolean {
  const { ring, edges } = normaliseInput(input.ring, input.edges);
  if (ring.length < 3) return false;
  const byRoad = new Map<string, number>();
  for (const e of edgeGeoms(ring, edges, input.site)) {
    if (e.kind !== 'road' || !(e.width >= WIDE_ROAD)) continue;
    byRoad.set(e.roadKey, (byRoad.get(e.roadKey) ?? 0) + e.len);
  }
  for (const L of byRoad.values()) if (L >= WIDE_FRONTAGE - 1e-6) return true;
  return false;
}

export interface OpenSpaceLimit {
  /** BMA 52: F ≤ (1 − r52) A */
  fBma: number;
  /** plan OSR: F ≤ A / (1 + osr N) (Infinity for houses) */
  fOsr: number;
  fMax: number;
  gfa: number;
  r52: number;
  osr: number | null;
}

export function openSpaceLimit(type: BuildingType, zone: ZoneId, A: number, n: number): OpenSpaceLimit {
  const r52 = openSpaceRatio(type);
  const osr = farApplies(type) ? ZONES[zone].osr : null;
  const fBma = (1 - r52) * A;
  const fOsr = osr === null ? Infinity : A / (1 + osr * n);
  const fMax = Math.min(fBma, fOsr);
  return { fBma, fOsr, fMax, gfa: n * fMax, r52, osr };
}

/**
 * Largest GFA that keeps a building of n storeys and the given heights in setback class 1
 * (BMA 50 ¶2 exemption / "not large"); 0 if class 1 is impossible at that height.
 */
export function class1GfaLimit(type: BuildingType, n: number, height: number, roofDeck: number): number {
  if (height > r1Height(type) + 1e-9) return 0;
  const ok = (g: number) => setbackClass(type, n, height, g, roofDeck) === 1;
  if (!ok(0)) return 0;
  if (ok(1e7)) return Infinity;
  let lo = 0;
  let hi = 1e7;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return Math.round(lo * 1000) / 1000;
}

export interface EnvelopeGfa {
  storeys: number;
  regime: RegimeId | null;
  height: number;
  roofDeck: number;
  /** slice area at each storey's top */
  floors: number[];
  gfa: number;
  /** R1 only: the GFA that keeps the building in class 1 */
  classLimit?: number;
}

/** Envelope GFA for n storeys in a given regime (no regime logic). */
export function envelopeGfaIn(env: Envelope | undefined, plan: StoreyPlan, n: number): number[] {
  if (!env) return [];
  return plan.levels(n).map(([, z1]) => sliceAreaAt(env, z1));
}

export interface PerStorey {
  n: number;
  height: number;
  roofDeck: number;
  regime: RegimeId | null;
  env: number;
  envFloors: number[];
  classLimit: number;
  os: OpenSpaceLimit;
  total: number;
  binding: CapacityRow['id'];
}

const ORDER: CapacityRow['id'][] = ['usecap', 'far', 'openspace', 'envelope'];

function minOf(vals: Record<CapacityRow['id'], number>): { total: number; id: CapacityRow['id'] } {
  let id: CapacityRow['id'] = 'envelope';
  let total = Infinity;
  for (const k of ORDER) {
    if (vals[k] < total - 0.01) {
      total = vals[k];
      id = k;
    }
  }
  return { total, id };
}

/** Per-storey-count analysis (exported for the designs and the UI). */
export function perStorey(
  input: EnvelopeInput,
  zone: ZoneId,
  envelopes: Partial<Record<RegimeId, Envelope>>,
): PerStorey[] {
  const { type, assumptions } = input;
  const A = Math.abs(P.ringArea(input.ring));
  const plan = storeyPlan(type, assumptions);
  const uc = useCap(type, zone, type === 'shop' && zone === 'S2' ? wideFrontage(input) : false);
  const far = farApplies(type) ? ZONES[zone].far * A : Infinity;
  const cap = !uc.permitted ? 0 : uc.cap ?? Infinity;
  const out: PerStorey[] = [];
  for (let n = 1; n <= plan.maxN; n++) {
    const height = plan.height(n);
    const roofDeck = plan.roofDeck(n);
    const os = openSpaceLimit(type, zone, A, n);
    const base = { usecap: cap, far, openspace: os.gfa };
    // candidate regimes for this height: R1 (kept within the class 1 GFA limit) and R2 / R3 by height
    const cands: { regime: RegimeId; floors: number[]; env: number; classLimit: number }[] = [];
    const lim1 = envelopes.R1 ? class1GfaLimit(type, n, height, roofDeck) : 0;
    if (envelopes.R1 && lim1 > 0) {
      const floors = envelopeGfaIn(envelopes.R1, plan, n);
      cands.push({ regime: 'R1', floors, env: floors.reduce((s, x) => s + x, 0), classLimit: lim1 });
    }
    const r23: RegimeId = height > CLEARANCE_CLIFF ? 'R3' : 'R2';
    if (envelopes[r23]) {
      const floors = envelopeGfaIn(envelopes[r23], plan, n);
      cands.push({ regime: r23, floors, env: floors.reduce((s, x) => s + x, 0), classLimit: Infinity });
    }
    let best: PerStorey | null = null;
    for (const c of cands) {
      const { total, id } = minOf({ ...base, envelope: Math.min(c.env, c.classLimit) });
      if (!best || total > best.total + 0.01) {
        best = {
          n,
          height,
          roofDeck,
          regime: c.regime,
          env: c.env,
          envFloors: c.floors,
          classLimit: c.classLimit,
          os,
          total,
          binding: id,
        };
      }
    }
    if (!best) {
      const { total, id } = minOf({ ...base, envelope: 0 });
      best = { n, height, roofDeck, regime: null, env: 0, envFloors: [], classLimit: Infinity, os, total, binding: id };
    }
    out.push(best);
  }
  return out;
}

const m2 = (x: number) => `${Math.round(x).toLocaleString('en-US')} m²`;
const m21 = (x: number) => `${(Math.round(x * 10) / 10).toLocaleString('en-US', { minimumFractionDigits: 1 })} m²`;

export function computeCapacity(
  input: EnvelopeInput,
  zone: ZoneId,
  envelopes: Partial<Record<RegimeId, Envelope>>,
): Capacity {
  const { type } = input;
  const A = Math.abs(P.ringArea(input.ring));
  const wide = type === 'shop' && zone === 'S2' ? wideFrontage(input) : false;
  const uc = useCap(type, zone, wide);
  const farOk = farApplies(type);
  const z = ZONES[zone];

  const farRow: CapacityRow = {
    id: 'far',
    label: farOk ? `Floor area ratio ${z.far} : 1` : 'Floor area ratio (houses exempt)',
    gfa: farOk ? z.far * A : null,
    clause: CLAUSE.far[zone],
    note: farOk ? `${z.far} × ${m21(A)} plot` : 'Detached houses are exempt from FAR and OSR',
    binding: false,
  };
  const capRow: CapacityRow = {
    id: 'usecap',
    label: uc.permitted ? `Use cap: ${typeLabel(type)}` : `${typeLabel(type)}: not permitted`,
    gfa: uc.permitted ? uc.cap : 0,
    clause: uc.clause,
    note: !uc.permitted
      ? uc.reason
      : uc.cap === null
        ? 'No floor-area cap for a detached house'
        : type === 'shop' && zone === 'S2'
          ? wide
            ? '2,000 m²: the plot has ≥ 16 m of frontage on a road ≥ 16 m wide (cl. 36(3))'
            : '1,000 m²; 2,000 m² needs ≥ 16 m of frontage on a road ≥ 16 m wide (cl. 36(3))'
          : type === 'shop' || type === 'office'
            ? 'Applied to total floor area (the law says operating area: conservative)'
            : undefined,
    binding: false,
  };

  if (!uc.permitted) {
    capRow.binding = true;
    return {
      rows: [capRow, farRow],
      maxGfa: 0,
      bindingId: 'usecap',
      bestFloors: 0,
      note: uc.reason,
    };
  }

  const per = perStorey(input, zone, envelopes);
  const plan = storeyPlan(type, input.assumptions);
  if (per.length === 0) {
    const envRow: CapacityRow = {
      id: 'envelope',
      label: 'Allowed envelope',
      gfa: 0,
      clause: CLAUSE.height,
      note: `Not even one storey fits under 16 m (ground ${plan.ground} m + roof ${plan.roof} m)`,
      binding: true,
    };
    return { rows: [capRow, farRow, envRow], maxGfa: 0, bindingId: 'envelope', bestFloors: 0 };
  }

  let maxTotal = -Infinity;
  for (const p of per) maxTotal = Math.max(maxTotal, p.total);
  const best = per.find((p) => p.total >= maxTotal - 0.01)!;

  // open space row: the most it allows (at the most storeys), or its value at the best N when it binds
  const osTop = per[per.length - 1];
  const osAt = best.binding === 'openspace' ? best : osTop;
  const os = osAt.os;
  const osNote =
    os.osr === null
      ? `Footprint ≤ ${Math.round((1 - os.r52) * 100)} % of the plot (BMA 52) = ${m21(os.fBma)}; × ${osAt.n} storeys`
      : `Footprint ≤ min(${Math.round((1 - os.r52) * 100)} % of the plot = ${m21(os.fBma)}, ` +
        `A / (1 + ${(os.osr * 100).toFixed(os.osr * 100 % 1 ? 1 : 0)} % × ${osAt.n}) = ${m21(os.fOsr)}); × ${osAt.n} storeys`;
  const osRow: CapacityRow = {
    id: 'openspace',
    label: os.osr === null ? 'Open space (BMA 52)' : 'Open space (BMA 52 + plan OSR)',
    gfa: osAt.os.gfa,
    clause: os.osr === null ? CLAUSE.openSpace : `${CLAUSE.openSpace}; ${CLAUSE.osr[zone]}`,
    note: osNote,
    binding: false,
  };

  // envelope row: the most it allows over N, or its value at the best N when it binds
  let envAt = best;
  if (best.binding !== 'envelope') {
    for (const p of per) if (Math.min(p.env, p.classLimit) > Math.min(envAt.env, envAt.classLimit) + 0.01) envAt = p;
  }
  const envG = Math.min(envAt.env, envAt.classLimit);
  const regimeNote = (r: RegimeId | null) =>
    r === 'R1'
      ? 'class 1 setbacks'
      : r === 'R2'
        ? 'class 2 setbacks, ≤ 15 m'
        : r === 'R3'
          ? 'class 2 setbacks, > 15 m: 2 m clearance'
          : 'no envelope';
  const fl = envAt.envFloors;
  const same = fl.length > 0 && fl.every((x) => Math.abs(x - fl[0]) < 0.05);
  const envRow: CapacityRow = {
    id: 'envelope',
    label: 'Allowed envelope',
    gfa: envG,
    clause: `${CLAUSE.setback}–55; ${CLAUSE.height}`,
    note:
      `${envAt.n} storey${envAt.n > 1 ? 's' : ''} (${envAt.height.toFixed(1)} m incl. roof, ${regimeNote(envAt.regime)}): ` +
      (same ? `${envAt.n} × ${m21(fl[0])}` : fl.map((x) => Math.round(x)).join(' + ')) +
      (envAt.classLimit < envAt.env ? `; kept ≤ ${m2(envAt.classLimit)} to stay class 1` : ''),
    binding: false,
  };

  const rows = [capRow, farRow, osRow, envRow];
  for (const r of rows) r.binding = r.id === best.binding;

  // the 15 m cliff (BMA 55): above 15 m the clearance doubles
  let note: string | undefined;
  const r2 = per.filter((p) => p.regime === 'R2');
  const r3 = per.filter((p) => p.regime === 'R3');
  if (r2.length && r3.length) {
    const b2 = r2.reduce((a, b) => (b.total > a.total + 0.01 ? b : a));
    const b3 = r3.reduce((a, b) => (b.total > a.total + 0.01 ? b : a));
    if (b2.total >= b3.total - 0.01) {
      const f2 = envelopes.R2?.groundArea ?? 0;
      const f3 = envelopes.R3?.groundArea ?? 0;
      note =
        `15 m cliff: above 15 m the clearance doubles to 2 m (BMA 55), so each floor shrinks from ${m21(f2)} to ${m21(f3)}. ` +
        `${b3.n} storeys (${b3.height.toFixed(1)} m) allow ${m2(b3.total)}, no more than ${b2.n} storey${b2.n > 1 ? 's' : ''} under 15 m (${m2(b2.total)}).`;
    }
  }

  return { rows, maxGfa: Math.max(0, maxTotal), bindingId: best.binding, bestFloors: best.n, note };
}
