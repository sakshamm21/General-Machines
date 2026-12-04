/**
 * The rule table: every number the engine and the checker use, with its clause.
 * Source: docs/research/khaosan-rules.md (Thai primary texts in docs/research/data/text/).
 * Pure data + tiny pure functions. Both the envelope engine and the independent checker read
 * the numbers from here; neither re-derives them.
 *
 * Instruments
 * - "Plan" = Ministerial Regulation, Bangkok Comprehensive Plan 2556 (2013), zone ศ.1 cl. 31 / ศ.2 cl. 32
 * - "Ord." = BMA ordinance, Outer Rattanakosin sub-area 1, 2530 (1987), official Gazette numbering
 * - "BMA"  = BMA Building Control Ordinance 2544 (2001)
 */
import type { BuildingType, ZoneId } from '../types';

export const CLAUSE = {
  far: { S1: 'Plan 2013 cl. 31', S2: 'Plan 2013 cl. 32' },
  osr: { S1: 'Plan 2013 cl. 31', S2: 'Plan 2013 cl. 32' },
  planted: { S1: 'Plan 2013 cl. 31', S2: 'Plan 2013 cl. 32' },
  residentialCap: { S1: 'Plan 2013 cl. 31(11)', S2: 'Plan 2013 cl. 32(11)' },
  shopCap: { S1: 'Plan 2013 cl. 31(12)', S2: 'Plan 2013 cl. 32(12), 36(3)' },
  officeCap: 'Ord. 2530 cl. 5(12)',
  hotel: 'Ord. 2530 cl. 5(4)',
  rowhouse: 'Ord. 2530 cl. 5(10)',
  height: 'Ord. 2530 cl. 5(17); BMA 2544 def. 5(7)',
  twoToOne: 'BMA 2544 cl. 49',
  setback: 'BMA 2544 cl. 50',
  splay: 'BMA 2544 cl. 51',
  openSpace: 'BMA 2544 cl. 52',
  frontOpenSpace: 'BMA 2544 cl. 52(6), 53',
  rear: 'BMA 2544 cl. 52(7)',
  openings: 'BMA 2544 cl. 54',
  clearance: 'BMA 2544 cl. 55',
  canal: 'Plan 2013 cl. 40',
  large: 'BMA 2544 def. 101',
  parking: 'BMA 2544 cl. 83–84',
} as const;

export const ZONES: Record<ZoneId, { label: string; far: number; osr: number }> = {
  S1: { label: 'ศ.1', far: 3, osr: 0.1 },
  S2: { label: 'ศ.2', far: 4, osr: 0.075 },
};

/** Planted share of the open space provided (A − F), D28. */
export const PLANTED_SHARE = 0.5;

/** Height cap, measured from road level to the highest point incl. parapet / ridge. */
export const H_MAX = 16;

/** Roof allowance on top of the top storey. */
export const ROOF_ALLOWANCE = { flat: 1.0, pitched: 2.5 } as const;

// ---------------------------------------------------------------- BMA 50 road setbacks

/** 1 = all buildings (cl. 50 ¶1); 2 = > 2 storeys or > 8 m, commercial, large, ... (cl. 50 ¶2). */
export type SetbackClass = 1 | 2;

/**
 * Setback from the plot's road edge (= the right-of-way line), metres.
 * Class 1: road < 6 m → 3 m from the centreline = 3 − w/2 from the edge; otherwise none.
 * Class 2: road < 10 m → 6 m from the centreline = 6 − w/2; 10–20 m → w/10; > 20 m → 2 m.
 */
export function roadSetback(w: number, cls: SetbackClass): number {
  if (!(w > 0)) w = 0;
  if (cls === 1) return w < 6 ? Math.max(0, 3 - w / 2) : 0;
  if (w < 10) return Math.max(0, 6 - w / 2);
  if (w <= 20) return w / 10;
  return 2;
}

// ---------------------------------------------------------------- BMA 55 clearance

/** All-round clear space from every plot boundary: 1 m if building ≤ 15 m, 2 m if > 15 m. */
export function clearance(buildingHeight: number): number {
  return buildingHeight > 15 ? 2 : 1;
}
export const CLEARANCE_CLIFF = 15;

