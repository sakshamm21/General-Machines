/**
 * Shared contract between the pipeline, the engine, the design generators, the checker and the UI.
 * Change it only with care: every module codes against these shapes.
 *
 * Coordinates
 * - LonLat = [lon, lat] (WGS84), used by the map and the stored state.
 * - Pt = [x, y] local metres (x east, y north) from geo/project.ts, used by the engine.
 * - Rings are open (no repeated closing point). The stored plot ring is always CCW in local metres,
 *   so edge i runs from vertex i to vertex (i + 1) % n and its outward normal is on the right.
 */
import type { Pt, Ring, Shape } from './geo/poly';
import type { LonLat } from './geo/project';
import type * as GeoJSON from 'geojson';

export type { Pt, Ring, Shape, LonLat };

// ---------------------------------------------------------------- inputs

export type ZoneId = 'S1' | 'S2'; // ศ.1 (default) / ศ.2
export type BuildingType = 'residential' | 'house' | 'shop' | 'office' | 'hotel';
export type EdgeKind = 'road' | 'canal' | 'neighbour';
export type Openings = 'auto' | 'yes' | 'no';

export interface EdgeTag {
  kind: EdgeKind;
  /** id of the road / canal in SiteContext (road or canal edges), or 'custom' for a hand-tagged one */
  roadId?: string;
  /** display name, e.g. "Khao San Road" */
  name?: string;
  /** right-of-way width (road) or water width (canal), metres; user-editable */
  width?: number;
  /** where the width came from */
  widthSource?: WidthSource;
  /** openings setting; only meaningful on neighbour edges (D13b) */
  openings: Openings;
  /** true while the tag comes from auto-classification; false once the user overrides it */
  auto: boolean;
  /**
   * Design D only: the line between two buildings on the same plot (not a plot boundary). It takes the BMA 55
   * clearance and the BMA 54 window distance like a neighbour side, but no BMA 52(7) rear walkway.
   */
  internal?: boolean;
}

export type FlatTypeId = 'studio' | 'one' | 'two';

/** One flat type of the residential mix (v2, G3). */
export interface FlatType {
  id: FlatTypeId;
  label: string; // "Studio"
  size: number; // the flat's own (net) area, m²
  share: number; // share of the flats, 0–1 (normalised over the mix)
}

export interface Assumptions {
  groundFloor: number; // floor-to-floor, ground storey (default 3.5 m)
  upperResidential: number; // residential / house upper storeys (3.0 m)
  upperCommercial: number; // shop / office upper storeys (3.6 m)
  roof: 'flat' | 'pitched'; // flat = 1.0 m parapet, pitched = 2.5 m to ridge
  /** net-to-gross: share of each floor plate that is sellable or usable (the rest is corridor, stairs, lift, lobby) */
  efficiency: number; // 0.75
  /** residential flat mix (condo / apartment) */
  flatMix: FlatType[];
  targetGfa: number | null; // null = use the legal capacity
}

/**
 * Defaults (assumptions, editable in Settings): 75 % net-to-gross for a small building with one stair-and-lift
 * core and one corridor; flats of 28 / 35 / 55 m² at 30 / 50 / 20 %. The 2-bed is kept under 60 m², the size
 * from which BMA 2544 cl. 83(3) asks for a parking space per flat.
 */
export const DEFAULT_FLAT_MIX: FlatType[] = [
  { id: 'studio', label: 'Studio', size: 28, share: 0.3 },
  { id: 'one', label: '1-bed', size: 35, share: 0.5 },
  { id: 'two', label: '2-bed', size: 55, share: 0.2 },
];

export const DEFAULT_ASSUMPTIONS: Assumptions = {
  groundFloor: 3.5,
  upperResidential: 3.0,
  upperCommercial: 3.6,
  roof: 'flat',
  efficiency: 0.75,
  flatMix: DEFAULT_FLAT_MIX,
  targetGfa: null,
};

