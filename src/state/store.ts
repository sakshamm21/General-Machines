/**
 * App state (Zustand). Shared by the map (src/scene) and the panels (src/ui).
 * Make only additive, small edits here (re-read the file first): two agents use it.
 *
 * Flow: inputs (state) change → scheduleCompute() → compute(state, site.ctx) in a Web Worker (latest state wins,
 * at most one run in flight) → result. Falls back to a synchronous call where Worker is unavailable.
 */
import { create } from 'zustand';
import type {
  Assumptions,
  BuildingType,
  DesignId,
  EdgeTag,
  LonLat,
  RegimeId,
  Result,
  RuleId,
  SiteData,
  State,
  ZoneId,
} from '../types';
import { DEFAULT_ASSUMPTIONS } from '../types';
import { compute } from '../engine/compute';
import { classifyEdges } from '../site/classifyEdges';
import { loadSite } from '../site/loadSite';
import { ringArea } from '../geo/poly';
import { ringToLocal } from '../geo/project';
import { decodeState } from './urlState';

export interface AppStore {
  site: SiteData | null;
  siteError: string | null;
  state: State;
  result: Result | null;
  presetId: string | null; // null = user drawing
  selectedDesign: DesignId | null;
  regimeView: RegimeId | 'auto';
  hoverEdge: number | null;
  hoverRule: RuleId | null;
  dragging: boolean;
  drawing: boolean;
  basemap: 'vector' | 'satellite';
  /** true while the "Roads and sides" editor is open: the map numbers every edge */
  showEdgeNumbers: boolean;
  past: State[];
  future: State[];

  init(): Promise<void>;
  applyPreset(id: string): void;
  /** Load a whole input state (from a shared link), as one undo step. */
  loadState(s: State): void;
  /** Set the plot ring (any winding). Re-classifies auto edges; keeps user overrides when the vertex count is unchanged. */
  setPlot(ring: LonLat[], opts?: { record?: boolean }): void;
  setEdge(i: number, patch: Partial<EdgeTag>): void;
  /** Drop the user's override on edge i and re-run auto-classification for it (UI "reset to auto"). */
  resetEdge(i: number): void;
  setType(t: BuildingType): void;
  setZone(z: ZoneId): void;
  setAssumptions(patch: Partial<Assumptions>): void;
  selectDesign(id: DesignId | null): void;
  setRegimeView(r: RegimeId | 'auto'): void;
  setHoverEdge(i: number | null): void;
  setHoverRule(r: RuleId | null): void;
  setDragging(d: boolean): void;
  setDrawing(d: boolean): void;
  setBasemap(b: 'vector' | 'satellite'): void;
  setShowEdgeNumbers(v: boolean): void;
  clearPlot(): void;
  /** Call at the start of a vertex drag: records the pre-drag state for undo; then setPlot(ring, { record: false }) per move. */
  beginGesture(): void;
  undo(): void;
  redo(): void;
}

const EMPTY_STATE: State = { plot: [], edges: [], type: 'residential', zone: 'S1', assumptions: DEFAULT_ASSUMPTIONS };

/** Return the ring CCW in local metres (reverse the lon/lat ring if needed). */
export function normaliseRing(ring: LonLat[]): LonLat[] {
  const r = ring.slice();
  if (r.length > 1) {
    const a = r[0];
    const b = r[r.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) r.pop();
  }
  return ringArea(ringToLocal(r)) < 0 ? r.reverse() : r;
}

let raf = 0;

/**
 * Compute timing for the ?perf overlay (v2, G4): round trip from an input to its answer, main-thread view.
 * base = plot, envelope, capacity, rules (what follows a drag); full = with the designs. The first full run
 * (worker start, cold code) is kept out of the samples.
 */
export const perfStats = { lastMs: 0, samples: [] as number[], runs: 0, baseLast: 0, baseSamples: [] as number[], warmup: 0 };
const sentAt = new Map<number, number>();
const notePerf = (seqNo: number, phase: 1 | 2, computeMs?: number) => {
  const t = sentAt.get(seqNo);
  if (t === undefined) return;
  // base: the round trip; full: the engine's own time (the worker waits for a pause before the designs)
  const ms = phase === 2 && computeMs !== undefined ? computeMs : performance.now() - t;
  if (phase === 1) {
    perfStats.baseLast = ms;
    perfStats.baseSamples = [...perfStats.baseSamples.slice(-59), ms];
    return;
  }
  sentAt.delete(seqNo);
  for (const k of [...sentAt.keys()]) if (k < seqNo) sentAt.delete(k);
  perfStats.lastMs = ms;
  perfStats.runs += 1;
  if (perfStats.runs === 1) perfStats.warmup = ms;
  else perfStats.samples = [...perfStats.samples.slice(-59), ms];
};

