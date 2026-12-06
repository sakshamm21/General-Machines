/**
 * Scheme D · Separate buildings (v2, release 2).
 *
 * The plan caps a condominium at 1,000 m² per building (plan 2013 cl. 31(11)) and the ordinance caps a private
 * office at 300 m² per building (ord. 2530 cl. 5(12)); FAR and OSR count every building on the plot (plan cl. 4).
 * On a plot whose FAR, open space and envelope allow more than one capped building, D puts up two or more
 * buildings, each under the cap. Whether the authority reads the cap per building or per plot is not settled,
 * so the checklist flags the reading.
 *
 * How: the plot is cut into k strips of equal area, square to the main road, so every strip keeps part of the
 * road frontage. Each strip is designed as a plot of its own (scheme A), with the cut lines tagged as
 * "internal" sides: BMA 55 ¶3 keeps each building's clearance its own (1 m, or 2 m above 15 m, so the buildings
 * stand ≥ 2–4 m apart), and windows keep the BMA 54 distance (2 / 3 m) from the cut line, so facing windows are
 * ≥ 4 / 6 m apart. FAR, OSR and BMA 52 met strip by strip add up to the whole plot (the strips partition it).
 */
import type { Band, BuildingPart, Design, EdgeTag, Envelope, Facade, Floor, FlatTypeId, Pt, Ring, RegimeId, Shape } from '../../types';
import * as P from '../../geo/poly';
import { computeEnvelopes, sliceAt, type EnvelopeInput } from '../envelope';
import { computeCapacity, perStorey } from '../capacity';
import { ZONES, clearance, farApplies, openingsDistance, useCap } from '../../rules/zone';
import { type GenInput, type Prep, FACING_DOT, MIN_PLATE, MIN_WINDOW_RUN, M_DIST, fmt0, fmt1, rayHit, uvBounds, uvRect } from './common';

export const NAME_D = 'D · Separate buildings';
/** Most buildings D tries (each try designs every strip, so this bounds the compute time). */
export const D_MAX_BUILDINGS = 4;
/** Smallest strip D cuts (m²). */
const MIN_STRIP = 4 * MIN_PLATE;

const INTERNAL: EdgeTag = { kind: 'neighbour', openings: 'auto', auto: false, internal: true, name: 'between buildings' };

/** One strip's design: a single building on its own part of the plot. */
export type BuildOne = (gin: GenInput) => Design | null;

/** GFA the plot could take if the use cap did not exist (FAR, open space, envelope). */
export function uncappedGfa(prep: Prep): number {
  const { gin } = prep;
  const per = perStorey(gin, gin.zone, gin.envelopes);
  const far = farApplies(gin.type) ? ZONES[gin.zone].far * prep.A : Infinity;
  let best = 0;
  for (const p of per) best = Math.max(best, Math.min(far, p.os.gfa, p.env));
  return best;
}

/** Is the use cap the limit here? (FAR, open space or the envelope may bind first.) */
function capBinds(prep: Prep, cap: number): boolean {
  return prep.gin.maxGfa >= cap - 0.5;
}

/**
 * Should D be tried at all? Residential and office, with room for more than one capped building. Otherwise,
 * when the use cap is what limits the plot, a one-line reason the UI shows in D's place (null: not relevant).
 */
export function dCheck(prep: Prep): { cap: number; uncapped: number } | { why: string } | null {
  const { gin } = prep;
  if (gin.maxGfa < MIN_PLATE || !Object.values(gin.envelopes).some((e) => e && e.groundArea > 0)) return null;
  const uc = useCap(gin.type, gin.zone);
  if (!uc.permitted || uc.cap === null || !capBinds(prep, uc.cap)) return null;
  if (gin.type === 'shop')
    return {
      why:
        "Splitting a shop into buildings doesn't raise its cap: the cap counts the business's operating area (พื้นที่ประกอบการ) " +
        'on the whole plot, in every building (plan 2013 cl. 31(12), cl. 4).',
    };
  if (gin.type !== 'residential' && gin.type !== 'office') return null;
  const user = gin.assumptions.targetGfa;
  if (user !== null && user !== undefined && user > 0 && user <= uc.cap + MIN_PLATE)
    return { why: `Your target floor area (${fmt0(user)} m²) fits in one building. Clear it to try separate buildings.` };
  const uncapped = uncappedGfa(prep);
  if (uncapped <= uc.cap + MIN_PLATE)
    return {
      why: `FAR, open space and the allowed envelope give this plot only ${fmt0(uncapped)} m² in all, so a second building would add almost nothing.`,
    };
  return { cap: uc.cap, uncapped };
}

