/**
 * "Rules that apply": one row per rule with its value for this plot, the clause, and (V1) what the
 * rule costs in footprint, read from the main regime's per-rule regions. Pure TypeScript.
 */
import type { Capacity, Envelope, PlotInfo, RegimeId, RuleRow, ZoneId } from '../types';
import {
  CLAUSE,
  H_MAX,
  PLANTED_SHARE,
  REAR_WALKWAY,
  REGIMES,
  SPLAY_LENGTH,
  ZONES,
  farApplies,
  isLarge,
  needsRearWalkway,
  openingsDistance,
  openSpaceRatio,
  parkingSpaces,
  useCap,
} from '../rules/zone';
import { typeLabel } from '../rules/buildingTypes';
import { explainEnvelope, type EnvelopeInput } from './envelope';
import { openSpaceLimit, perStorey, storeyPlan, wideFrontage } from './capacity';

const m2 = (x: number) => `${Math.round(x).toLocaleString('en-US')} m²`;
const m = (x: number) => `${(Math.round(x * 100) / 100).toString()} m`;
const pct = (x: number) => `${Math.round(x * 1000) / 10} %`;

/** Regime of the building at capacity (the fewest storeys that reach the max GFA), else R2, else any. */
export function mainRegimeFor(
  input: EnvelopeInput,
  zone: ZoneId,
  envelopes: Partial<Record<RegimeId, Envelope>>,
  capacity: Capacity | null,
): RegimeId | null {
  if (capacity && capacity.bestFloors > 0) {
    const ps = perStorey(input, zone, envelopes);
    const r = ps[capacity.bestFloors - 1]?.regime;
    if (r && envelopes[r]) return r;
  }
  if (envelopes.R2) return 'R2';
  const keys = Object.keys(envelopes) as RegimeId[];
  return keys[0] ?? null;
}

function widthClass(w: number, cls: 1 | 2): string {
  if (cls === 1) return w < 6 ? 'road < 6 m: 3 m from the centreline' : 'road ≥ 6 m: no class 1 setback';
  if (w < 10) return 'road < 10 m: 6 m from the centreline';
  if (w <= 20) return 'road 10–20 m: width ÷ 10';
  return 'road > 20 m: 2 m';
}

