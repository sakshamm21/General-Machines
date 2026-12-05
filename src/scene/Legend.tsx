/**
 * Compact map legend (bottom-left of the map). Subscribes only to the few derived values it shows,
 * so it re-renders when the rule set or the selected design changes, not on every drag frame.
 */
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { RuleId } from '../types';
import { useStore } from '../state/store';
import { COLORS, EDGE_COLORS, RULE_COLORS } from './colors';
import { currentDesign, currentEnvelope, currentRegime } from './massing';

/** Short names for the legend (the rules list carries the full label and clause). */
export const RULE_SHORT: Record<RuleId, string> = {
  bma50_setback: 'Road setback',
  bma51_splay: 'Corner splay',
  plan40_canal: 'Canal strip',
  bma54_openings: 'Window distance',
  bma55_clearance: 'Boundary clearance',
  bma52_7_rear: 'Rear walkway',
  bma49_2to1: '2 : 1 plane',
  ord5_17_height: '16 m height cap',
};

const ORDER = Object.keys(RULE_COLORS) as RuleId[];

const hatch = (c: string) => ({
  backgroundColor: `${c}29`,
  backgroundImage: `repeating-linear-gradient(135deg, ${c} 0 1.6px, transparent 1.6px 5px)`,
  borderColor: c,
});

export default function Legend() {
  const [open, setOpen] = useState(false); // the sidebar carries the key colours; the full legend is on demand
  const view = useStore(
    useShallow((s) => {
      const env = currentEnvelope(s);
      const rules = env ? ORDER.filter((id) => env.regions.some((r) => r.ruleId === id)) : [];
      const d = currentDesign(s);
      return {
        regime: currentRegime(s),
        hMax: env?.hMax ?? null,
        rules: rules.join(','),
        design: d ? d.name : null,
        hasPlot: s.state.plot.length >= 3,
        hoverRule: s.hoverRule,
      };
    }),
  );
  const setHoverRule = useStore((s) => s.setHoverRule);
  const rules = view.rules ? (view.rules.split(',') as RuleId[]) : [];

  if (!open) {
    return (
      <button className="kx-legend kx-legend-closed" onClick={() => setOpen(true)} aria-label="Show legend" data-testid="legend-open">
        Legend
      </button>
    );
  }

  return (
    <div className="kx-legend" data-testid="map-legend">
      <div className="kx-legend-head">
        <span>Legend</span>
        <button className="kx-legend-x" onClick={() => setOpen(false)} aria-label="Hide legend" title="Hide legend">
          ×
        </button>
      </div>
      <ul>
        {view.regime && (
          <li>
            <i className="kx-sw kx-sw-env" style={{ background: `${COLORS.envelope}55`, borderColor: COLORS.envelope }} />
            Allowed envelope · {view.regime}
            {view.hMax != null ? `, up to ${view.hMax} m` : ''}
          </li>
        )}
        {view.design && (
          <li>
            <i className="kx-sw kx-sw-design" style={{ background: COLORS.designFloor, borderColor: COLORS.designSlab }} />
            {view.design}
          </li>
        )}
        {view.hasPlot && (
          <li>
            <i className="kx-sw kx-sw-edges">
              <b style={{ background: EDGE_COLORS.road }} />
              <b style={{ background: EDGE_COLORS.canal }} />
              <b style={{ background: EDGE_COLORS.neighbour }} />
            </i>
            Plot edge: road · canal · neighbour
          </li>
        )}
        <li>
          <i className="kx-sw" style={{ background: COLORS.contextMeasured }} />
          Building, height from OSM
        </li>
        <li>
          <i className="kx-sw" style={{ background: COLORS.contextEstimated }} />
          Building, height estimated
        </li>
        <li>
          <i className="kx-sw kx-sw-zone" style={{ borderColor: COLORS.zone }} />
          Sub-area 1 (rules valid inside)
        </li>
      </ul>
      {rules.length > 0 && (
        <>
          <div className="kx-legend-sub">Area each rule removes</div>
          <ul>
            {rules.map((id) => (
              <li
                key={id}
                className={`kx-legend-rule${view.hoverRule === id ? ' is-hover' : ''}`}
                onMouseEnter={() => setHoverRule(id)}
                onMouseLeave={() => setHoverRule(null)}
                data-testid={`legend-rule-${id}`}
              >
                <i className="kx-sw" style={hatch(RULE_COLORS[id])} />
                {RULE_SHORT[id]}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