export interface State {
  /** plot ring, lon/lat, open, CCW in local metres (the store normalises on every set) */
  plot: LonLat[];
  /** one tag per plot edge, same order as the ring */
  edges: EdgeTag[];
  type: BuildingType;
  zone: ZoneId;
  assumptions: Assumptions;
}

// ---------------------------------------------------------------- site data

export type WidthSource = 'osm' | 'polygon' | 'gap_p25' | 'manual' | 'lanes' | 'class' | 'default' | 'user';

/** A public road (after the pipeline's whitelist and dual-carriageway merge), local metres. */
export interface RoadInfo {
  id: string;
  name: string;
  nameTh?: string;
  width: number;
  widthSource: WidthSource;
  /** centreline polyline(s) in local metres */
  lines: Pt[][];
}

export interface CanalInfo {
  id: string;
  name: string;
  width: number;
  lines: Pt[][];
}

/** What the engine needs from the site, in local metres. */
export interface SiteContext {
  roads: RoadInfo[];
  canals: CanalInfo[];
  /** Outer Rattanakosin sub-area 1 boundary ("rules valid here") */
  zone: Ring | null;
}

export interface Preset {
  id: string; // 'corner' | 'vacant'
  name: string;
  description: string;
  ring: LonLat[]; // open, CCW in local metres
  edges: EdgeTag[];
}

/** Everything loadSite() returns: raw GeoJSON (lon/lat) for map layers + engine context. */
export interface SiteData {
  geo: {
    buildings: GeoJSON.FeatureCollection; // props: id, height_m, levels|null, estimated, kind, name?
    roads: GeoJSON.FeatureCollection; // LineString; props: id, name, name_th?, highway, width_m, width_source
    canals: GeoJSON.FeatureCollection; // LineString; props: id, name, width_m
    water: GeoJSON.FeatureCollection; // Polygon water areas (display only)
    zone: GeoJSON.FeatureCollection; // Polygon, sub-area 1
  };
  ctx: SiteContext;
  presets: Preset[];
}

// ---------------------------------------------------------------- engine output

export type RegimeId = 'R1' | 'R2' | 'R3';

export type RuleId =
  | 'bma50_setback' // road setback by width class
  | 'bma51_splay' // corner splay
  | 'plan40_canal' // canal strip
  | 'bma54_openings' // window distance on neighbour edges set to "yes"
  | 'bma55_clearance' // all-round clearance 1 / 2 m
  | 'bma52_7_rear' // 2 m rear walkway (shop, office)
  | 'bma49_2to1' // 2:1 plane
  | 'ord5_17_height'; // 16 m cap

/** A horizontal band of the envelope: the same legal slice from z0 to z1. */
export interface Band {
  z0: number;
  z1: number;
  shape: Shape; // local metres
  area: number;
}

/** Area one rule removes from the plot (drawn as coloured ground hatching, V1). */
export interface RuleRegion {
  ruleId: RuleId;
  label: string; // "Setback from Khao San Road (1.47 m)"
  clause: string; // "BMA 2544 cl. 50"
  shape: Shape; // within the plot, local metres
  z0: number; // heights where the rule removes this region
  z1: number;
  /** m² of plot this rule removes on its own, at the height where it removes the most */
  areaAlone: number;
}

export interface Guide {
  kind: 'setback' | 'window' | 'splay' | 'canal' | 'rear';
  line: Pt[]; // local metres
  label: string;
}

export interface Envelope {
  regime: RegimeId;
  /** top of this regime's envelope (R1: 8 or 10, R2: 15, R3: 16) */
  hMax: number;
  bands: Band[]; // bottom to top, contiguous from 0 to hMax (a band may be empty)
  regions: RuleRegion[];
  guides: Guide[];
  /** the ground slice area (convenience) */
  groundArea: number;
}

export type CheckStatus = 'pass' | 'fail' | 'warn' | 'info' | 'na';

export interface CheckRow {
  id: string;
  label: string;
  status: CheckStatus;
  measured: string;
  limit: string;
  clause: string;
  explain: string;
}

