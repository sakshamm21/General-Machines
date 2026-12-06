/**
 * The single pure entry point: State → Result (architecture §2, §9).
 *
 *   plot = analysePlot → (invalid: stop with the issues)
 *   envelopes R1–R3 → capacity (binding limit) → designs A, A′, B, C → each checked independently
 *   → rules list → headline regime → warnings
 *
 * Never throws: a generator error becomes an 'infeasible' design, any other error a Result with a warning.
 * Memoised on the identity of the state's fields and the site (the store replaces objects on change).
 */
import type {
  Assumptions,
  Capacity,
  DesignResult,
  EdgeTag,
  Envelope,
  PlotInfo,
  Pt,
  RegimeId,
  Result,
  Ring,
  RuleRow,
  SiteContext,
  State,
} from '../types';
import * as P from '../geo/poly';
import { toLocal } from '../geo/project';
import { useCap } from '../rules/zone';
import { DEFAULT_ASSUMPTIONS } from '../types';
import { analysePlot, frontageIssues } from './plot';
import { computeEnvelope, computeEnvelopes, type EnvelopeInput } from './envelope';
import { computeCapacity } from './capacity';
import { buildRuleRows, mainRegimeFor } from './rulesList';
import { type DesignsMeta, generateDesigns } from './designs';
import { checkDesign } from './check';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

const NEIGHBOUR: EdgeTag = { kind: 'neighbour', openings: 'auto', auto: true };

/**
 * Edge tags for analysePlot's ring. The store keeps the ring CCW with one tag per edge, but analysePlot may
 * drop a repeated vertex or reverse the winding, so match each ring edge to the state edge with the same
 * end points (either direction); anything unmatched falls back to the nearest edge by midpoint.
 */
export function alignEdges(plotLonLat: State['plot'], edges: EdgeTag[], ring: Ring): EdgeTag[] {
  let raw = (plotLonLat ?? []).map((p) => toLocal(p));
  if (raw.length > 1 && P.dist(raw[0], raw[raw.length - 1]) < 1e-9) raw = raw.slice(0, -1);
  const n = raw.length;
  const src = raw.map((a, j) => ({ a, b: raw[(j + 1) % n], tag: edges[j] ?? NEIGHBOUR }));
  const close = (p: Pt, q: Pt) => P.dist(p, q) < 1e-6;
  return ring.map((a, k) => {
    const b = ring[(k + 1) % ring.length];
    const hit = src.find((s) => (close(s.a, a) && close(s.b, b)) || (close(s.a, b) && close(s.b, a)));
    if (hit) return hit.tag;
    const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let best: EdgeTag = NEIGHBOUR;
    let dBest = Infinity;
    for (const s of src) {
      const d = P.distPointSegment(mid, s.a, s.b);
      if (d < dBest) {
        dBest = d;
        best = s.tag;
      }
    }
    return best;
  });
}

function emptyResult(plot: PlotInfo, state: State, t0: number, warnings: string[]): Result {
  const uc = useCap(state.type, state.zone);
  return {
    plot,
    permitted: uc.permitted,
    notPermittedReason: uc.permitted ? undefined : uc.reason,
    rules: [],
    envelopes: {},
    mainRegime: null,
    capacity: null,
    designs: [],
    warnings,
    ms: now() - t0,
  };
}

/** Everything but the designs: plot, envelopes, capacity, rules (a few ms), plus what the designs need. */
interface Base {
  result: Result;
  t0: number;
  stage2: {
    input: EnvelopeInput;
    zone: State['zone'];
    envelopes: Partial<Record<RegimeId, Envelope>>;
    capacity: Capacity;
    ctx: Parameters<typeof checkDesign>[1];
  } | null;
}

/** Same ranges as the Settings fields and the link decoder (engine guard: the engine is also called directly). */
const clampTo = (v: unknown, lo: number, hi: number, dflt: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);

export function sanitizeAssumptions(a: Assumptions | undefined): Assumptions {
  const d = DEFAULT_ASSUMPTIONS;
  const x = a ?? d;
  const mix = Array.isArray(x.flatMix) && x.flatMix.length ? x.flatMix : d.flatMix;
  const flatMix = mix.map((m, i) => ({
    ...m,
    size: clampTo(m.size, 15, 300, d.flatMix[i]?.size ?? 35),
    share: clampTo(m.share, 0, 1, d.flatMix[i]?.share ?? 0),
  }));
  const t = x.targetGfa;
  return {
    groundFloor: clampTo(x.groundFloor, 2.4, 6, d.groundFloor),
    upperResidential: clampTo(x.upperResidential, 2.4, 6, d.upperResidential),
    upperCommercial: clampTo(x.upperCommercial, 2.4, 6, d.upperCommercial),
    roof: x.roof === 'pitched' ? 'pitched' : 'flat',
    efficiency: clampTo(x.efficiency, 0.4, 0.95, d.efficiency),
    flatMix: flatMix.some((m) => m.share > 0) ? flatMix : d.flatMix,
    targetGfa: typeof t === 'number' && Number.isFinite(t) && t > 0 ? Math.min(t, 1e6) : null,
  };
}