// ---------------------------------------------------------------- BMA 54 openings

/**
 * Distance a façade with openings must keep from a private boundary:
 * 2 m for storeys 1–2 and ≤ 9 m; 3 m from storey 3 upward OR above 9 m (whichever starts lower).
 * `storey` is 1-based.
 */
export function openingsDistance(storey: number, zTop: number): number {
  return storey >= 3 || zTop > 9 ? 3 : 2;
}
/** Height above which the 3 m openings distance applies, given the start of storey 3. */
export function openingsBreak(storey3Start: number): number {
  return Math.min(storey3Start, 9);
}

// ---------------------------------------------------------------- BMA 51 splay

/** Corner splay applies when the corner angle < 135° and at least one road is 3–8 m wide (D20). */
export function splayApplies(w1: number, w2: number, interiorAngleDeg: number): boolean {
  const narrow = (w: number) => w >= 3 && w <= 8;
  return interiorAngleDeg < 135 && (narrow(w1) || narrow(w2));
}
/** Splay line length (m): the cut at equal angles to both road lines. */
export const SPLAY_LENGTH = 4;
/** Leg length along each road edge for an isosceles cut of SPLAY_LENGTH at angle θ (deg). */
export function splayLeg(interiorAngleDeg: number): number {
  const half = ((interiorAngleDeg / 2) * Math.PI) / 180;
  return SPLAY_LENGTH / 2 / Math.sin(half);
}

// ---------------------------------------------------------------- Plan 40 canal strip

export function canalStrip(canalWidth: number): number {
  return canalWidth < 10 ? 3 : 6;
}

// ---------------------------------------------------------------- BMA 52 open space / 52(7) rear

/** Minimum open space as a share of the land (BMA 52): residential 30 %, other 10 %. */
export function openSpaceRatio(type: BuildingType): number {
  return type === 'residential' || type === 'house' ? 0.3 : 0.1;
}

/** Uncovered rear walkway width for commercial buildings (shop, office), applied on every neighbour edge (D26). */
export const REAR_WALKWAY = 2;
export function needsRearWalkway(type: BuildingType): boolean {
  return type === 'shop' || type === 'office';
}

// ---------------------------------------------------------------- BMA 49 2:1

/** Max height at horizontal distance d from the opposite right-of-way line. */
export function twoToOneHeight(d: number): number {
  return 2 * d;
}
/** Roads further than this from the plot can't bind (D13c). */
export const TWO_TO_ONE_RADIUS = 60;

// ---------------------------------------------------------------- use caps

export interface UseCap {
  permitted: boolean;
  cap: number | null; // m² GFA; null = none
  clause: string;
  reason?: string;
}

/**
 * Use cap for a type in a zone. `wideFrontage` = the plot has a side ≥ 16 m on a road with
 * ≥ 16 m right-of-way (plan 36(3)); only changes the ศ.2 shop cap (V3).
 */
export function useCap(type: BuildingType, zone: ZoneId, wideFrontage = false): UseCap {
  switch (type) {
    case 'residential':
      return { permitted: true, cap: 1000, clause: CLAUSE.residentialCap[zone] };
    case 'house':
      return { permitted: true, cap: null, clause: 'Plan 2013 cl. 31 (houses exempt from FAR/OSR)' };
    case 'shop':
      if (zone === 'S2' && wideFrontage) return { permitted: true, cap: 2000, clause: CLAUSE.shopCap.S2 };
      return { permitted: true, cap: 1000, clause: CLAUSE.shopCap[zone] };
    case 'office':
      return { permitted: true, cap: 300, clause: CLAUSE.officeCap };
    case 'hotel':
      return {
        permitted: false,
        cap: 0,
        clause: CLAUSE.hotel,
        reason:
          'New hotels are banned in Outer Rattanakosin sub-area 1, at any size (Ord. 2530 cl. 5(4)). ' +
          'The 2013 plan alone would allow up to 50 rooms in ศ.1. Existing Khaosan guesthouses predate 1987 ' +
          '(cl. 10–13 let them continue) or fall outside the Hotel Act.',
      };
  }
}

