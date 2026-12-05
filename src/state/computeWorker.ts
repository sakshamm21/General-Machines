/// <reference lib="webworker" />
/**
 * Runs compute() off the main thread so the map stays smooth while a vertex is dragged.
 *
 * Two answers per input (v2): the fast base (plot, envelopes, capacity, rules: a few ms) right away, then the
 * designs and their checklists (30–100 ms) once the input has been still for DESIGN_DELAY_MS. While a corner is
 * dragged the allowed space follows at frame rate and the designs catch up when the drag pauses. Only the
 * latest input is ever computed.
 *
 * Protocol: {type:'site', ctx} once, then {type:'compute', seq, state} →
 *   {seq, phase: 1, result} (designsPending when designs follow) and {seq, phase: 2, result} | {seq, error}.
 */
import { compute, computeBase } from '../engine/compute';
import type { SiteContext, State } from '../types';

/** Quiet time before the designs are computed (ms): longer than a drag's frame gap. */
const DESIGN_DELAY_MS = 60;

let ctx: SiteContext | null = null;
let job: { seq: number; state: State } | null = null;
let busy = false;
const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function run() {
  busy = true;
  try {
    while (job) {
      const j = job;
      job = null;
      try {
        const base = computeBase(j.state, ctx!);
        post({ seq: j.seq, phase: 1, result: base });
        if (!base.designsPending) continue;
        await sleep(DESIGN_DELAY_MS);
        if (job) continue; // a newer input arrived: its base first
        post({ seq: j.seq, phase: 2, result: compute(j.state, ctx!) });
      } catch (err) {
        post({ seq: j.seq, error: String(err) });
      }
      // let messages that arrived during the designs replace the job before the loop goes on
      await sleep(0);
    }
  } finally {
    busy = false;
  }
}

self.onmessage = (e: MessageEvent) => {
  const msg = e.data as { type: 'site'; ctx: SiteContext } | { type: 'compute'; seq: number; state: State };
  if (msg.type === 'site') {
    ctx = msg.ctx;
    return;
  }
  if (!ctx) {
    post({ seq: msg.seq, error: 'site not loaded' });
    return;
  }
  job = { seq: msg.seq, state: msg.state };
  if (!busy) void run();
};