/** Typing in one field is one undo step (v2, G7): commits with the same key within this window coalesce. */
const COALESCE_MS = 1200;
let lastKey: string | null = null;
let lastAt = 0;

// ---- off-main-thread compute (falls back to a synchronous call where Worker isn't available, e.g. tests)
let worker: Worker | null = null;
let workerSiteSent = false;
let seq = 0;

function getWorker(): Worker | null {
  if (worker || typeof Worker === 'undefined') return worker;
  try {
    worker = new Worker(new URL('./computeWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  return worker;
}

export const useStore = create<AppStore>((set, get) => {
  const applyResult = (result: Result | null) => {
    if (!result) {
      set({ result: null });
      return;
    }
    if (result.designsPending) {
      // the fast first answer: keep showing the previous designs (dimmed, hidden on the map) until they follow
      set({ result: { ...result, designs: get().result?.designs ?? [], splitNote: get().result?.splitNote } });
      return;
    }
    const sel = get().selectedDesign;
    const keep = sel && result.designs.some((d) => d.design.id === sel && d.design.status === 'ok');
    const first = result.designs.find((d) => d.design.status === 'ok')?.design.id ?? null;
    set({ result, selectedDesign: keep ? sel : first });
  };

  const runSync = () => {
    const { site, state } = get();
    try {
      const n = ++seq;
      sentAt.set(n, performance.now());
      const r = compute(state, site!.ctx);
      notePerf(n, 2);
      applyResult(r);
    } catch (e) {
      console.error('compute failed', e);
      set({ result: null });
    }
  };

  const send = () => {
    const w = getWorker();
    const { site, state } = get();
    if (!w || !site) return runSync();
    if (!workerSiteSent) {
      w.postMessage({ type: 'site', ctx: site.ctx });
      workerSiteSent = true;
      w.onmessage = (e: MessageEvent) => {
        const msg = e.data as { seq: number; phase?: 1 | 2; result?: Result; error?: string };
        if (msg.seq < seq && msg.phase === 1) return; // a newer input is on its way
        if (msg.error) {
          console.error('compute failed', msg.error);
          set({ result: null });
          return;
        }
        notePerf(msg.seq, msg.phase ?? 2, msg.phase === 2 ? msg.result?.ms : undefined);
        applyResult(msg.result ?? null);
      };
      w.onerror = (e) => {
        // worker unusable (e.g. blocked): fall back to main-thread compute for good
        console.error('compute worker error, falling back', e.message);
        worker?.terminate();
        worker = null;
        workerSiteSent = false;
        runSync();
      };
    }
    const n = ++seq;
    sentAt.set(n, performance.now());
    w.postMessage({ type: 'compute', seq: n, state });
  };

  const scheduleCompute = () => {
    const run = () => {
      raf = 0;
      const { site, state } = get();
      if (!site || state.plot.length < 3) {
        set({ result: null });
        return;
      }
      send(); // the worker keeps only the latest input
    };
    if (typeof requestAnimationFrame === 'undefined') return run();
    if (!raf) raf = requestAnimationFrame(run);
  };

  const commit = (next: State, record = true, key: string | null = null) => {
    const prev = get().state;
    const now = Date.now();
    // a run of edits to the same field (typing "14.5") is one undo step
    const coalesce = record && key !== null && key === lastKey && now - lastAt < COALESCE_MS && get().past.length > 0;
    lastKey = record ? key : null;
    lastAt = now;
    set({
      state: next,
      past: record && !coalesce ? [...get().past.slice(-49), prev] : get().past,
      future: record ? [] : get().future,
    });
    scheduleCompute();
  };

  return {
    site: null,
    siteError: null,
    state: EMPTY_STATE,
    result: null,
    presetId: null,
    selectedDesign: null,
    regimeView: 'auto',
    hoverEdge: null,
    hoverRule: null,
    dragging: false,
    drawing: false,
    basemap: 'vector',
    showEdgeNumbers: false,
    past: [],
    future: [],

    async init() {
      try {
        const site = await loadSite();
        set({ site, siteError: null });
        const fromLink = typeof location !== 'undefined' ? decodeState(location.hash) : null;
        if (fromLink) get().loadState(fromLink);
        else if (site.presets.length) get().applyPreset(site.presets[0].id);
      } catch (e) {
        set({ siteError: String(e) });
      }
    },

    loadState(next) {
      const plot = normaliseRing(next.plot);
      // a ring reversed by normalisation needs its edges reversed too; re-classify if the counts disagree
      const flipped = plot.length > 1 && plot[0] !== next.plot[0];
      const edges =
        next.edges.length === plot.length && !flipped
          ? next.edges.map((e) => ({ ...e }))
          : get().site
            ? classifyEdges(ringToLocal(plot), get().site!.ctx)
            : plot.map(() => ({ kind: 'neighbour' as const, openings: 'auto' as const, auto: true }));
      set({ presetId: null });
      commit({ ...next, plot, edges });
    },

    applyPreset(id) {
      const p = get().site?.presets.find((x) => x.id === id);
      if (!p) return;
      const plot = normaliseRing(p.ring);
      const edges = p.edges.length === plot.length ? p.edges.map((e) => ({ ...e })) : classifyEdges(ringToLocal(plot), get().site!.ctx);
      set({ presetId: id });
      commit({ ...get().state, plot, edges });
    },

    setPlot(ring, opts) {
      const plot = normaliseRing(ring);
      const site = get().site;
      const old = get().state;
      const auto = site ? classifyEdges(ringToLocal(plot), site.ctx) : plot.map(() => ({ kind: 'neighbour' as const, openings: 'auto' as const, auto: true }));
      const edges =
        old.edges.length === plot.length ? auto.map((a, i) => (old.edges[i] && !old.edges[i].auto ? old.edges[i] : a)) : auto;
      commit({ ...old, plot, edges }, opts?.record ?? true);
    },

    setEdge(i, patch) {
      const s = get().state;
      const edges = s.edges.map((e, j) => (j === i ? { ...e, ...patch, auto: false } : e));
      // only number edits coalesce; switching kind or road is its own step
      const numeric = Object.keys(patch).every((k) => k === 'width' || k === 'widthSource');
      commit({ ...s, edges }, true, numeric ? `edge:${i}:width` : null);
    },
    resetEdge(i) {
      const { site, state: s } = get();
      if (!site || i < 0 || i >= s.edges.length || s.plot.length < 3) return;
      const auto = classifyEdges(ringToLocal(s.plot), site.ctx)[i];
      if (!auto) return;
      commit({ ...s, edges: s.edges.map((e, j) => (j === i ? { ...auto, auto: true } : e)) });
    },
    setType(type) {
      commit({ ...get().state, type });
    },
    setZone(zone) {
      commit({ ...get().state, zone });
    },
    setAssumptions(patch) {
      const s = get().state;
      const keys = Object.keys(patch).sort().join(',');
      commit({ ...s, assumptions: { ...s.assumptions, ...patch } }, true, keys === 'roof' ? null : `as:${keys}`);
    },
    selectDesign(selectedDesign) {
      set({ selectedDesign });
    },
    setRegimeView(regimeView) {
      set({ regimeView });
    },
    setHoverEdge(hoverEdge) {
      set({ hoverEdge });
    },
    setHoverRule(hoverRule) {
      set({ hoverRule });
    },
    setDragging(dragging) {
      set({ dragging });
    },
    setDrawing(drawing) {
      set({ drawing });
    },
    setBasemap(basemap) {
      set({ basemap });
    },
    setShowEdgeNumbers(showEdgeNumbers) {
      set({ showEdgeNumbers });
    },
    clearPlot() {
      set({ presetId: null });
      commit({ ...get().state, plot: [], edges: [] });
    },
    beginGesture() {
      set({ past: [...get().past.slice(-49), get().state], future: [] });
    },
    undo() {
      const { past, state, future } = get();
      if (!past.length) return;
      set({ state: past[past.length - 1], past: past.slice(0, -1), future: [state, ...future] });
      scheduleCompute();
    },
    redo() {
      const { past, state, future } = get();
      if (!future.length) return;
      set({ state: future[0], future: future.slice(1), past: [...past, state] });
      scheduleCompute();
    },
  };
});
