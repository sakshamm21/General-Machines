/**
 * Base style, sources and layers for the map. Everything is added once; afterwards only
 * source.setData / setPaintProperty / setFilter / feature-state change.
 *
 * Layer order (V5): basemap → ground (water, roads, zone, plot, rule hatching, guides, edges)
 * → context buildings → design → hovered-rule volume → envelope (translucent, last) → terra-draw handles.
 */
import type {
  ExpressionSpecification,
  LayerSpecification,
  Map as MlMap,
  StyleSpecification,
  GeoJSONSource,
} from 'maplibre-gl';
import type { RuleId, SiteData } from '../types';
import { COLORS, EDGE_COLORS, RULE_COLORS } from './colors';
import { emptyFC, type FC } from './massing';

export const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
export const SATELLITE_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const SATELLITE_ATTRIBUTION = 'Imagery © Esri, Maxar, Earthstar Geographics';
export const ATTRIBUTION = [
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors (ODbL)</a>',
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a>',
];

/** Study bbox (the OSM extract) and the camera limits around it. */
export const DATA_BBOX: [number, number, number, number] = [100.4905, 13.7535, 100.504, 13.765];
const M = 0.003; // ≈ 320 m margin
export const MAX_BOUNDS: [[number, number], [number, number]] = [
  [DATA_BBOX[0] - M, DATA_BBOX[1] - M],
  [DATA_BBOX[2] + M, DATA_BBOX[3] + M],
];
export const DEFAULT_CENTER: [number, number] = [100.49885, 13.758];
export const PITCH_3D = 50;
export const BEARING_3D = -20;

export const SRC = {
  buildings: 'kx-buildings',
  water: 'kx-water',
  roads: 'kx-roads',
  canals: 'kx-canals',
  zone: 'kx-zone',
  plot: 'kx-plot',
  edges: 'kx-edges',
  regions: 'kx-regions',
  guides: 'kx-guides',
  envelope: 'kx-envelope',
  envelopeOutline: 'kx-envelope-outline',
  design: 'kx-design',
  satellite: 'kx-satellite',
} as const;

export const LYR = {
  satellite: 'kx-satellite',
  water: 'kx-water',
  roads: 'kx-roads',
  canals: 'kx-canals',
  zone: 'kx-zone-line',
  plotFill: 'kx-plot-fill',
  regions: 'kx-regions',
  regionsHl: 'kx-regions-hl',
  regionsLine: 'kx-regions-line',
  envelopeOutline: 'kx-envelope-outline',
  guides: 'kx-guides',
  edgesHalo: 'kx-edges-halo',
  edges: 'kx-edges',
  buildings: 'kx-buildings',
  design: 'kx-design',
  ruleVolume: 'kx-rule-volume',
  envelope: 'kx-envelope',
} as const;

/** The first of our layers: the satellite raster goes below it, terra-draw's handles above everything. */
export const FIRST_OWN_LAYER = LYR.water;

export const ENVELOPE_OPACITY = 0.3;
export const DESIGN_OPACITY = 1;
export const DESIGN_OPACITY_DRAGGING = 0.2;

// ---------------------------------------------------------------- base style

export function fallbackStyle(): StyleSpecification {
  return {
    version: 8,
    name: 'kx-fallback',
    sources: {},
    layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eef0f2' } }],
  };
}

/** Drop the basemap's own buildings (2D and 3D) and its source attributions (we set our own). */
function prepareStyle(style: StyleSpecification): StyleSpecification {
  const layers = style.layers.filter((l) => (l as { 'source-layer'?: string })['source-layer'] !== 'building');
  const sources: StyleSpecification['sources'] = {};
  for (const [k, v] of Object.entries(style.sources)) {
    const s = { ...v } as { attribution?: string };
    delete s.attribution;
    sources[k] = s as StyleSpecification['sources'][string];
  }
  return { ...style, layers, sources };
}

/** Fetch the OpenFreeMap liberty style with a timeout; fall back to a plain background (no glyphs). */
export async function loadBaseStyle(signal?: AbortSignal, timeoutMs = 5000): Promise<{ style: StyleSpecification; online: boolean }> {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort);
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(STYLE_URL, { signal: ctl.signal });
    if (!res.ok) throw new Error(`style ${res.status}`);
    const style = (await res.json()) as StyleSpecification;
    if (!style || !Array.isArray(style.layers)) throw new Error('bad style');
    return { style: prepareStyle(style), online: true };
  } catch {
    return { style: fallbackStyle(), online: false };
  } finally {
    clearTimeout(t);
    signal?.removeEventListener('abort', onAbort);
  }
}

