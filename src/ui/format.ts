/** Number formatting for the panels: thousands separators, fixed decimals, units. */

const cache = new Map<number, Intl.NumberFormat>();
function nf(d: number): Intl.NumberFormat {
  let f = cache.get(d);
  if (!f) {
    f = new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    cache.set(d, f);
  }
  return f;
}

const ok = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

/** 1546.8 → "1,546.8" (d decimals); non-finite → "–". Avoids "-0.0". */
export function fmtNum(v: number | null | undefined, d = 1): string {
  if (!ok(v)) return '–';
  const s = nf(d).format(v);
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s;
}

/** Whole number with separators: 1000 → "1,000". */
export const fmtInt = (v: number | null | undefined) => fmtNum(ok(v) ? Math.round(v) : v, 0);

/** "1,546.8 m²" */
export const fmtArea = (v: number | null | undefined, d = 1) => (ok(v) ? `${fmtNum(v, d)} m²` : '–');

/** "13.5 m" (lengths and heights) */
export const fmtM = (v: number | null | undefined, d = 1) => (ok(v) ? `${fmtNum(v, d)} m` : '–');

/** 0.1 → "10 %"; 0.075 → "7.5 %" */
export function fmtPct(v: number | null | undefined, d?: number): string {
  if (!ok(v)) return '–';
  const p = v * 100;
  const dd = d ?? (Math.abs(p - Math.round(p)) < 1e-9 ? 0 : 1);
  return `${fmtNum(p, dd)} %`;
}

/** Compute time: "3.2 ms", "<1 ms". */
export function fmtMs(v: number | null | undefined): string {
  if (!ok(v)) return '–';
  if (v < 1) return '< 1 ms';
  return `${fmtNum(v, v < 10 ? 1 : 0)} ms`;
}

/** Parse a user-typed number ("1,000", " 3.5 ") → number or null. */
export function parseNum(s: string): number | null {
  const t = s.replace(/[,\s_]/g, '');
  if (t === '' || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** Plural helper: plural(2, 'floor') → "2 floors". */
export const plural = (n: number, one: string, many = `${one}s`) => `${fmtInt(n)} ${n === 1 ? one : many}`;