export interface Floor {
  index: number; // 0 = ground
  z0: number;
  z1: number; // floor-to-floor top
  shape: Shape;
  area: number;
  use: string;
  /** sellable / usable area: area × efficiency */
  net?: number;
  /** residential: flats fitted on this floor, by type */
  flats?: Record<FlatTypeId, number>;
}

export interface Facade {
  a: Pt;
  b: Pt;
  floor: number;
  openings: boolean;
}

export type DesignId = 'A' | 'A_low' | 'B' | 'C' | 'D';

/**
 * One building of a multi-building design (D). For display (map, schedule) only: the checker never reads it
 * and finds the buildings again from the floor plates.
 */
export interface BuildingPart {
  floors: Floor[];
  height: number;
  roofDeck: number;
  gfa: number;
  regime: RegimeId;
  units?: number;
}

export interface Design {
  id: DesignId;
  name: string; // "A · Compact block"
  summary: string; // one line for the card
  status: 'ok' | 'infeasible';
  reason?: string; // when infeasible
  regime: RegimeId;
  floors: Floor[];
  facades: Facade[];
  footprint: Shape; // ground-floor plate
  openSpace: Shape; // plot − footprint
  plantedZone: Shape; // open space − access path − parking strip
  roof: { type: 'flat' | 'pitched'; allowance: number };
  /** highest point incl. parapet / ridge, from road level */
  height: number;
  /** top of the top storey's wall / roof deck (BMA def. 101 large-building test) */
  roofDeck: number;
  metrics: {
    gfa: number;
    footprint: number;
    floors: number;
    far: number;
    openSpace: number;
    planted: number;
    /** sellable (residential) or usable (other) area: Σ floor net, or Σ flats × size for residential */
    sellable?: number;
    /** residential: flats in total and by type */
    units?: number;
    flatCounts?: Record<FlatTypeId, number>;
    /** parking spaces required (BMA 83–85), and on the stricter reading where it differs */
    parking?: number;
    parkingStrict?: number;
  };
  notes: string[];
  /** design D: the separate buildings (floors above hold the union of their plates per storey) */
  buildings?: BuildingPart[];
}

export interface DesignResult {
  design: Design;
  checks: CheckRow[];
  /** true when no check row is 'fail' */
  pass: boolean;
}

export interface RuleRow {
  id: string;
  group: 'zoning' | 'ordinance' | 'building';
  label: string; // "Max floor area ratio"
  value: string; // "3 : 1 → 1,764 m²"
  clause: string; // "Plan 2013 cl. 31"
  note?: string;
  ruleId?: RuleId; // links to the hatched region on the map
  costM2?: number; // footprint this rule costs (V1)
  binding?: boolean;
}

export interface CapacityRow {
  id: 'far' | 'usecap' | 'openspace' | 'envelope';
  label: string;
  gfa: number | null; // null = no limit for this type
  clause: string;
  note?: string;
  binding: boolean;
}

export interface Capacity {
  rows: CapacityRow[];
  maxGfa: number;
  bindingId: CapacityRow['id'];
  bestFloors: number;
  note?: string; // e.g. the 15 m cliff
}

export interface PlotIssue {
  level: 'error' | 'warn' | 'info';
  message: string;
}

export interface PlotInfo {
  ring: Ring; // local metres, CCW
  area: number;
  perimeter: number;
  thaiUnits: string; // "0 rai 1 ngan 47.0 sq wah"
  valid: boolean; // false = engine refuses (self-intersecting, < 50 m², ...)
  issues: PlotIssue[];
}

export interface Result {
  plot: PlotInfo;
  permitted: boolean;
  notPermittedReason?: string;
  rules: RuleRow[];
  envelopes: Partial<Record<RegimeId, Envelope>>;
  /** regime used for the headline envelope (the selected design's, or the largest legal one) */
  mainRegime: RegimeId | null;
  capacity: Capacity | null;
  designs: DesignResult[];
  /** true on the fast first answer while the designs are still being computed (the designs shown are the previous ones) */
  designsPending?: boolean;
  /** why there is no design D (separate buildings) when the use cap limits the plot: one sentence for the UI */
  splitNote?: string;
  warnings: string[];
  ms: number;
}
