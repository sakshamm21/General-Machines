/**
 * lon/lat (WGS84) <-> local metres on a tangent plane at a fixed origin.
 * Equirectangular with a local scale: error well under 1 cm across the ~1.5 km study area.
 * Origin: the centre of the study bbox (100.4905,13.7535 to 100.5040,13.7650).
 */
import type { Pt } from './poly';

export type LonLat = [number, number];

const R = 6378137; // WGS84 semi-major axis (m)
const E2 = 0.00669437999014; // first eccentricity squared

export const ORIGIN: LonLat = [100.49725, 13.75925];

function scales(lat0: number) {
  const phi = (lat0 * Math.PI) / 180;
  const s = Math.sin(phi);
  const w = Math.sqrt(1 - E2 * s * s);
  const N = R / w; // prime vertical radius
  const M = (R * (1 - E2)) / (w * w * w); // meridional radius
  return { mPerDegLon: (Math.PI / 180) * N * Math.cos(phi), mPerDegLat: (Math.PI / 180) * M };
}

const S = scales(ORIGIN[1]);

export function toLocal([lon, lat]: LonLat, origin: LonLat = ORIGIN): Pt {
  const s = origin === ORIGIN ? S : scales(origin[1]);
  return [(lon - origin[0]) * s.mPerDegLon, (lat - origin[1]) * s.mPerDegLat];
}

export function toLonLat([x, y]: Pt, origin: LonLat = ORIGIN): LonLat {
  const s = origin === ORIGIN ? S : scales(origin[1]);
  return [origin[0] + x / s.mPerDegLon, origin[1] + y / s.mPerDegLat];
}

export const ringToLocal = (r: LonLat[]): Pt[] => r.map((p) => toLocal(p));
export const ringToLonLat = (r: Pt[]): LonLat[] => r.map((p) => toLonLat(p));