// ---------------------------------------------------------------- hatch patterns (V1)

const RULE_IDS = Object.keys(RULE_COLORS) as RuleId[];

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const v = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** A 16×16 device-pixel diagonal-stripe tile (pixelRatio 2) over a faint wash of the same colour. */
function hatchImage(color: string): ImageData | null {
  if (typeof document === 'undefined') return null;
  const S = 16;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const [r, g, b] = hexToRgb(color);
  ctx.fillStyle = `rgba(${r},${g},${b},0.16)`;
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = `rgba(${r},${g},${b},0.9)`;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'square';
  for (let k = -S; k <= 2 * S; k += S / 2) {
    ctx.beginPath();
    ctx.moveTo(k, S);
    ctx.lineTo(k + S, 0);
    ctx.stroke();
  }
  return ctx.getImageData(0, 0, S, S);
}

export const hatchId = (ruleId: string) => `kx-hatch-${ruleId}`;

/** Returns false when a canvas isn't available (the layer then uses a plain translucent fill). */
function addHatchImages(map: MlMap): boolean {
  let ok = true;
  for (const id of RULE_IDS) {
    if (map.hasImage(hatchId(id))) continue;
    const img = hatchImage(RULE_COLORS[id]);
    if (!img) {
      ok = false;
      break;
    }
    map.addImage(hatchId(id), { width: img.width, height: img.height, data: new Uint8Array(img.data.buffer) }, { pixelRatio: 2 });
  }
  return ok;
}

// ---------------------------------------------------------------- expressions

const ruleColorExpr = (): ExpressionSpecification =>
  ['match', ['get', 'ruleId'], ...RULE_IDS.flatMap((id) => [id, RULE_COLORS[id]]), '#888888'] as unknown as ExpressionSpecification;

const edgeColorExpr = (): ExpressionSpecification =>
  ['match', ['get', 'kind'], 'road', EDGE_COLORS.road, 'canal', EDGE_COLORS.canal, EDGE_COLORS.neighbour] as ExpressionSpecification;

const GUIDE_COLORS: Record<string, string> = {
  setback: RULE_COLORS.bma50_setback,
  window: RULE_COLORS.bma54_openings,
  splay: RULE_COLORS.bma51_splay,
  canal: RULE_COLORS.plan40_canal,
  rear: RULE_COLORS.bma52_7_rear,
};

/** Line width in pixels for a road of width_m metres at the current zoom (true scale, 512 px tiles). */
const trueWidth = (): ExpressionSpecification => {
  const k = (z: number) => Math.pow(2, z) / (78271.517 * Math.cos((13.759 * Math.PI) / 180));
  const w: ExpressionSpecification = ['max', 4, ['coalesce', ['get', 'width_m'], 6]];
  return ['interpolate', ['exponential', 2], ['zoom'], 14, ['max', 1, ['*', w, k(14)]], 22, ['*', w, k(22)]];
};

/** fill-opacity / line-opacity that dims every rule except the hovered one. */
export function regionOpacity(hover: RuleId | null, on = 1, off = 0.22): ExpressionSpecification | number {
  if (!hover) return on;
  return ['case', ['==', ['get', 'ruleId'], hover], on, off];
}

// ---------------------------------------------------------------- layers

function src(map: MlMap, id: string, data: FC = emptyFC(), promoteId?: string) {
  if (map.getSource(id)) return;
  map.addSource(id, { type: 'geojson', data, tolerance: 0.2, ...(promoteId ? { promoteId } : {}) });
}

function add(map: MlMap, layer: LayerSpecification) {
  if (!map.getLayer(layer.id)) map.addLayer(layer);
}