/** Should D be tried at all? (dCheck without the reason.) */
export function dApplies(prep: Prep): { cap: number; uncapped: number } | null {
  const c = dCheck(prep);
  return c && 'cap' in c ? c : null;
}

/**
 * How D cuts the plot: 'side' = strips square to the anchor edge, side by side, each with part of the road
 * frontage; 'deep' = strips parallel to it, front to back, for a plot too narrow along the road to split
 * side by side (only the front building faces the road; the others keep to what BMA 52(6) allows without it).
 */
export type Cut = 'side' | 'deep';

/** Cut the plot into k strips of equal area (CCW rings, largest piece of each). */
export function strips(prep: Prep, k: number, cut: Cut = 'side'): Ring[] | null {
  const f = prep.frame;
  const uv = uvBounds(f, prep.plot);
  // side: cut along v (lines square to the anchor edge); deep: along u (lines parallel to it, front to back)
  const [lo0, hi0] = cut === 'side' ? [uv.v0, uv.v1] : [uv.u0, uv.u1];
  const rect = (a: number, b: number) => (cut === 'side' ? uvRect(f, uv.u0 - 1, uv.u1 + 1, a, b) : uvRect(f, a, b, uv.v0 - 1, uv.v1 + 1));
  const upTo = (x: number) => P.area(P.intersection(prep.plot, rect(lo0 - 1, x)));
  const cuts: number[] = [];
  for (let j = 1; j < k; j++) {
    const goal = (j * prep.A) / k;
    let lo = cuts.length ? cuts[cuts.length - 1] : lo0;
    let hi = hi0;
    for (let it = 0; it < 32 && hi - lo > 1e-3; it++) {
      const mid = (lo + hi) / 2;
      if (upTo(mid) < goal) lo = mid;
      else hi = mid;
    }
    cuts.push((lo + hi) / 2);
  }
  const out: Ring[] = [];
  for (let j = 0; j < k; j++) {
    const a = j === 0 ? lo0 - 1 : cuts[j - 1];
    const b = j === k - 1 ? hi0 + 1 : cuts[j];
    const piece = P.largestComponent(P.intersection(prep.plot, rect(a, b)));
    const outer = piece.find((r) => P.ringArea(r) > 0);
    if (!outer || P.ringArea(outer) < MIN_STRIP) return null;
    out.push(P.ccw(outer));
  }
  return out;
}

/** Tags for a strip's edges: a piece of a plot edge keeps that edge's tag; a cut line is internal. */
export function stripTags(prep: Prep, ring: Ring): EdgeTag[] {
  const n = ring.length;
  const on = (p: [number, number], a: [number, number], b: [number, number]) => P.distPointSegment(p, a, b) < 2e-3;
  return ring.map((a, i) => {
    const b = ring[(i + 1) % n];
    const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (const e of prep.eg) if (on(a, e.a, e.b) && on(b, e.a, e.b) && on(mid, e.a, e.b)) return e.tag;
    return INTERNAL;
  });
}

const REGIME_ORDER: RegimeId[] = ['R1', 'R2', 'R3'];

/**
 * A strip's envelope clipped by the whole plot's: a strip only sees the pieces of the plot edges it owns, but a
 * point near a cut line can be closer to the same edge's continuation in the next strip (an oblique road, a
 * canal), so every distance rule of the whole plot applies too.
 */
export function clipEnvelope(sub: Envelope, whole: Envelope | undefined): Envelope | undefined {
  if (!whole || !whole.bands.length) return undefined;
  const top = Math.min(sub.hMax, whole.hMax);
  const zs = [...new Set([0, ...sub.bands.map((b) => b.z1), ...whole.bands.map((b) => b.z1)].filter((z) => z <= top + 1e-9))].sort((x, y) => x - y);
  const bands: Band[] = [];
  for (let i = 0; i + 1 < zs.length; i++) {
    const z0 = zs[i];
    const z1 = zs[i + 1];
    if (z1 - z0 < 1e-6) continue;
    const mid = (z0 + z1) / 2;
    const shape = P.intersection(sliceAt(sub, mid), sliceAt(whole, mid));
    bands.push({ z0, z1, shape, area: P.area(shape) });
  }
  return { ...sub, hMax: top, bands, groundArea: bands.length ? bands[0].area : 0 };
}

/**
 * Windows between the buildings. Each strip was designed with its windows the BMA 54 distance from the cut
 * line, but a window near a corner can still look at the other building's corner at an angle. As if a
 * boundary ran between them, a window keeps req + the other building's clearance from its walls and 2 × req
 * from its windows: runs that don't become blank wall. Returns null when a storey is left without windows.
 */
