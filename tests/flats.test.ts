/**
 * Flats and parking (v2, G3): net area, the flat mix fitted floor by floor, BMA 2544 cl. 83–85.
 */
import { describe, expect, it } from 'vitest';
import { averageFlat, fitFlats, parkingRequired } from '../src/engine/flats';
import { DEFAULT_FLAT_MIX, type FlatType } from '../src/types';

const MIX_60: FlatType[] = [
  { id: 'studio', label: 'Studio', size: 28, share: 0.3 },
  { id: 'one', label: '1-bed', size: 35, share: 0.5 },
  { id: 'two', label: '2-bed', size: 60, share: 0.2 },
];

describe('fitFlats', () => {
  it('fits the default mix into three 333 m² floors at 75 %', () => {
    const fit = fitFlats([333.3, 333.3, 333.3], 0.75, DEFAULT_FLAT_MIX);
    expect(fit.net).toBeCloseTo(749.9, 1);
    // 250 m² net a floor ÷ 36.9 m² average ≈ 6.8: six flats, then topped up where room is left
    for (const f of fit.floors) {
      expect(f.sellable).toBeLessThanOrEqual(f.net + 1e-6);
      expect(f.flats).toBeGreaterThanOrEqual(6);
      expect(f.net - f.sellable).toBeLessThan(28); // no room left for even a studio
    }
    expect(fit.flats).toBe(fit.counts.studio + fit.counts.one + fit.counts.two);
    // the building mix tracks the shares within one flat each
    expect(Math.abs(fit.counts.studio - 0.3 * fit.flats)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(fit.counts.one - 0.5 * fit.flats)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(fit.counts.two - 0.2 * fit.flats)).toBeLessThanOrEqual(1.5);
  });

  it('counts fewer flats than the gross division v1 used (corridors are not flats)', () => {
    const gfa = 1000;
    const v1 = Math.floor(gfa / 35);
    const fit = fitFlats([gfa / 4, gfa / 4, gfa / 4, gfa / 4], 0.75, DEFAULT_FLAT_MIX);
    expect(fit.flats).toBeLessThan(v1);
    expect(fit.sellable).toBeLessThanOrEqual(750 + 1e-6);
  });

  it('never overfills a floor, whatever the plates and mix', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 300; k++) {
      const plates = Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => rnd() * 600);
      const mix: FlatType[] = [
        { id: 'studio', label: 'S', size: 15 + rnd() * 40, share: rnd() },
        { id: 'one', label: '1', size: 20 + rnd() * 60, share: rnd() },
        { id: 'two', label: '2', size: 40 + rnd() * 120, share: rnd() },
      ];
      const eff = 0.4 + rnd() * 0.55;
      const fit = fitFlats(plates, eff, mix);
      fit.floors.forEach((f, i) => {
        expect(f.net).toBeCloseTo(plates[i] * eff, 6);
        expect(f.sellable).toBeLessThanOrEqual(f.net + 1e-6);
        expect(f.net - f.sellable).toBeLessThan(Math.min(...mix.map((m) => m.size)) + 1e-6);
      });
    }
  });

  it('survives empty or silly input', () => {
    expect(fitFlats([300], 0.75, []).flats).toBe(0);
    expect(fitFlats([300], 0, DEFAULT_FLAT_MIX).flats).toBe(0);
    expect(fitFlats([], 0.75, DEFAULT_FLAT_MIX).flats).toBe(0);
    expect(fitFlats([300], 0.75, [{ id: 'two', label: '2', size: 5000, share: 1 }]).flats).toBe(0);
    // all-zero shares fall back to equal shares
    expect(fitFlats([300], 0.75, DEFAULT_FLAT_MIX.map((m) => ({ ...m, share: 0 }))).flats).toBeGreaterThan(0);
    expect(averageFlat(DEFAULT_FLAT_MIX)).toBeCloseTo(36.9, 6);
  });
});

describe('parkingRequired (BMA 2544 cl. 83–85)', () => {
  it('default mix: every flat under 60 m², no parking', () => {
    const fit = fitFlats([250, 250, 250, 250], 0.75, DEFAULT_FLAT_MIX);
    expect(parkingRequired('residential', fit, fit.sellable, DEFAULT_FLAT_MIX).spaces).toBe(0);
  });

  it('2-beds of 60 m²: one space each, and the stricter reading counts every flat', () => {
    const fit = fitFlats([250, 250, 250, 250], 0.75, MIX_60);
    const p = parkingRequired('residential', fit, fit.sellable, MIX_60);
    expect(fit.counts.two).toBeGreaterThan(0);
    expect(p.spaces).toBe(fit.counts.two);
    expect(p.strict).toBe(fit.flats);
  });

  it('shop: 750 m² usable → 13 spaces (1 per 60 m², rounded up); office of 300 m² GFA stays under the trigger', () => {
    expect(parkingRequired('shop', null, 750, []).spaces).toBe(13);
    expect(parkingRequired('shop', null, 299, []).spaces).toBe(0);
    expect(parkingRequired('office', null, 225, []).spaces).toBe(0);
    expect(parkingRequired('office', null, 300, []).spaces).toBe(5);
    expect(parkingRequired('house', null, 400, []).spaces).toBe(0);
  });
});