/** All our sources and layers, in draw order. Call once after the style has loaded. */
export function addLayers(map: MlMap): void {
  const hatchOk = addHatchImages(map);

  src(map, SRC.water);
  src(map, SRC.roads);
  src(map, SRC.canals);
  src(map, SRC.zone);
  src(map, SRC.plot);
  src(map, SRC.edges);
  src(map, SRC.regions);
  src(map, SRC.guides);
  src(map, SRC.envelopeOutline);
  src(map, SRC.buildings, emptyFC(), 'id');
  src(map, SRC.design);
  src(map, SRC.envelope);

  // ---- ground
  add(map, { id: LYR.water, type: 'fill', source: SRC.water, paint: { 'fill-color': '#a9c8e3', 'fill-opacity': 0.75 } });
  add(map, {
    id: LYR.roads,
    type: 'line',
    source: SRC.roads,
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: { 'line-color': '#8d96a0', 'line-opacity': 0.16, 'line-width': trueWidth() },
  });
  add(map, {
    id: LYR.canals,
    type: 'line',
    source: SRC.canals,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#4f8fc9', 'line-opacity': 0.45, 'line-width': trueWidth() },
  });
  add(map, {
    id: LYR.zone,
    type: 'line',
    source: SRC.zone,
    layout: { 'line-join': 'round' },
    paint: { 'line-color': COLORS.zone, 'line-width': 2.2, 'line-opacity': 0.85, 'line-dasharray': [3, 2] },
  });
  add(map, { id: LYR.plotFill, type: 'fill', source: SRC.plot, paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.45 } });
  add(map, {
    id: LYR.regions,
    type: 'fill',
    source: SRC.regions,
    paint: hatchOk
      ? { 'fill-pattern': ['concat', 'kx-hatch-', ['get', 'ruleId']] as ExpressionSpecification, 'fill-opacity': 1 }
      : { 'fill-color': ruleColorExpr(), 'fill-opacity': 0.35 },
  });
  add(map, {
    id: LYR.regionsHl,
    type: 'fill',
    source: SRC.regions,
    filter: ['==', ['get', 'ruleId'], '__none__'],
    paint: { 'fill-color': ruleColorExpr(), 'fill-opacity': 0.45 },
  });
  add(map, {
    id: LYR.regionsLine,
    type: 'line',
    source: SRC.regions,
    paint: { 'line-color': ruleColorExpr(), 'line-width': 1, 'line-opacity': 0.9 },
  });
  add(map, {
    id: LYR.envelopeOutline,
    type: 'line',
    source: SRC.envelopeOutline,
    layout: { 'line-join': 'round' },
    paint: { 'line-color': COLORS.envelope, 'line-width': 1.6, 'line-opacity': 0.95 },
  });
  add(map, {
    id: LYR.guides,
    type: 'line',
    source: SRC.guides,
    paint: {
      'line-color': ['match', ['get', 'kind'], ...Object.entries(GUIDE_COLORS).flat(), '#555555'] as unknown as ExpressionSpecification,
      'line-width': 1.4,
      'line-dasharray': [2, 1.5],
      'line-opacity': 0.95,
    },
  });
  add(map, {
    id: LYR.edgesHalo,
    type: 'line',
    source: SRC.edges,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['case', ['boolean', ['feature-state', 'hover'], false], '#ffd43b', '#ffffff'],
      'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], 13, 6],
      'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.95, 0.8],
    },
  });
  add(map, {
    id: LYR.edges,
    type: 'line',
    source: SRC.edges,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': edgeColorExpr(),
      'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], 6, 3],
    },
  });

  // ---- 3D (context → design → rule volume → envelope)
  add(map, {
    id: LYR.buildings,
    type: 'fill-extrusion',
    source: SRC.buildings,
    paint: {
      'fill-extrusion-color': [
        'case',
        ['==', ['to-string', ['get', 'estimated']], 'true'],
        COLORS.contextEstimated,
        COLORS.contextMeasured,
      ],
      'fill-extrusion-height': ['coalesce', ['to-number', ['get', 'height_m'], 6], 6],
      'fill-extrusion-base': 0,
      'fill-extrusion-opacity': 1,
      'fill-extrusion-vertical-gradient': true,
    },
  });
  add(map, {
    id: LYR.design,
    type: 'fill-extrusion',
    source: SRC.design,
    paint: {
      'fill-extrusion-color': ['match', ['get', 'part'], 'slab', COLORS.designSlab, 'roof', '#e4dccd', COLORS.designFloor],
      'fill-extrusion-base': ['get', 'z0'],
      'fill-extrusion-height': ['get', 'z1'],
      'fill-extrusion-opacity': DESIGN_OPACITY,
      'fill-extrusion-opacity-transition': { duration: 180, delay: 0 },
      'fill-extrusion-vertical-gradient': false,
    },
  });
  add(map, {
    id: LYR.ruleVolume,
    type: 'fill-extrusion',
    source: SRC.regions,
    filter: ['==', ['get', 'ruleId'], '__none__'],
    paint: {
      'fill-extrusion-color': ruleColorExpr(),
      'fill-extrusion-base': ['get', 'z0'],
      'fill-extrusion-height': ['get', 'z1'],
      'fill-extrusion-opacity': 0.4,
      'fill-extrusion-vertical-gradient': false,
    },
  });
  add(map, {
    id: LYR.envelope,
    type: 'fill-extrusion',
    source: SRC.envelope,
    paint: {
      'fill-extrusion-color': COLORS.envelope,
      'fill-extrusion-base': ['get', 'z0'],
      'fill-extrusion-height': ['get', 'z1'],
      'fill-extrusion-opacity': ENVELOPE_OPACITY,
      'fill-extrusion-vertical-gradient': false,
    },
  });

  map.setLight({ anchor: 'viewport', color: '#ffffff', intensity: 0.4, position: [1.2, 210, 35] });
}