export function buildRuleRows(
  input: EnvelopeInput,
  zone: ZoneId,
  envelopes: Partial<Record<RegimeId, Envelope>>,
  capacity: Capacity | null,
  plot: PlotInfo,
): RuleRow[] {
  const { type, assumptions } = input;
  const A = plot.area;
  const z = ZONES[zone];
  const rows: RuleRow[] = [];
  const binding = capacity?.bindingId;
  const reg = mainRegimeFor(input, zone, envelopes, capacity);
  const env = reg ? envelopes[reg] : undefined;
  const ex = reg ? explainEnvelope(input, reg) : null;
  const cost = (pred: (label: string, ruleId: string, z0: number) => boolean) =>
    env ? env.regions.filter((r) => pred(r.label, r.ruleId, r.z0)).reduce((s, r) => s + r.areaAlone, 0) : undefined;
  const regimeNote = reg ? `Shown for regime ${reg} (${reg === 'R1' ? 'class 1' : reg === 'R2' ? 'class 2, ≤ 15 m' : 'class 2, > 15 m'})` : undefined;

  // ------------------------------------------------ zoning (Plan 2013)
  const farOk = farApplies(type);
  rows.push({
    id: 'far',
    group: 'zoning',
    label: 'Max floor area ratio (FAR)',
    value: farOk ? `${z.far} : 1 → ${m2(z.far * A)}` : 'Not applicable: detached houses are exempt',
    clause: CLAUSE.far[zone],
    binding: binding === 'far',
  });

  // open-space split: which of the two conditions binds at the best storey count
  let osrBinds = false;
  let bmaBinds = false;
  if (binding === 'openspace' && capacity) {
    const os = openSpaceLimit(type, zone, A, capacity.bestFloors);
    osrBinds = os.fOsr < os.fBma;
    bmaBinds = !osrBinds;
  }
  rows.push({
    id: 'osr',
    group: 'zoning',
    label: 'Min open space ratio (OSR)',
    value: farOk ? `${pct(z.osr)} of the total floor area` : 'Not applicable: detached houses are exempt',
    clause: CLAUSE.osr[zone],
    note: farOk ? 'Uncovered open space ÷ total floor area of the building' : undefined,
    binding: osrBinds,
  });
  rows.push({
    id: 'planted',
    group: 'zoning',
    label: 'Permeable planted ground',
    value: farOk ? `≥ ${pct(PLANTED_SHARE)} of the open space` : 'Not applicable: detached houses are exempt',
    clause: CLAUSE.planted[zone],
    note: farOk ? 'Read as 50 % of the open space provided (stricter reading)' : undefined,
  });

  const wide = type === 'shop' && zone === 'S2' ? wideFrontage(input) : false;
  const uc = useCap(type, zone, wide);
  if (type !== 'hotel' && type !== 'office') {
    rows.push({
      id: 'usecap',
      group: 'zoning',
      label: `Use limit: ${typeLabel(type)}`,
      value: uc.cap === null ? 'No floor-area cap' : `≤ ${m2(uc.cap)} total floor area`,
      clause: uc.clause,
      note:
        type === 'shop'
          ? zone === 'S2'
            ? wide
              ? '2,000 m² because the plot has ≥ 16 m of frontage on a road ≥ 16 m wide; applied to total floor area (the plan says operating area)'
              : '2,000 m² would need ≥ 16 m of frontage on a road ≥ 16 m wide; applied to total floor area (the plan says operating area)'
            : 'Applied to total floor area (the plan says operating area: conservative)'
          : type === 'residential'
            ? 'Condo / apartment (อาคารอยู่อาศัยรวม) over 1,000 m² is banned'
            : undefined,
      binding: binding === 'usecap',
    });
  }

  // ------------------------------------------------ ordinance (Outer Rattanakosin 2530)
  rows.push({
    id: 'hotel',
    group: 'ordinance',
    label: 'Hotels',
    value: 'Not permitted, at any size (new or modified)',
    clause: CLAUSE.hotel,
    note: type === 'hotel' ? uc.reason : undefined,
    binding: type === 'hotel',
  });
  if (type === 'office')
    rows.push({
      id: 'usecap',
      group: 'ordinance',
      label: 'Use limit: private office',
      value: `≤ ${m2(uc.cap ?? 0)} total floor area`,
      clause: uc.clause,
      note: 'Stricter than the plan’s 1,000 m²; the ordinance counts all floors together',
      binding: binding === 'usecap',
    });
  rows.push({
    id: 'rowhouse',
    group: 'ordinance',
    label: 'No new rowhouses or shophouses',
    value: 'Free-standing buildings only',
    clause: CLAUSE.rowhouse,
  });
  rows.push({
    id: 'height',
    group: 'ordinance',
    label: 'Max height',
    value: `${H_MAX} m from road level to the highest point (parapet or ridge)`,
    clause: CLAUSE.height,
    ruleId: 'ord5_17_height',
  });

  // ------------------------------------------------ building control (BMA 2544)
  if (type !== 'hotel' && ex) {
    // 2:1
    const lim = ex.twoToOneAtSetback.length
      ? ex.twoToOneAtSetback.reduce((a, b) => (b.limit < a.limit ? b : a))
      : null;
    const bind21 = ex.twoToOneBinding;
    const c21 = cost((_, id) => id === 'bma49_2to1');
    rows.push({
      id: '2to1',
      group: 'building',
      label: 'Height ≤ 2 × distance to the far side of the road',
      value: bind21.length
        ? `Cuts in above ${m(Math.min(...bind21.map((b) => b.zStart)))} (${bind21.map((b) => b.name).join(', ')})`
        : lim
          ? `Doesn't bind: ≥ ${m(lim.limit)} at the ${lim.name} setback line`
          : 'Doesn’t bind: no public road close enough',
      clause: CLAUSE.twoToOne,
      note: 'Checked against every public road within 60 m',
      ruleId: 'bma49_2to1',
      costM2: c21,
    });

    // setbacks, one row per road
    const cls = reg === 'R1' ? 1 : 2;
    const seen = new Set<string>();
    for (const e of ex.edges) {
      if (e.kind !== 'road' || seen.has(e.roadKey)) continue;
      seen.add(e.roadKey);
      const g = e.ground;
      const c = g.ruleId === 'bma50_setback' ? cost((l) => l === g.label) : 0;
      rows.push({
        id: `setback:${e.roadKey}`,
        group: 'building',
        label: `Road setback: ${e.name}`,
        value: `${m(e.setback)} from the plot edge (${m(e.width)} road; ${widthClass(e.width, cls)})`,
        clause: CLAUSE.setback,
        note:
          g.ruleId !== 'bma50_setback'
            ? `Inside the ${m(g.d)} clearance on this side. ${regimeNote ?? ''}`.trim()
            : regimeNote,
        ruleId: 'bma50_setback',
        costM2: c,
      });
    }

    // splay
    for (const s of ex.splays)
      rows.push({
        id: `splay:${s.vertex}`,
        group: 'building',
        label: 'Corner splay',
        value: `${SPLAY_LENGTH} m cut across the corner (${Math.round(s.angle * 10) / 10}°, legs ${m(s.leg)}, ${Math.round(s.area * 10) / 10} m²)`,
        clause: CLAUSE.splay,
        note:
          s.marginal < 0.05
            ? `${s.label.replace(/ \(.*/, '')}: inside the setback strips here, no extra effect`
            : `${s.label.replace(/ \(.*/, '')}: removes ${Math.round(s.marginal * 10) / 10} m² beyond the setbacks`,
        ruleId: 'bma51_splay',
        costM2: cost((_, id) => id === 'bma51_splay'),
      });

    // canals
    const seenC = new Set<string>();
    for (const e of ex.edges) {
      if (e.kind !== 'canal' || seenC.has(e.roadKey)) continue;
      seenC.add(e.roadKey);
      rows.push({
        id: `canal:${e.roadKey}`,
        group: 'zoning',
        label: `Planted strip along ${e.name}`,
        value: `${m(e.ground.ruleId === 'plan40_canal' ? e.ground.d : 0)} (waterway ${e.width < 10 ? '< 10 m' : '≥ 10 m'} wide)`,
        clause: CLAUSE.canal,
        note: 'Applied to any canal plot (conservative)',
        ruleId: 'plan40_canal',
        costM2: cost((l, id) => id === 'plan40_canal' && l.includes(e.name)),
      });
    }

    // openings
    const nb = input.edges.filter((e) => e.kind === 'neighbour');
    const yes = nb.filter((e) => e.openings === 'yes').length;
    const no = nb.filter((e) => e.openings === 'no').length;
    const auto = nb.length - yes - no;
    if (nb.length)
      rows.push({
        id: 'openings',
        group: 'building',
        label: 'Windows, doors, balconies from a neighbour boundary',
        value: `≥ ${openingsDistance(1, 0)} m up to storey 2; ≥ ${openingsDistance(3, 0)} m from storey 3 or above 9 m (here from ${m(ex.openingsBreak)})`,
        clause: CLAUSE.openings,
        note:
          `Neighbour sides: ${auto} auto, ${yes} with windows, ${no} blank. ` +
          (auto ? 'On auto, a blank wall may stand at the clearance line; windows only where the façade is far enough back.' : ''),
        ruleId: 'bma54_openings',
        costM2: cost((_, id, z0) => id === 'bma54_openings' && z0 === 0),
      });

    // clearance
    const clr = reg ? REGIMES[reg].clearance : NaN;
    rows.push({
      id: 'clearance',
      group: 'building',
      label: 'Clear space all round',
      value: `1 m (building ≤ 15 m); 2 m above 15 m${Number.isFinite(clr) ? `; ${m(clr)} here` : ''}`,
      clause: CLAUSE.clearance,
      note: type === 'house' ? 'Houses ≤ 300 m² could put a blank wall closer; the tool keeps 1 m (conservative)' : regimeNote,
      ruleId: 'bma55_clearance',
      costM2: cost((_, id) => id === 'bma55_clearance'),
    });

    // rear walkway
    if (needsRearWalkway(type))
      rows.push({
        id: 'rear',
        group: 'building',
        label: 'Rear walkway (commercial building)',
        value: `≥ ${m(REAR_WALKWAY)}, uncovered, along every neighbour side`,
        clause: CLAUSE.rear,
        note: 'A corner plot has no single rear, so every neighbour side gets it (conservative)',
        ruleId: 'bma52_7_rear',
        costM2: cost((_, id) => id === 'bma52_7_rear'),
      });
  }

  // BMA 52 open space on the land
  const r52 = openSpaceRatio(type);
  if (type !== 'hotel')
    rows.push({
      id: 'openspace52',
      group: 'building',
      label: 'Open space on the land',
      value: `≥ ${pct(r52)} of the plot = ${m2(r52 * A)} → footprint ≤ ${m2((1 - r52) * A)}`,
      clause: CLAUSE.openSpace,
      note: r52 > 0.1 ? 'Residential: 30 %' : 'Non-residential: 10 %',
      binding: bmaBinds,
    });

  if (type !== 'hotel') {
    // frontage (BMA 52(6) / 53)
    const hasRoad = input.edges.some((e) => e.kind === 'road');
    rows.push({
      id: 'frontage',
      group: 'building',
      label: 'Road frontage of the building',
      value: hasRoad
        ? 'Road side > 1/8 of the building perimeter and within 20 m of the road (checked per design)'
        : 'No public-road side: a 6 m front open space and 6 m access road are needed (residential ≤ 3 storeys exempt)',
      clause: CLAUSE.frontOpenSpace,
    });

    // large building
    if (capacity && capacity.bestFloors > 0) {
      const plan = storeyPlan(type, assumptions);
      const deck = plan.roofDeck(capacity.bestFloors);
      const large = isLarge(capacity.maxGfa, deck);
      rows.push({
        id: 'large',
        group: 'building',
        label: 'Large building (> 2,000 m², or roof deck ≥ 15 m and > 1,000 m²)',
        value: large
          ? 'Yes at the capacity: extra requirements apply (not modelled)'
          : `No at the capacity (${m2(capacity.maxGfa)}, roof deck ${m(deck)})`,
        clause: CLAUSE.large,
      });
    }

    // parking
    if (type === 'residential') {
      const gfa = capacity?.maxGfa ?? 0;
      const units = Math.floor(gfa / Math.max(1, assumptions.unitSize));
      const sp = parkingSpaces(type, units, assumptions.unitSize);
      rows.push({
        id: 'parking',
        group: 'building',
        label: 'Parking',
        value:
          sp > 0
            ? `${sp} spaces (1 per unit ≥ 60 m²; ${units} units of ${assumptions.unitSize} m²)`
            : `None required: units of ${assumptions.unitSize} m² are under 60 m²`,
        clause: CLAUSE.parking,
        note: 'Layout not modelled',
      });
    } else if (type === 'shop' || type === 'office') {
      rows.push({
        id: 'parking',
        group: 'building',
        label: 'Parking',
        value: 'May be required for this use; count and layout not modelled',
        clause: CLAUSE.parking,
      });
    }
  }

  return rows;
}
