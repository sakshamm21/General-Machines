import type { CSSProperties } from 'react';
import { useStore } from '../state/store';
import type { RuleRow, ZoneId } from '../types';
import { RULE_COLORS } from '../scene/colors';
import { ZONES } from '../rules/zone';
import { fmtArea } from './format';

const GROUPS: { id: RuleRow['group']; title: string; sub: (z: ZoneId) => string }[] = [
  { id: 'zoning', title: 'Zoning', sub: (z) => `Bangkok Comprehensive Plan 2013, zone ${ZONES[z].label}` },
  { id: 'ordinance', title: 'Area ordinance', sub: () => 'Outer Rattanakosin 2530, sub-area 1' },
  { id: 'building', title: 'Building control', sub: () => 'BMA Building Control Ordinance 2544' },
];

/** The rules that apply, grouped by instrument. Hover a row with a colour swatch to see the area it removes on the map. */
export default function RulesList({ rules }: { rules: RuleRow[] }) {
  const zone = useStore((s) => s.state.zone);
  const hoverRule = useStore((s) => s.hoverRule);
  const setHoverRule = useStore((s) => s.setHoverRule);

  if (!rules.length) return <p className="muted small">No rules to show for this plot.</p>;

  return (
    <div className="rules" onMouseLeave={() => setHoverRule(null)}>
      {GROUPS.map((g) => {
        const rows = rules.filter((r) => r.group === g.id);
        if (!rows.length) return null;
        return (
          <div key={g.id} className="rule-group">
            <div className="rule-group-head">
              <span className="rule-group-title">{g.title}</span>
              <span className="rule-group-sub">{g.sub(zone)}</span>
            </div>
            <ul className="rule-rows">
              {rows.map((r) => {
                const color = r.ruleId ? RULE_COLORS[r.ruleId] : undefined;
                const lit = !!r.ruleId && hoverRule === r.ruleId;
                return (
                  <li
                    key={r.id}
                    className={`rule-row ${r.ruleId ? 'has-region' : ''} ${lit ? 'is-lit' : ''} ${r.binding ? 'is-binding' : ''}`}
                    data-testid={`rule-${r.id}`}
                    tabIndex={r.ruleId ? 0 : undefined}
                    onMouseEnter={() => setHoverRule(r.ruleId ?? null)}
                    onFocus={() => r.ruleId && setHoverRule(r.ruleId)}
                    onBlur={() => setHoverRule(null)}
                    style={color ? ({ '--rule-color': color } as CSSProperties) : undefined}
                  >
                    <span className={`swatch ${color ? '' : 'swatch-none'}`} aria-hidden />
                    <div className="rule-main">
                      <div className="rule-line">
                        <span className="rule-label">{r.label}</span>
                        <span className="rule-value num">{r.value}</span>
                      </div>
                      <div className="rule-meta">
                        <span className="clause">{r.clause}</span>
                        {r.costM2 != null && Number.isFinite(r.costM2) && r.costM2 > 0.05 && (
                          <span className="rule-cost" title="Plot area this rule removes on its own">
                            costs <b className="num">{fmtArea(r.costM2)}</b>
                          </span>
                        )}
                        {r.binding && <span className="tag tag-bind">binding</span>}
                      </div>
                      {r.note && <div className="rule-note">{r.note}</div>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
