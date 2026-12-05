import { normaliseRing, useStore } from '../state/store';
import type { LonLat, Preset } from '../types';

const same = (a: LonLat[], b: LonLat[]) =>
  a.length === b.length && a.every((p, i) => Math.abs(p[0] - b[i][0]) < 1e-9 && Math.abs(p[1] - b[i][1]) < 1e-9);

/**
 * Which example site the current plot is: `exact` when the outline is the preset's own (also after undo),
 * `edited` when it started from a preset and was reshaped since.
 */
export function usePreset(): { preset: Preset | undefined; exact: boolean } {
  const site = useStore((s) => s.site);
  const presetId = useStore((s) => s.presetId);
  const plot = useStore((s) => s.state.plot);
  if (!site || plot.length < 3) return { preset: undefined, exact: false };
  const hit = site.presets.find((p) => same(normaliseRing(p.ring), plot));
  if (hit) return { preset: hit, exact: true };
  return { preset: site.presets.find((p) => p.id === presetId), exact: false };
}
