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
import { analysePlot, frontageIssues } from './plot';
import { computeEnvelope, computeEnvelopes, type EnvelopeInput } from './envelope';
import { computeCapacity } from './capacity';
import { buildRuleRows, mainRegimeFor } from './rulesList';
import { generateDesigns } from './designs';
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

function computeUncached(state: State, site: SiteContext): Result {
  const t0 = now();
  let plot: PlotInfo;
  try {
    plot = analysePlot(state.plot, site);
  } catch (e) {
    plot = { ring: [], area: 0, perimeter: 0, thaiUnits: '', valid: false, issues: [{ level: 'error', message: `Plot error: ${msg(e)}` }] };
  }
  if (!plot.valid) return emptyResult(plot, state, t0, []);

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

    let designs: DesignResult[] = [];
    if (uc.permitted && capacity) {
      const ds = generateDesigns({ ...input, zone: state.zone, envelopes, maxGfa: capacity.maxGfa });
      const ctx = { ring: plot.ring, edges, type: state.type, zone: state.zone, assumptions: state.assumptions, site, plotArea: plot.area };
      designs = ds.map((design) => {
        let checks: DesignResult['checks'] = [];
        try {
          checks = checkDesign(design, ctx);
        } catch (e) {
          checks = [{ id: 'error', label: 'Checklist', status: 'fail', measured: '—', limit: '—', clause: '—', explain: `Checker error: ${msg(e)}` }];
        }
        return { design, checks, pass: design.status === 'ok' && checks.length > 0 && checks.every((c) => c.status !== 'fail') };
      });
      if (!designs.some((d) => d.pass)) {
        const first = designs.find((d) => d.design.status !== 'ok')?.design.reason;
        warnings.push(`No design fits this plot${first ? `: ${first.charAt(0).toLowerCase()}${first.slice(1)}` : ''}. Each design card says why.`);
      }
    }

    let rules: RuleRow[] = [];
    try {
      rules = buildRuleRows(input, state.zone, envelopes, capacity, plot);
    } catch (e) {
      warnings.push(`Rules list could not be built: ${msg(e)}`);
    }

    const first = designs.find((d) => d.pass) ?? designs.find((d) => d.design.status === 'ok');
    let mainRegime: RegimeId | null = first && envelopes[first.design.regime] ? first.design.regime : null;
    if (!mainRegime) {
      try {
        mainRegime = mainRegimeFor(input, state.zone, envelopes, capacity);
      } catch {
        mainRegime = (Object.keys(envelopes) as RegimeId[])[0] ?? null;
      }
    }

    return {
      plot,
      permitted: uc.permitted,
      notPermittedReason: uc.permitted ? undefined : uc.reason,
      rules,
      envelopes,
      mainRegime,
      capacity,
      designs,
      warnings,
      ms: now() - t0,
    };
  } catch (e) {
    return emptyResult(plot, state, t0, [`Engine error: ${msg(e)}`]);
  }
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// ---------------------------------------------------------------- memo (last input only)

let memo: { keys: unknown[]; result: Result } | null = null;

export function compute(state: State, site: SiteContext): Result {
  const keys: unknown[] = [state.plot, state.edges, state.type, state.zone, state.assumptions, site];
  if (memo && memo.keys.length === keys.length && memo.keys.every((k, i) => k === keys[i])) return memo.result;
  const result = computeUncached(state, site);
  memo = { keys, result };
  return result;
}

/** Uncached entry point (tests, benchmarks). */
export { computeUncached };