export function windowsBetween(prep: Prep, parts: Design[]): Facade[][] | null {
  const segsFor = (j: number, fi: number, req: number) => {
    const d = parts[j];
    const f = d.floors[fi];
    if (!f) return [];
    const clr = clearance(d.height);
    const out: { a: Pt; b: Pt; need: number }[] = [];
    for (const r of f.shape) for (let k = 0; k < r.length; k++) out.push({ a: r[k], b: r[(k + 1) % r.length], need: req + clr + M_DIST });
    for (const x of d.facades) if (x.floor === fi && x.openings) out.push({ a: x.a, b: x.b, need: 2 * req + M_DIST });
    return out;
  };
  const result: Facade[][] = [];
  for (let i = 0; i < parts.length; i++) {
    const d = parts[i];
    const out: Facade[] = [];
    for (const x of d.facades) {
      if (!x.openings) {
        out.push(x);
        continue;
      }
      const z1 = d.floors[x.floor]?.z1 ?? 0;
      const req = openingsDistance(x.floor + 1, z1);
      const L = P.dist(x.a, x.b);
      // the other buildings, and the whole plot's neighbour sides (a strip only knew its own pieces of them)
      const segs = [
        ...parts.flatMap((_, j) => (j === i ? [] : segsFor(j, x.floor, req))),
        ...prep.neighbours.map((e) => ({ a: e.a, b: e.b, need: req + M_DIST })),
      ].filter((g) => P.distSegmentSegment(x.a, x.b, g.a, g.b) < g.need + 0.05);
      if ((!segs.length && !prep.noEdges) || L < 1e-6) {
        out.push(x);
        continue;
      }
      const n: Pt = [(x.b[1] - x.a[1]) / L, -(x.b[0] - x.a[0]) / L];
      const N = Math.max(2, Math.ceil(L / 0.2) + 1);
      const at = (j: number): Pt => [x.a[0] + ((x.b[0] - x.a[0]) * j) / (N - 1), x.a[1] + ((x.b[1] - x.a[1]) * j) / (N - 1)];
      const ok: boolean[] = [];
      for (let j = 0; j < N; j++) {
        const p = at(j);
        let good = true;
        if (prep.noEdges) {
          // never towards a side set to "no": the first plot edge straight ahead
          let sBest = Infinity;
          let hitNo = false;
          for (const e of prep.eg) {
            const t = rayHit(p, n, e.a, e.b);
            if (t < sBest) {
              sBest = t;
              hitNo = e.kind === 'neighbour' && e.tag.openings === 'no';
            }
          }
          if (hitNo) good = false;
        }
        for (const g of segs) {
          if (!good) break;
          const { pt } = P.closestOnSegment(p, g.a, g.b);
          const dx = pt[0] - p[0];
          const dy = pt[1] - p[1];
          const dd = Math.hypot(dx, dy);
          if (dd >= g.need) continue;
          if (dd < 1e-6 || (n[0] * dx + n[1] * dy) / dd > FACING_DOT) {
            good = false;
            break;
          }
        }
        ok.push(good);
      }
      // runs of ok samples stay windows (shrunk one sample at each inner end, ≥ MIN_WINDOW_RUN); the rest is blank
      let cur = 0;
      let j = 0;
      while (j < N) {
        if (!ok[j]) {
          j++;
          continue;
        }
        let k2 = j;
        while (k2 + 1 < N && ok[k2 + 1]) k2++;
        const s0 = j === 0 ? 0 : j + 1;
        const s1 = k2 === N - 1 ? N - 1 : k2 - 1;
        if (s1 > s0 && ((s1 - s0) / (N - 1)) * L >= MIN_WINDOW_RUN) {
          if (s0 > cur) out.push({ a: at(cur), b: at(s0), floor: x.floor, openings: false });
          out.push({ a: at(s0), b: at(s1), floor: x.floor, openings: true });
          cur = s1;
        }
        j = k2 + 1;
      }
      if (cur < N - 1) out.push({ a: at(cur), b: at(N - 1), floor: x.floor, openings: false });
    }
    for (let fi = 0; fi < d.floors.length; fi++) if (!out.some((x) => x.floor === fi && x.openings)) return null;
    result.push(out);
  }
  return result;
}

