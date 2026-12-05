import { useEffect, useState } from 'react';
import { perfStats } from '../state/store';

/** `?perf` in the address: is the tool smooth on this machine? (v2, G4) */
export const PERF_ON = typeof location !== 'undefined' && new URLSearchParams(location.search).has('perf');

interface Snap {
  fps: number;
  frames: number;
  last: number;
  median: number;
  p95: number;
  runs: number;
  gpu: string;
  baseMedian: number;
  baseLast: number;
  warmup: number;
}

const pct = (v: number[], q: number) => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

function gpuName(canvas: HTMLCanvasElement | undefined): string {
  try {
    const gl = (canvas?.getContext('webgl2') ?? canvas?.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return 'unknown';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch {
    return 'unknown';
  }
}

/**
 * Frame rate counts the map's own render events, so it reads 0 while nothing moves: orbit or drag a corner
 * to measure. "Allowed space" is the round trip from an input to the envelope on the map (worker included);
 * "designs" is the engine's own time for the designs and checklists, which follow once the input pauses.
 */
export default function PerfOverlay() {
  const [snap, setSnap] = useState<Snap | null>(null);
  useEffect(() => {
    let frames = 0;
    let total = 0;
    let hooked: { off(e: string, f: () => void): void } | null = null;
    const onRender = () => {
      frames += 1;
      total += 1;
    };
    let gpu = 'unknown';
    const iv = setInterval(() => {
      const map = window.__map;
      if (map && !hooked) {
        map.on('render', onRender);
        hooked = map;
        gpu = gpuName(map.getCanvas());
      }
      setSnap({
        fps: frames,
        frames: total,
        last: perfStats.lastMs,
        median: pct(perfStats.samples, 0.5),
        p95: pct(perfStats.samples, 0.95),
        runs: perfStats.runs,
        gpu,
        baseMedian: pct(perfStats.baseSamples, 0.5),
        baseLast: perfStats.baseLast,
        warmup: perfStats.warmup,
      });
      frames = 0;
    }, 1000);
    return () => {
      clearInterval(iv);
      hooked?.off('render', onRender);
    };
  }, []);
  if (!snap) return null;
  const tone = (v: number, good: number, ok: number, lowerIsBetter = false) =>
    (lowerIsBetter ? v <= good : v >= good) ? 'is-good' : (lowerIsBetter ? v <= ok : v >= ok) ? 'is-ok' : 'is-bad';
  return (
    <div className="perf" data-testid="perf" role="status" aria-label="Performance">
      <div>
        <b className={snap.fps ? tone(snap.fps, 50, 30) : ''}>{snap.fps}</b> fps <span className="muted">(map frames last second; orbit to measure)</span>
      </div>
      <div>
        allowed space <b className={tone(snap.baseMedian, 16, 33, true)}>{snap.baseMedian.toFixed(0)}</b> ms median, last {snap.baseLast.toFixed(0)} ms{' '}
        <span className="muted">(input to map)</span>
      </div>
      <div>
        designs <b className={tone(snap.median, 50, 100, true)}>{snap.median.toFixed(0)}</b> ms median, <b className={tone(snap.p95, 80, 150, true)}>{snap.p95.toFixed(0)}</b> ms p95,
        last {snap.last.toFixed(0)} ms, {Math.max(0, snap.runs - 1)} runs{' '}
        <span className="muted">(engine time; first run {snap.warmup.toFixed(0)} ms left out)</span>
      </div>
      <div className="muted perf-gpu" title={snap.gpu}>
        GPU: {snap.gpu}
      </div>
    </div>
  );
}