/** Frontage test for the ศ.2 2,000 m² shop cap: side ≥ 16 m on a road ≥ 16 m (plan 36(3)). */
export const WIDE_ROAD = 16;
export const WIDE_FRONTAGE = 16;

/** FAR / OSR apply to everything except detached and semi-detached houses. */
export function farApplies(type: BuildingType): boolean {
  return type !== 'house';
}

// ---------------------------------------------------------------- building classes

export const isCommercial = (t: BuildingType) => t === 'shop' || t === 'office';
export const isResidential = (t: BuildingType) => t === 'residential' || t === 'house';

/** Large building (BMA def. 101): > 2,000 m², or roof deck ≥ 15 m and > 1,000 m². */
export function isLarge(gfa: number, roofDeck: number): boolean {
  return gfa > 2000 || (roofDeck >= 15 && gfa > 1000);
}

/**
 * Setback class of a building (BMA 50): class 2 if > 2 storeys or > 8 m, commercial (shop, office)
 * or large; residential ≤ 3 storeys AND ≤ 10 m AND ≤ 1,000 m² is exempt (strict reading, D19).
 */
export function setbackClass(
  type: BuildingType,
  storeys: number,
  height: number,
  gfa: number,
  roofDeck: number,
): SetbackClass {
  if (isCommercial(type)) return 2;
  if (isResidential(type) && storeys <= 3 && height <= 10 && gfa <= 1000) return 1;
  if (storeys > 2 || height > 8) return 2;
  if (isLarge(gfa, roofDeck)) return 2;
  return 1;
}

/** Regime limits (architecture §5, R12). */
export const REGIMES = {
  R1: { cls: 1 as SetbackClass, clearance: 1, label: 'Class 1 (low-rise)' },
  R2: { cls: 2 as SetbackClass, clearance: 1, label: 'Class 2, ≤ 15 m' },
  R3: { cls: 2 as SetbackClass, clearance: 2, label: 'Class 2, > 15 m' },
};
/** Top of the R1 envelope: 10 m for residential (exempt ≤ 3 storeys & ≤ 10 m), 8 m otherwise. */
export function r1Height(type: BuildingType): number {
  return isResidential(type) ? 10 : 8;
}

// ---------------------------------------------------------------- parking (BMA 83–84)

/** Residential units ≥ 60 m² need 1 space each; smaller units none. */
export function parkingSpaces(type: BuildingType, units: number, unitSize: number): number {
  if (type !== 'residential') return 0;
  return unitSize >= 60 ? units : 0;
}

// ---------------------------------------------------------------- Thai land units

/** 1 rai = 1,600 m²; 1 ngan = 400 m²; 1 sq wah = 4 m². */
export function thaiUnits(m2: number): string {
  const rai = Math.floor(m2 / 1600);
  const ngan = Math.floor((m2 - rai * 1600) / 400);
  const wah = (m2 - rai * 1600 - ngan * 400) / 4;
  return `${rai} rai ${ngan} ngan ${wah.toFixed(1)} sq wah`;
}

// ---------------------------------------------------------------- storeys

export function upperFloorHeight(type: BuildingType, a: { upperResidential: number; upperCommercial: number }) {
  return isCommercial(type) ? a.upperCommercial : a.upperResidential;
}

/** Most storeys that fit under H_MAX with the roof allowance (R7.2). */
export function maxStoreys(ground: number, upper: number, roof: number, hMax = H_MAX): number {
  if (ground + roof > hMax) return 0;
  return Math.floor((hMax - roof - ground) / upper + 1e-9) + 1;
}

/** Floor-to-floor tops: [z0, z1] per storey. */
export function storeyLevels(n: number, ground: number, upper: number): [number, number][] {
  const out: [number, number][] = [];
  let z = 0;
  for (let i = 0; i < n; i++) {
    const h = i === 0 ? ground : upper;
    out.push([z, z + h]);
    z += h;
  }
  return out;
}