/** Several single-building designs → one design D. */
function compose(prep: Prep, parts: Design[], k: number, cap: number, cut: Cut): Design {
  const a = prep.gin.assumptions;
  const nMax = Math.max(...parts.map((d) => d.floors.length));
  const floors: Floor[] = [];
  for (let i = 0; i < nMax; i++) {
    const fs = parts.map((d) => d.floors[i]).filter((f): f is Floor => !!f);
    const shape: Shape = fs.flatMap((f) => f.shape);
    const area = fs.reduce((s, f) => s + f.area, 0);
    let flats: Record<FlatTypeId, number> | undefined;
    for (const f of fs)
      if (f.flats) {
        flats ??= { studio: 0, one: 0, two: 0 };
        for (const id of Object.keys(f.flats) as FlatTypeId[]) flats[id] += f.flats[id];
      }
    floors.push({
      index: i,
      z0: fs[0].z0,
      z1: fs[0].z1,
      shape,
      area,
      use: fs[0].use,
      net: fs.reduce((s, f) => s + (f.net ?? f.area * a.efficiency), 0),
      ...(flats ? { flats } : {}),
    });
  }
  const footprint: Shape = parts.flatMap((d) => d.footprint);
  const openSpace = P.difference(prep.plot, footprint);
  // each part's access path = its strip's open space − its planted zone
  const paths: Shape = parts.flatMap((d) => P.difference(d.openSpace, d.plantedZone));
  const plantedZone = paths.length ? P.difference(openSpace, paths) : openSpace;
  const gfa = floors.reduce((s, f) => s + f.area, 0);
  const F = parts.reduce((s, d) => s + d.metrics.footprint, 0);
  const height = Math.max(...parts.map((d) => d.height));
  const roofDeck = Math.max(...parts.map((d) => d.roofDeck));
  const regime = parts.map((d) => d.regime).reduce((x, y) => (REGIME_ORDER.indexOf(y) > REGIME_ORDER.indexOf(x) ? y : x));
  const sum = (f: (d: Design) => number | undefined) => parts.reduce((s, d) => s + (f(d) ?? 0), 0);
  const res = prep.type === 'residential';
  let flatCounts: Record<FlatTypeId, number> | undefined;
  if (res) {
    flatCounts = { studio: 0, one: 0, two: 0 };
    for (const d of parts) for (const id of Object.keys(flatCounts) as FlatTypeId[]) flatCounts[id] += d.metrics.flatCounts?.[id] ?? 0;
  }
  const strictAny = parts.some((d) => d.metrics.parkingStrict !== undefined);
  const buildings: BuildingPart[] = parts.map((d) => ({
    floors: d.floors,
    height: d.height,
    roofDeck: d.roofDeck,
    gfa: d.metrics.gfa,
    regime: d.regime,
    ...(d.metrics.units !== undefined ? { units: d.metrics.units } : {}),
  }));
  const kind = res ? 'condominium' : 'office';
  const clause = res ? 'plan 2013 cl. 31(11)' : 'ordinance 2530 cl. 5(12)';
  const notes = [
    `${k} separate buildings, each ≤ ${fmt0(cap)} m²: the ${kind} cap (${clause}) is worded per building, while FAR and open space count the whole plot. If the authority reads the cap per plot, use the one-building designs instead.`,
    ...buildings.map(
      (b, i) =>
        `Building ${i + 1}: ${b.floors.length} storey${b.floors.length === 1 ? '' : 's'}, ${fmt0(b.gfa)} m², ${fmt1(b.height)} m${b.units !== undefined && res ? `, ${b.units} flats` : ''}.`,
    ),
    'Buildings stand apart by their own clearances (BMA 55 ¶3: 1 m each, 2 m above 15 m, never shared); windows facing the other building keep the BMA 54 distance from the line between them, so they are ≥ 4 m apart (≥ 6 m from storey 3 or above 9 m). This is the tool’s conservative reading.',
    prep.landlocked
      ? `No road frontage: the plot is cut into ${k} strips of equal area ${cut === 'side' ? 'square to' : 'parallel to'} ${prep.frame.label}, and each building stays within what BMA 52(6) allows without a front open space.`
      : cut === 'side'
        ? `The plot is cut into ${k} strips of equal area square to ${prep.frame.label}, so each building fronts the road on its own strip (BMA 53).`
        : `The plot is too narrow along ${prep.frame.label} to split side by side, so it is cut front to back into ${k} strips of equal area. The front building faces the road; the ones behind it have no road side, so they are kept to what BMA 52(6) allows without a front open space (residential ≤ 3 storeys).`,
  ];
  if (res && flatCounts)
    notes.push(
      `${sum((d) => d.metrics.units)} flats in all (${flatCounts.studio} studio, ${flatCounts.one} 1-bed, ${flatCounts.two} 2-bed), fitted building by building.`,
    );
  const parking = prep.type === 'residential' || prep.type === 'office' ? sum((d) => d.metrics.parking) : undefined;
  if (parking) notes.push(`Parking: ${parking} spaces needed across the buildings (BMA 83–85), not laid out.`);
  if (prep.targetNote) notes.push(prep.targetNote);
  return {
    id: 'D',
    name: NAME_D,
    summary: `${k} buildings · ${fmt0(gfa)} m² GFA · up to ${nMax} storey${nMax === 1 ? '' : 's'} · ${fmt1(height)} m`,
    status: 'ok',
    regime,
    floors,
    facades: parts.flatMap((d) => d.facades),
    footprint,
    openSpace,
    plantedZone,
    roof: parts[0].roof,
    height,
    roofDeck,
    metrics: {
      gfa,
      footprint: F,
      floors: nMax,
      far: prep.A > 0 ? gfa / prep.A : 0,
      openSpace: P.area(openSpace),
      planted: P.area(plantedZone),
      sellable: sum((d) => d.metrics.sellable),
      ...(res ? { units: sum((d) => d.metrics.units), flatCounts } : {}),
      parking,
      ...(strictAny ? { parkingStrict: sum((d) => d.metrics.parkingStrict ?? d.metrics.parking) } : {}),
    },
    notes,
    buildings,
  };
}

