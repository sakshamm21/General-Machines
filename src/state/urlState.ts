/**
 * The inputs in the page link (v2, G7): plot, sides, building type, zone and settings live in the URL hash,
 * so a link reproduces a result and a refresh keeps it. Decoding is defensive: anything malformed is dropped
 * or replaced by its default, and the engine validates the plot as for any drawn one.
 */
import type { Assumptions, BuildingType, EdgeKind, EdgeTag, FlatType, LonLat, Openings, State, WidthSource, ZoneId } from '../types';
import { DEFAULT_ASSUMPTIONS, DEFAULT_FLAT_MIX } from '../types';

const KEY = 's';
const VERSION = 2;
const TYPES: BuildingType[] = ['residential', 'house', 'shop', 'office', 'hotel'];
const ZONES: ZoneId[] = ['S1', 'S2'];
const KINDS: EdgeKind[] = ['road', 'canal', 'neighbour'];
const OPENINGS: Openings[] = ['auto', 'yes', 'no'];
const SOURCES: WidthSource[] = ['osm', 'polygon', 'gap_p25', 'manual', 'lanes', 'class', 'default', 'user'];
const MAX_VERTICES = 200;

const r7 = (x: number) => Math.round(x * 1e7) / 1e7;

function b64urlEncode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Only what differs from the defaults goes in the link. */
function assumptionsDiff(a: Assumptions): Partial<Assumptions> {
  const d: Partial<Assumptions> = {};
  for (const k of Object.keys(DEFAULT_ASSUMPTIONS) as (keyof Assumptions)[]) {
    if (JSON.stringify(a[k]) !== JSON.stringify(DEFAULT_ASSUMPTIONS[k])) (d as Record<string, unknown>)[k] = a[k];
  }
  return d;
}

export function encodeState(s: State): string {
  const payload = {
    v: VERSION,
    p: s.plot.map(([x, y]) => [r7(x), r7(y)]),
    e: s.edges.map((e) => {
      const o: Record<string, unknown> = { k: e.kind, o: e.openings };
      if (!e.auto) o.u = 1;
      if (e.roadId) o.r = e.roadId;
      if (e.name) o.n = e.name;
      if (e.width != null) o.w = e.width;
      if (e.widthSource) o.ws = e.widthSource;
      return o;
    }),
    t: s.type,
    z: s.zone,
    a: assumptionsDiff(s.assumptions),
  };
  return `${KEY}=${b64urlEncode(JSON.stringify(payload))}`;
}

const num = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined;

function decodeAssumptions(raw: unknown): Assumptions {
  const a: Assumptions = { ...DEFAULT_ASSUMPTIONS, flatMix: DEFAULT_FLAT_MIX.map((m) => ({ ...m })) };
  if (!raw || typeof raw !== 'object') return a;
  const r = raw as Record<string, unknown>;
  a.groundFloor = num(r.groundFloor, 2.4, 6) ?? a.groundFloor;
  a.upperResidential = num(r.upperResidential, 2.4, 6) ?? a.upperResidential;
  a.upperCommercial = num(r.upperCommercial, 2.4, 6) ?? a.upperCommercial;
  if (r.roof === 'flat' || r.roof === 'pitched') a.roof = r.roof;
  a.efficiency = num(r.efficiency, 0.4, 0.95) ?? a.efficiency;
  if (r.targetGfa === null) a.targetGfa = null;
  else a.targetGfa = num(r.targetGfa, 50, 100000) ?? a.targetGfa;
  if (Array.isArray(r.flatMix)) {
    const mix: FlatType[] = DEFAULT_FLAT_MIX.map((d) => {
      const m = (r.flatMix as unknown[]).find((x) => x && typeof x === 'object' && (x as FlatType).id === d.id) as Partial<FlatType> | undefined;
      return { ...d, size: num(m?.size, 15, 300) ?? d.size, share: num(m?.share, 0, 1) ?? d.share };
    });
    a.flatMix = mix;
  }
  return a;
}

/** Parse a location hash ("#s=…"). Returns null when there is no state in it or it can't be read. */
export function decodeState(hash: string): State | null {
  const m = /(?:^#|&)s=([A-Za-z0-9_-]+)/.exec(hash);
  if (!m) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(b64urlDecode(m[1])) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.p)) return null;
  const plot: LonLat[] = [];
  for (const q of (raw.p as unknown[]).slice(0, MAX_VERTICES)) {
    if (!Array.isArray(q) || q.length < 2) return null;
    const lon = num(q[0], -180, 180);
    const lat = num(q[1], -90, 90);
    if (lon === undefined || lat === undefined) return null;
    plot.push([lon, lat]);
  }
  if (plot.length < 3) return null;
  const rawEdges = Array.isArray(raw.e) ? (raw.e as unknown[]) : [];
  const edges: EdgeTag[] = plot.map((_, i) => {
    const e = (rawEdges[i] ?? {}) as Record<string, unknown>;
    const kind = KINDS.includes(e.k as EdgeKind) ? (e.k as EdgeKind) : 'neighbour';
    const tag: EdgeTag = {
      kind,
      openings: OPENINGS.includes(e.o as Openings) ? (e.o as Openings) : 'auto',
      auto: e.u !== 1,
    };
    if (typeof e.r === 'string' && e.r.length < 120) tag.roadId = e.r;
    if (typeof e.n === 'string' && e.n.length < 120) tag.name = e.n;
    const w = num(e.w, 0.5, 200);
    if (w !== undefined) tag.width = w;
    if (SOURCES.includes(e.ws as WidthSource)) tag.widthSource = e.ws as WidthSource;
    return tag;
  });
  return {
    plot,
    edges,
    type: TYPES.includes(raw.t as BuildingType) ? (raw.t as BuildingType) : 'residential',
    zone: ZONES.includes(raw.z as ZoneId) ? (raw.z as ZoneId) : 'S1',
    assumptions: decodeAssumptions(raw.a),
  };
}
