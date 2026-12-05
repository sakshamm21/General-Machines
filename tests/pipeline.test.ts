/**
 * Site data (public/data, built by `npm run pipeline`): sanity checks on the committed output.
 * Fixtures: architecture.md §14 (preset areas), site-data-and-stack.md (road widths), HANDOFF D18 (whitelist).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type * as GeoJSON from 'geojson';
import { pointInRing, ringArea } from '../src/geo/poly';
import { toLocal, type LonLat } from '../src/geo/project';
import { buildSiteContext } from '../src/site/loadSite';
import type { Preset } from '../src/types';

const DIR = path.resolve(__dirname, '../public/data');
const read = <T = GeoJSON.FeatureCollection>(f: string): T => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')) as T;

const buildings = read('buildings.geojson');
const roads = read('roads.geojson');
const canals = read('canals.geojson');
const water = read('water.geojson');
const zone = read('zone.geojson');
const presets = read<Preset[]>('presets.json');
const ctx = buildSiteContext({ roads, canals, zone });

const localArea = (ring: LonLat[]) => ringArea(ring.map((p) => toLocal(p)));
const within = (v: number, target: number, tol = 0.01) => Math.abs(v - target) <= tol * target;

describe('presets', () => {
  it('corner first (default), vacant second', () => {
    expect(presets.map((p) => p.id)).toEqual(['corner', 'vacant']);
    for (const p of presets) {
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.description.length).toBeGreaterThan(0);
    }
  });

  it('areas match §14 (588.1 m², 2,022.9 m²) within 1 %, rings CCW in local metres', () => {
    const [corner, vacant] = presets;
    expect(within(localArea(corner.ring), 588.1)).toBe(true);
    expect(within(localArea(vacant.ring), 2022.9)).toBe(true);
    for (const p of presets) {
      expect(localArea(p.ring)).toBeGreaterThan(0);
      expect(p.edges).toHaveLength(p.ring.length);
      // open ring: no repeated closing point
      expect(p.ring[0]).not.toEqual(p.ring[p.ring.length - 1]);
    }
  });

  it('corner edges: Tanao 11 m, Khaosan 14.7 m, neighbour, soi 5 m manual; every roadId exists', () => {
    const e = presets[0].edges;
    expect(e.map((x) => x.kind)).toEqual(['road', 'road', 'road', 'neighbour', 'road', 'road']);
    expect(e.map((x) => x.roadId)).toEqual([
      'tanao-road',
      'tanao-road',
      'khao-san-road',
      undefined,
      'soi-damnoen-klang-nuea',
      'soi-damnoen-klang-nuea',
    ]);
    expect(e.map((x) => x.width)).toEqual([11, 11, 14.7, undefined, 5, 5]);
    expect(e[4].widthSource).toBe('manual');
    const ids = new Set(ctx.roads.map((r) => r.id));
    for (const x of e) if (x.kind === 'road') expect(ids.has(x.roadId!)).toBe(true);
    for (const x of e) expect(x.auto).toBe(false);
  });

  it('vacant lot is landlocked: every edge a neighbour', () => {
    for (const x of presets[1].edges) {
      expect(x.kind).toBe('neighbour');
      expect(x.auto).toBe(false);
    }
  });
});

describe('roads', () => {
  const props = roads.features.map((f) => f.properties as Record<string, unknown>);

  it('public-road whitelist: no footway / path / steps / cycleway / construction, no areas', () => {
    const excluded = ['footway', 'path', 'steps', 'cycleway', 'construction', 'track', 'bridleway', 'corridor'];
    for (const p of props) expect(excluded).not.toContain(p.highway);
    for (const f of roads.features) expect(['LineString', 'MultiLineString']).toContain(f.geometry.type);
  });

  it('ids are unique; every road has a positive width and a known source', () => {
    const ids = props.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of props) {
      expect(Number(p.width_m)).toBeGreaterThan(0);
      expect(['osm', 'polygon', 'gap_p25', 'manual', 'lanes', 'class', 'default']).toContain(p.width_source);
    }
  });

  it('Ratchadamnoen Klang is one logical centreline carrying 60 m', () => {
    const rk = ctx.roads.filter((r) => /Ratchadamnoen Klang/i.test(r.name));
    expect(rk).toHaveLength(1);
    expect(rk[0].width).toBe(60);
    expect(rk[0].lines).toHaveLength(1);
    // no other road carries the 60 m width (no carriageway got it on its own)
    expect(ctx.roads.filter((r) => r.width === 60)).toHaveLength(1);
  });

  it('seed widths: Khaosan 14.7 (polygon), Tanao 11, Chakrabongse 17, Phra Sumen 23, Phra Athit 12', () => {
    const w = (id: string) => ctx.roads.find((r) => r.id === id);
    expect(w('khao-san-road')).toMatchObject({ width: 14.7, widthSource: 'polygon' });
    expect(w('tanao-road')?.width).toBe(11);
    expect(w('chakrabongse-road')?.width).toBe(17);
    expect(w('phra-sumen-road')?.width).toBe(23);
    expect(w('phra-athit-road')).toMatchObject({ width: 12, widthSource: 'manual' });
    expect(w('soi-damnoen-klang-nuea')).toMatchObject({ width: 5, widthSource: 'manual' });
  });

  it('main roads the gap method cannot measure get a lane-count estimate, not the 4 m placeholder (v2, G1)', () => {
    const w = (id: string) => ctx.roads.find((r) => r.id === id);
    // 3 m a lane + 5 m, calibrated on Tanao (2 lanes, 11 m), Dinso (3, 14 m), Chakrabongse (4, 17 m)
    expect(w('bowon-niwet-road')).toMatchObject({ width: 14, widthSource: 'lanes' });
    expect(w('sip-sam-hang-road')).toMatchObject({ width: 14, widthSource: 'lanes' });
    expect(w('sip-sam-hang-circle')).toMatchObject({ width: 11, widthSource: 'lanes' });
    expect(w('atsadang-road')).toMatchObject({ width: 17, widthSource: 'lanes' });
    // Chao Fa (on the sub-area boundary) has no lanes tag: the secondary-road median of 3 lanes
    expect(w('chao-fa-road')).toMatchObject({ width: 14, widthSource: 'class' });
    // no named main road is left at the placeholder; sois keep the narrow 4 m default (the safe side for setbacks)
    const MAIN = ['primary', 'secondary', 'tertiary'];
    const stuck = roads.features
      .map((f) => f.properties as { name: string; highway: string; width_source: string })
      .filter((p) => MAIN.includes(p.highway) && p.width_source === 'default');
    expect(stuck).toEqual([]);
  });

  it('the vacant lot is beyond the auto-classification reach of Khaosan (§14b: 17.7 m from its centreline)', () => {
    const ks = ctx.roads.find((r) => r.id === 'khao-san-road')!;
    const ring = presets[1].ring.map((p) => toLocal(p));
    let d = Infinity;
    for (const line of ks.lines)
      for (let i = 0; i + 1 < line.length; i++)
        for (const p of ring) {
          const [a, b] = [line[i], line[i + 1]];
          const dx = b[0] - a[0], dy = b[1] - a[1];
          const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
          d = Math.min(d, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
        }
    expect(d).toBeGreaterThan(ks.width / 2 + 3);
    expect(d).toBeGreaterThan(15);
    expect(d).toBeLessThan(20);
  });
});

describe('zone, canals, water', () => {
  it('sub-area 1 polygon contains both presets and Khaosan Road', () => {
    expect(zone.features).toHaveLength(1);
    expect((zone.features[0].properties as { name: string }).name).toBe('Outer Rattanakosin sub-area 1');
    const z = ctx.zone!;
    expect(z).not.toBeNull();
    expect(ringArea(z)).toBeGreaterThan(0);
    for (const p of presets) for (const q of p.ring) expect(pointInRing(toLocal(q), z)).toBe(true);
    for (const line of ctx.roads.find((r) => r.id === 'khao-san-road')!.lines) for (const q of line) expect(pointInRing(q, z)).toBe(true);
    // ... and not the far side of the canal or Ratchadamnoen Klang
    expect(pointInRing(toLocal([100.5002, 13.7637]), z)).toBe(false); // north of Khlong Bang Lamphu
    expect(pointInRing(toLocal([100.4985, 13.7555]), z)).toBe(false); // south of Ratchadamnoen Klang
  });

  it('Khlong Rop Krung (Bang Lamphu) has a centreline and a measured width ≥ 10 m', () => {
    const k = ctx.canals.find((c) => c.id === 'khlong-rop-krung');
    expect(k).toBeDefined();
    expect(k!.width).toBeGreaterThanOrEqual(10);
    expect(k!.width).toBeLessThan(40);
    expect(k!.lines.length).toBeGreaterThan(0);
    for (const c of ctx.canals) expect(c.width).toBeGreaterThan(0);
  });

  it('water polygons are polygons', () => {
    expect(water.features.length).toBeGreaterThan(0);
    for (const f of water.features) expect(['Polygon', 'MultiPolygon']).toContain(f.geometry.type);
  });
});

describe('buildings', () => {
  const props = buildings.features.map((f) => f.properties as Record<string, unknown>);

  it('count is sane (≈ 2,900) and ids are unique', () => {
    expect(props.length).toBeGreaterThan(2800);
    expect(props.length).toBeLessThan(3100);
    const ids = props.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('no building:part ways; the multipolygon building relations survive', () => {
    const osm = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../docs/research/data/osm_khaosan_bbox_2026-12-04.json'), 'utf8'),
    ) as { elements: { type: string; id: number; tags?: Record<string, string> }[] };
    const parts = new Set(osm.elements.filter((e) => e.type === 'way' && e.tags?.['building:part']).map((e) => `w${e.id}`));
    expect(parts.size).toBeGreaterThan(0);
    for (const p of props) expect(parts.has(String(p.id))).toBe(false);
    const mpRels = osm.elements.filter((e) => e.type === 'relation' && e.tags?.building && e.tags.type === 'multipolygon');
    expect(mpRels.length).toBe(8); // + 1 type=building relation (Democracy Monument), drawn from its outline way
    const ids = new Set(props.map((p) => p.id));
    for (const r of mpRels) expect(ids.has(`r${r.id}`)).toBe(true);
  });

  it('every building has a height; measured vs estimated is flagged', () => {
    let measured = 0;
    for (const p of props) {
      expect(Number(p.height_m)).toBeGreaterThan(0);
      expect(Number(p.height_m)).toBeLessThan(60);
      expect(typeof p.estimated).toBe('boolean');
      expect(typeof p.kind).toBe('string');
      if (!p.estimated) measured++;
    }
    expect(measured / props.length).toBeGreaterThan(0.2); // 22 % have building:levels
    expect(measured / props.length).toBeLessThan(0.3);
  });

  it('height = levels × 3.3 + 1.0 where levels are tagged', () => {
    for (const p of props)
      if (!p.estimated && typeof p.levels === 'number') expect(Number(p.height_m)).toBeCloseTo((p.levels as number) * 3.3 + 1, 1);
  });
});

describe('size', () => {
  it('public/data stays ≲ 1.5 MB', () => {
    const total = fs.readdirSync(DIR).reduce((s, f) => s + fs.statSync(path.join(DIR, f)).size, 0);
    expect(total).toBeLessThan(1.5 * 1024 * 1024);
  });
});