/** Design k buildings on k strips; null when a strip can't hold one. */
function tryK(prep: Prep, k: number, build: BuildOne, cut: Cut): Design[] | null {
  const rings = strips(prep, k, cut);
  if (!rings) return null;
  const { gin } = prep;
  const user = gin.assumptions.targetGfa;
  const parts: Design[] = [];
  for (const ring of rings) {
    const subA = Math.abs(P.ringArea(ring));
    const assumptions =
      user !== null && user !== undefined && user > 0 ? { ...gin.assumptions, targetGfa: (user * subA) / prep.A } : gin.assumptions;
    const input: EnvelopeInput = { ring, edges: stripTags(prep, ring), type: gin.type, assumptions, site: gin.site };
    const own = computeEnvelopes(input);
    const envelopes: Partial<Record<RegimeId, Envelope>> = {};
    for (const r of Object.keys(own) as RegimeId[]) {
      const e = clipEnvelope(own[r]!, gin.envelopes[r]);
      if (e) envelopes[r] = e;
    }
    const cap = computeCapacity(input, gin.zone, envelopes);
    if (cap.maxGfa < MIN_PLATE) return null;
    const d = build({ ...input, zone: gin.zone, envelopes, maxGfa: cap.maxGfa });
    if (!d || d.status !== 'ok') return null;
    parts.push(d);
  }
  const fac = windowsBetween(prep, parts);
  if (!fac) return null;
  return parts.map((d, i) => ({ ...d, facades: fac[i] }));
}

/**
 * Design D, or null when it doesn't apply or brings nothing over one capped building. Tries the number of
 * buildings the uncapped capacity suggests, then one fewer; side by side, then front to back (at most four tries).
 */
export function designD(prep: Prep, build: BuildOne): Design | null {
  const o = designDOrWhy(prep, build);
  return typeof o === 'string' ? null : o;
}

/** Design D, or why it isn't offered when the use cap limits the plot (a sentence for the UI), or null. */
export function designDOrWhy(prep: Prep, build: BuildOne): Design | string | null {
  const app = dCheck(prep);
  if (!app) return null;
  if ('why' in app) return app.why;
  const k0 = Math.max(2, Math.min(D_MAX_BUILDINGS, Math.ceil(app.uncapped / app.cap - 1e-6)));
  let best: { parts: Design[]; k: number; gfa: number; cut: Cut } | null = null;
  // side by side first; front to back only when that brings nothing over one capped building (a deep, narrow plot)
  for (const cut of ['side', 'deep'] as Cut[]) {
    if (best && best.gfa > app.cap + 1) break;
    for (const k of k0 > 2 ? [k0, k0 - 1] : [2]) {
      const parts = tryK(prep, k, build, cut);
      if (!parts) continue;
      const gfa = parts.reduce((s, d) => s + d.metrics.gfa, 0);
      if (!best || gfa > best.gfa + 0.5) best = { parts, k, gfa, cut };
    }
  }
  if (!best)
    return (
      'Two or more buildings don\'t fit on this plot: each needs its own part of the road frontage, 1–2 m clear on every side ' +
      '(BMA 55 ¶3) and windows kept back from the others (BMA 54), and the parts that leaves are too small.'
    );
  if (best.gfa <= app.cap + 1)
    return `Split into ${best.k} buildings, this plot holds ${fmt0(best.gfa)} m² in all (the space between them costs floor area), not more than one ${fmt0(app.cap)} m² building.`;
  return compose(prep, best.parts, best.k, app.cap, best.cut);
}
