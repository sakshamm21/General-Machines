/**
 * Flats and parking from floor plates (v2, G3). Pure: no DOM, no map.
 *
 * A floor's net (sellable) area is its plate × the net-to-gross efficiency; corridors, stairs, the lift and
 * the lobby are the rest. Flats of the mix are fitted floor by floor into that net area, keeping the building's
 * running mix as close as possible to the target shares. Parking follows BMA 2544 cl. 83–85.
 */
import type { BuildingType, FlatType, FlatTypeId } from '../types';

export type FlatCounts = Record<FlatTypeId, number>;

export interface FloorFlats {
  /** sellable area available on the floor: plate × efficiency */
  net: number;
  counts: FlatCounts;
  flats: number;
  /** Σ flats × size: what is actually sold on the floor (≤ net) */
  sellable: number;
}

export interface FlatFit {
  floors: FloorFlats[];
  counts: FlatCounts;
  flats: number;
  net: number;
  sellable: number;
}

export const FLAT_IDS: FlatTypeId[] = ['studio', 'one', 'two'];
const zero = (): FlatCounts => ({ studio: 0, one: 0, two: 0 });

/** Shares normalised to sum 1 over types with a usable size; all-zero shares fall back to equal shares. */
function normalise(mix: FlatType[]): { id: FlatTypeId; size: number; share: number }[] {
  const ok = mix.filter((m) => Number.isFinite(m.size) && m.size >= 10);
  if (!ok.length) return [];
  const tot = ok.reduce((s, m) => s + Math.max(0, m.share), 0);
  return ok.map((m) => ({ id: m.id, size: m.size, share: tot > 0 ? Math.max(0, m.share) / tot : 1 / ok.length }));
}

/** Average flat size of the mix (share-weighted), m². */
export function averageFlat(mix: FlatType[]): number {
  const n = normalise(mix);
  return n.reduce((s, m) => s + m.share * m.size, 0);
}

/**
 * Fit flats into each floor plate. Per floor: n = floor(net / average size) flats, split between types by the
 * building's cumulative target (largest remainder, so rounding never drifts), then trimmed until they fit the
 * net area and topped up with whatever still fits. Every floor's sellable area is ≤ its net area.
 */
export function fitFlats(plates: number[], efficiency: number, mix: FlatType[]): FlatFit {
  const types = normalise(mix);
  const eff = Math.min(1, Math.max(0, efficiency));
  const counts = zero();
  const floors: FloorFlats[] = [];
  let net = 0;
  let sellable = 0;
  let flatsSoFar = 0;
  const avg = types.reduce((s, m) => s + m.share * m.size, 0);
  const bySizeDesc = [...types].sort((a, b) => b.size - a.size);
  const smallest = types.length ? Math.min(...types.map((m) => m.size)) : Infinity;

  for (const plate of plates) {
    const fNet = Math.max(0, plate) * eff;
    const c = zero();
    if (types.length && avg > 0) {
      const n = Math.floor(fNet / avg + 1e-9);
      // largest remainder on the cumulative target, so the building total tracks the shares
      const target = types.map((m) => ({ m, want: m.share * (flatsSoFar + n) - counts[m.id] }));
      let left = n;
      for (const t of target) {
        const k = Math.max(0, Math.floor(t.want + 1e-9));
        c[t.m.id] = Math.min(k, left);
        left -= c[t.m.id];
      }
      target.sort((a, b) => (b.want - Math.floor(b.want + 1e-9)) - (a.want - Math.floor(a.want + 1e-9)));
      for (const t of target) {
        if (left <= 0) break;
        c[t.m.id] += 1;
        left -= 1;
      }
      const used = () => types.reduce((s, m) => s + c[m.id] * m.size, 0);
      // trim: drop the largest flats first until the floor fits
      for (const m of bySizeDesc) {
        while (c[m.id] > 0 && used() > fNet + 1e-6) c[m.id] -= 1;
      }
      // top up: add the type furthest below its share that still fits
      for (let guard = 0; guard < 500 && fNet - used() >= smallest - 1e-6; guard++) {
        const total = flatsSoFar + FLAT_IDS.reduce((s, id) => s + c[id], 0) + 1;
        const room = fNet - used();
        const pick = types
          .filter((m) => m.size <= room + 1e-6)
          .map((m) => ({ m, gap: m.share * total - (counts[m.id] + c[m.id]) }))
          .sort((a, b) => b.gap - a.gap)[0];
        if (!pick) break;
        c[pick.m.id] += 1;
      }
    }
    const flats = FLAT_IDS.reduce((s, id) => s + c[id], 0);
    const fSell = types.reduce((s, m) => s + c[m.id] * m.size, 0);
    for (const id of FLAT_IDS) counts[id] += c[id];
    flatsSoFar += flats;
    net += fNet;
    sellable += fSell;
    floors.push({ net: fNet, counts: c, flats, sellable: fSell });
  }
  return { floors, counts, flats: flatsSoFar, net, sellable };
}

/** BMA 2544 cl. 83(3), 84(3): flats of 60 m² or more need one space each. */
export const PARKING_FLAT_MIN = 60;
/** cl. 83(6), 83(18): offices and commercial buildings with ≥ 300 m² of usable area; cl. 84(6), 84(18): 1 space per 60 m². */
export const PARKING_USABLE_MIN = 300;
export const PARKING_M2_PER_SPACE = 60;

export interface Parking {
  /** spaces required on the reading the tool uses */
  spaces: number;
  /** spaces on the stricter reading, where it differs (residential: every flat once any flat is ≥ 60 m²) */
  strict?: number;
  basis: string;
}

/**
 * Parking required (cl. 83–85). Residential: 1 space per flat of 60 m² or more, read per flat (flats under
 * 60 m² need none); the stricter reading (any flat ≥ 60 m² brings every flat under 84(3)) is reported
 * alongside. Shop and office: usable area (net, cl. 83 last ¶ excludes toilets, lifts and the like) ≥ 300 m²
 * → 1 space per 60 m², fractions rounded up (cl. 85). Houses: not a cl. 83 type.
 */
export function parkingRequired(type: BuildingType, fit: FlatFit | null, usable: number, mix: FlatType[]): Parking {
  if (type === 'residential' && fit) {
    const big = mix.filter((m) => m.size >= PARKING_FLAT_MIN).map((m) => m.id);
    const spaces = big.reduce((s, id) => s + fit.counts[id], 0);
    const strict = spaces > 0 ? fit.flats : 0;
    return {
      spaces,
      ...(strict !== spaces ? { strict } : {}),
      basis: spaces > 0 ? `1 per flat of ${PARKING_FLAT_MIN} m² or more` : `no flat reaches ${PARKING_FLAT_MIN} m²`,
    };
  }
  if (type === 'shop' || type === 'office') {
    if (usable < PARKING_USABLE_MIN) return { spaces: 0, basis: `usable area under ${PARKING_USABLE_MIN} m²` };
    return { spaces: Math.ceil(usable / PARKING_M2_PER_SPACE - 1e-9), basis: `1 per ${PARKING_M2_PER_SPACE} m² of usable area` };
  }
  return { spaces: 0, basis: type === 'house' ? 'houses are not a cl. 83 type' : 'not modelled for this type' };
}
