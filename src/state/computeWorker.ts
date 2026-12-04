/// <reference lib="webworker" />
/**
 * Runs compute() off the main thread so the map keeps 60 fps while a vertex is dragged
 * (a full compute with four designs and their checklists takes ~25–40 ms).
 * Protocol: {type:'site', ctx} once, then {type:'compute', seq, state} → {seq, result} | {seq, error}.
 */
import { compute } from '../engine/compute';
import type { SiteContext, State } from '../types';

let ctx: SiteContext | null = null;

self.onmessage = (e: MessageEvent) => {
  const msg = e.data as { type: 'site'; ctx: SiteContext } | { type: 'compute'; seq: number; state: State };
  if (msg.type === 'site') {
    ctx = msg.ctx;
    return;
  }
  if (!ctx) {
    (self as unknown as Worker).postMessage({ seq: msg.seq, error: 'site not loaded' });
    return;
  }
  try {
    const result = compute(msg.state, ctx);
    (self as unknown as Worker).postMessage({ seq: msg.seq, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ seq: msg.seq, error: String(err) });
  }
};
