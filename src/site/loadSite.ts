import type * as GeoJSON from 'geojson';
/**
 * TEMPORARY STUB (the pipeline agent replaces it). Loads the committed site data from /data/ and
 * converts it into the engine's local-metre SiteContext.
 * Files: /data/buildings.geojson, roads.geojson, canals.geojson, water.geojson, zone.geojson, presets.json
 */
import type { Preset, SiteData } from '../types';

const empty = (): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: [] });

const CORNER: Preset = {
  id: 'corner',
  name: 'Khaosan × Tanao corner',
  description: 'Five existing buildings assumed assembled into one 588 m² site (stub).',
  ring: [
    [100.4989745, 13.7579177],
    [100.498984, 13.7579925],
    [100.498953, 13.7580414],
    [100.4986956, 13.7581595],
    [100.4986365, 13.757983],
    [100.4988181, 13.7579397],
  ],
  edges: [
    { kind: 'road', roadId: 'tanao', name: 'Tanao Road', width: 11, widthSource: 'gap_p25', openings: 'auto', auto: false },
    { kind: 'road', roadId: 'tanao', name: 'Tanao Road', width: 11, widthSource: 'gap_p25', openings: 'auto', auto: false },
    { kind: 'road', roadId: 'khaosan', name: 'Khao San Road', width: 14.7, widthSource: 'polygon', openings: 'auto', auto: false },
    { kind: 'neighbour', openings: 'auto', auto: false },
    { kind: 'road', roadId: 'soi-damnoen-klang-nuea', name: 'Soi Damnoen Klang Nuea', width: 5, widthSource: 'manual', openings: 'auto', auto: false },
    { kind: 'road', roadId: 'soi-damnoen-klang-nuea', name: 'Soi Damnoen Klang Nuea', width: 5, widthSource: 'manual', openings: 'auto', auto: false },
  ],
};

export async function loadSite(base = '/data/'): Promise<SiteData> {
  return {
    geo: { buildings: empty(), roads: empty(), canals: empty(), water: empty(), zone: empty() },
    ctx: { roads: [], canals: [], zone: null },
    presets: [CORNER],
  };
}