function baseUncached(state0: State, site: SiteContext): Base {
  const t0 = now();
  const state: State = { ...state0, assumptions: sanitizeAssumptions(state0.assumptions), edges: state0.edges ?? [] };
  let plot: PlotInfo;
  try {
    plot = analysePlot(state.plot, site);
  } catch (e) {
    plot = { ring: [], area: 0, perimeter: 0, thaiUnits: '', valid: false, issues: [{ level: 'error', message: `Plot error: ${msg(e)}` }] };
  }
  if (!plot.valid) return { result: emptyResult(plot, state, t0, []), t0, stage2: null };

  try {
    const edges = alignEdges(state.plot, state.edges ?? [], plot.ring);
    const input: EnvelopeInput = { ring: plot.ring, edges, type: state.type, assumptions: state.assumptions, site };
    const uc = useCap(state.type, state.zone);
    const warnings: string[] = frontageIssues(edges)
      .filter((i) => i.level !== 'info')
      .map((i) => i.message);

    let envelopes: Partial<Record<RegimeId, Envelope>>;
    if (!uc.permitted) {
      // not permitted (hotel): still show the class 2 envelopes for context
      envelopes = { R2: computeEnvelope(input, 'R2'), R3: computeEnvelope(input, 'R3') };
    } else envelopes = computeEnvelopes(input);

    let capacity: Capacity | null = null;
    try {
      capacity = computeCapacity(input, state.zone, envelopes);
    } catch (e) {
      warnings.push(`Capacity could not be computed: ${msg(e)}`);
    }

    let rules: RuleRow[] = [];
    try {
      rules = buildRuleRows(input, state.zone, envelopes, capacity, plot);
    } catch (e) {
      warnings.push(`Rules list could not be built: ${msg(e)}`);
    }

    let mainRegime: RegimeId | null;
    try {
      mainRegime = mainRegimeFor(input, state.zone, envelopes, capacity);
    } catch {
      mainRegime = (Object.keys(envelopes) as RegimeId[])[0] ?? null;
    }

    const result: Result = {
      plot,
      permitted: uc.permitted,
      notPermittedReason: uc.permitted ? undefined : uc.reason,
      rules,
      envelopes,
      mainRegime,
      capacity,
      designs: [],
      warnings,
      ms: now() - t0,
    };
    const ctx = { ring: plot.ring, edges, type: state.type, zone: state.zone, assumptions: state.assumptions, site, plotArea: plot.area };
    return { result, t0, stage2: uc.permitted && capacity ? { input, zone: state.zone, envelopes, capacity, ctx } : null };
  } catch (e) {
    return { result: emptyResult(plot, state, t0, [`Engine error: ${msg(e)}`]), t0, stage2: null };
  }
}

/** The designs, each checked independently, on top of a base. */
function withDesigns(b: Base): Result {
  if (!b.stage2) return { ...b.result, ms: now() - b.t0 };
  const t1 = now();
  const { input, zone, envelopes, capacity, ctx } = b.stage2;
  const warnings = [...b.result.warnings];
  let designs: DesignResult[] = [];
  const meta: DesignsMeta = {};
  try {
    const ds = generateDesigns({ ...input, zone, envelopes, maxGfa: capacity.maxGfa }, meta);
    designs = ds.map((design) => {
      let checks: DesignResult['checks'] = [];
      try {
        checks = checkDesign(design, ctx);
      } catch (e) {
        checks = [{ id: 'error', label: 'Checklist', status: 'fail', measured: '—', limit: '—', clause: '—', explain: `Checker error: ${msg(e)}` }];
      }
      return { design, checks, pass: design.status === 'ok' && checks.length > 0 && checks.every((c) => c.status !== 'fail') };
    });
  } catch (e) {
    warnings.push(`Designs could not be generated: ${msg(e)}`);
  }
  if (!designs.some((d) => d.pass)) {
    const first = designs.find((d) => d.design.status !== 'ok')?.design.reason;
    warnings.push(`No design fits this plot${first ? `: ${first.charAt(0).toLowerCase()}${first.slice(1)}` : ''}. Each design card says why.`);
  }
  const first = designs.find((d) => d.pass) ?? designs.find((d) => d.design.status === 'ok');
  const mainRegime = first && envelopes[first.design.regime] ? first.design.regime : b.result.mainRegime;
  // ms: the base's own time plus the designs' (a cached base costs nothing again)
  return { ...b.result, designs, splitNote: meta.splitNote, warnings, mainRegime, ms: b.result.ms + (now() - t1) };
}

function computeUncached(state: State, site: SiteContext): Result {
  return withDesigns(baseUncached(state, site));
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// ---------------------------------------------------------------- memo (last input only)

const keysOf = (state: State, site: SiteContext): unknown[] => [state.plot, state.edges, state.type, state.zone, state.assumptions, site];
const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((k, i) => k === b[i]);
let baseMemo: { keys: unknown[]; base: Base } | null = null;
let memo: { keys: unknown[]; result: Result } | null = null;

function baseOf(state: State, site: SiteContext): Base {
  const keys = keysOf(state, site);
  if (baseMemo && same(baseMemo.keys, keys)) return baseMemo.base;
  const base = baseUncached(state, site);
  baseMemo = { keys, base };
  return base;
}

/**
 * The fast part only: plot, envelopes, capacity and rules, with no designs yet (designsPending: true when
 * designs will follow). The worker sends this first so the allowed space follows a drag at frame rate.
 */
export function computeBase(state: State, site: SiteContext): Result {
  const b = baseOf(state, site);
  return b.stage2 ? { ...b.result, designsPending: true } : b.result;
}

export function compute(state: State, site: SiteContext): Result {
  const keys = keysOf(state, site);
  if (memo && same(memo.keys, keys)) return memo.result;
  const result = withDesigns(baseOf(state, site));
  memo = { keys, result };
  return result;
}

/** Uncached entry point (tests, benchmarks). */
export { computeUncached };