/** Static site layers: called when the site data arrives (and again if it ever changes). */
export function setSiteData(map: MlMap, site: SiteData): void {
  setData(map, SRC.buildings, site.geo.buildings);
  setData(map, SRC.water, site.geo.water);
  setData(map, SRC.roads, site.geo.roads);
  setData(map, SRC.canals, site.geo.canals);
  setData(map, SRC.zone, site.geo.zone);
}

export function setData(map: MlMap, id: string, data: FC): void {
  (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
}

/** Hide context buildings that stand on the plot (the site is assumed cleared). */
export function setHiddenBuildings(map: MlMap, ids: string[]): void {
  const filter: ExpressionSpecification | null = ids.length
    ? ['!', ['in', ['to-string', ['get', 'id']], ['literal', ids]]]
    : null;
  map.setFilter(LYR.buildings, filter);
}

export function setHoverRule(map: MlMap, hover: RuleId | null): void {
  map.setPaintProperty(LYR.regions, 'fill-opacity', regionOpacity(hover, 1, 0.18));
  map.setPaintProperty(LYR.regionsLine, 'line-opacity', regionOpacity(hover, 1, 0.25));
  map.setPaintProperty(
    LYR.regionsLine,
    'line-width',
    hover ? (['case', ['==', ['get', 'ruleId'], hover], 2.6, 1] as ExpressionSpecification) : 1,
  );
  const f: ExpressionSpecification = ['==', ['get', 'ruleId'], hover ?? '__none__'];
  map.setFilter(LYR.regionsHl, f);
  map.setFilter(LYR.ruleVolume, f);
}

// ---------------------------------------------------------------- satellite

/** Add (or remove) the Esri imagery: above the basemap's fills, below its labels and all our layers. */
export function setSatellite(map: MlMap, on: boolean): void {
  const has = !!map.getLayer(LYR.satellite);
  if (on && !has) {
    if (!map.getSource(SRC.satellite)) {
      map.addSource(SRC.satellite, {
        type: 'raster',
        tiles: [SATELLITE_TILES],
        tileSize: 256,
        maxzoom: 19,
        attribution: SATELLITE_ATTRIBUTION,
      });
    }
    const layers = map.getStyle().layers;
    const ownStart = layers.findIndex((l) => l.id === FIRST_OWN_LAYER);
    const firstSymbol = layers.findIndex((l, i) => l.type === 'symbol' && (ownStart < 0 || i < ownStart));
    const before = firstSymbol >= 0 ? layers[firstSymbol].id : FIRST_OWN_LAYER;
    map.addLayer({ id: LYR.satellite, type: 'raster', source: SRC.satellite, paint: { 'raster-fade-duration': 150 } }, before);
  } else if (!on && has) {
    map.removeLayer(LYR.satellite);
    if (map.getSource(SRC.satellite)) map.removeSource(SRC.satellite);
  }
  // let the imagery show through our own water and road overlays
  map.setPaintProperty(LYR.water, 'fill-opacity', on ? 0.2 : 0.75);
  map.setPaintProperty(LYR.roads, 'line-opacity', on ? 0.06 : 0.16);
  map.setPaintProperty(LYR.plotFill, 'fill-opacity', on ? 0.25 : 0.45);
}
