import { useState } from 'react';
import { useStore } from '../state/store';
import type { CheckRow, CheckStatus, DesignResult, RegimeId } from '../types';
import { COLORS } from '../scene/colors';
import { fmtArea, fmtInt, fmtM, fmtNum, plural } from './format';
import { Bang, Check, Chevron, Cross, Dash, IGlyph } from './icons';

export const REGIME_LABEL: Record<RegimeId, string> = {
  R1: 'Class 1 setbacks, low-rise',
  R2: 'Class 2 setbacks, ≤ 15 m',
  R3: 'Class 2 setbacks, > 15 m',
};

const STATUS_META: Record<CheckStatus, { label: string; color: string; Icon: typeof Check }> = {
  pass: { label: 'pass', color: COLORS.pass, Icon: Check },
  fail: { label: 'fail', color: COLORS.fail, Icon: Cross },
  warn: { label: 'warn', color: COLORS.warn, Icon: Bang },
  info: { label: 'info', color: COLORS.info, Icon: IGlyph },
  na: { label: 'n/a', color: '#8a8f98', Icon: Dash },
};

export default function Designs({ designs }: { designs: DesignResult[] }) {
  const selected = useStore((s) => s.selectedDesign);
  const select = useStore((s) => s.selectDesign);
  if (!designs.length) return <p className="muted small">No concept designs for this input.</p>;
  const ok = designs.filter((d) => d.design.status === 'ok');
  const passing = ok.filter((d) => d.pass).length;
  const current = designs.find((d) => d.design.id === selected && d.design.status === 'ok');

  return (
    <div className="designs" data-section="designs">
      <div className="designs-head">
        <h3>Concept designs</h3>
        <span className={`designs-count ${passing > 0 ? 'is-pass' : 'is-fail'}`}>
          {fmtInt(passing)} of {fmtInt(designs.length)} pass
        </span>
      </div>
      <p className="muted small">Select one to see it on the map and check it against every rule.</p>
      <div className="dz-list">
        {designs.map((d) => (
          <DesignRow key={d.design.id} d={d} selected={selected === d.design.id} onSelect={() => select(d.design.id)} />
        ))}
      </div>
      {current && <DesignDetail key={current.design.id} d={current} />}
    </div>
  );
}

/** "A · Compact block" -> "Compact block" (the badge carries the letter). */
const shortName = (name: string) => name.replace(/^[^·]{1,8}·\s*/, '');

function DesignRow({ d, selected, onSelect }: { d: DesignResult; selected: boolean; onSelect(): void }) {
  const { design: g, pass } = d;
  const infeasible = g.status !== 'ok';
  const m = g.metrics;

  return (
    <button
      className={`dz ${selected ? 'is-selected' : ''} ${infeasible ? 'is-infeasible' : ''}`}
      data-testid={`design-${g.id}`}
      onClick={onSelect}
      disabled={infeasible}
      aria-pressed={selected}
      aria-label={`${g.name}${infeasible ? ', does not fit' : pass ? ', passes' : ', fails'}`}
      title={infeasible ? g.reason : g.summary}
    >
      <span className="dz-badge">{g.id.replace('_', ' ')}</span>
      <span className="dz-title">
        <span className="dz-name">{shortName(g.name)}</span>
        <span className="dz-sub num">
          {infeasible ? g.reason || 'Does not fit the allowed envelope.' : `${fmtArea(m.gfa, 0)} · ${plural(m.floors, 'storey')} · ${fmtM(g.height)}`}
        </span>
      </span>
      {infeasible ? (
        <span className="verdict verdict-na">No fit</span>
      ) : pass ? (
        <span className="verdict verdict-pass" data-testid={`verdict-${g.id}`}>
          <Check size={11} /> Pass
        </span>
      ) : (
        <span className="verdict verdict-fail" data-testid={`verdict-${g.id}`}>
          <Cross size={11} /> Fail
        </span>
      )}
    </button>
  );
}

/** The selected design: a few numbers, then its checklist. */
function DesignDetail({ d }: { d: DesignResult }) {
  const { design: g, checks } = d;
  const m = g.metrics;
  return (
    <div className="dz-detail" data-testid="design-detail">
      <div className="dz-detail-head">
        <span className="dz-detail-title">{g.name}</span>
        <span className={`regime-chip regime-${g.regime}`} title={`${REGIME_LABEL[g.regime]}, ${g.roof.type} roof +${fmtM(g.roof.allowance)}`}>
          {g.regime} · {REGIME_LABEL[g.regime]}
        </span>
      </div>
      <dl className="dz-facts">
        <Metric k="Floor area" v={fmtArea(m.gfa, 0)} />
        <Metric k="Footprint" v={fmtArea(m.footprint, 0)} />
        <Metric k="Open space" v={fmtArea(m.openSpace, 0)} />
        <Metric k="FAR" v={fmtNum(m.far, 2)} />
        {m.units != null && <Metric k="Units" v={fmtInt(m.units)} />}
        {m.parking != null && <Metric k="Parking" v={m.parking > 0 ? fmtInt(m.parking) : 'none'} />}
      </dl>
      {g.notes.length > 0 && <p className="dz-notes">{g.notes.join(' ')}</p>}
      <Checklist checks={checks} counts={countChecks(checks)} />
    </div>
  );
}

function Metric({ k, v }: { k: string; v: string }) {
  return (
    <div className="metric">
      <dt>{k}</dt>
      <dd className="num">{v}</dd>
    </div>
  );
}

type Counts = Record<CheckStatus, number>;
function countChecks(rows: CheckRow[]): Counts {
  const c: Counts = { pass: 0, fail: 0, warn: 0, info: 0, na: 0 };
  for (const r of rows) c[r.status] = (c[r.status] ?? 0) + 1;
  return c;
}
function Checklist({ checks, counts }: { checks: CheckRow[]; counts: Counts }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [all, setAll] = useState(false);
  const toggle = (id: string) => {
    const s = new Set(open);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    setOpen(s);
  };

  return (
    <div className="checklist" data-testid="checklist">
      <div className="checklist-head">
        <span className="checklist-title">Checklist</span>
        <span className="checklist-counts">
          {(['fail', 'pass', 'warn', 'info', 'na'] as CheckStatus[])
            .filter((s) => counts[s] > 0)
            .map((s, i) => (
              <span key={s} className={`count count-${s}`}>
                {i > 0 && <span className="dot-sep"> · </span>}
                <b className="num">{counts[s]}</b> {STATUS_META[s].label}
              </span>
            ))}
        </span>
        <button className="link-btn small" onClick={() => setAll(!all)}>
          {all ? 'Hide details' : 'Show details'}
        </button>
      </div>
      <ul className="check-rows">
        {checks.map((c) => {
          const meta = STATUS_META[c.status] ?? STATUS_META.na;
          const expanded = all || open.has(c.id);
          return (
            <li key={c.id} className={`check-row check-${c.status} ${expanded ? 'is-open' : ''}`} data-testid={`check-${c.id}`}>
              <button className="check-main" onClick={() => toggle(c.id)} aria-expanded={expanded}>
                <span className="check-icon" style={{ background: meta.color }} title={meta.label} aria-label={meta.label}>
                  <meta.Icon size={11} />
                </span>
                <span className="check-label">{c.label}</span>
                <span className="check-measured num">{c.measured || '–'}</span>
                <Chevron open={expanded} size={12} className="check-chev" />
              </button>
              {expanded && (
                <div className="check-detail">
                  {(c.limit || c.clause) && (
                    <p className="check-limit">
                      {c.limit && (
                        <>
                          Limit <span className="num">{c.limit}</span>
                        </>
                      )}
                      {c.limit && c.clause && ' · '}
                      {c.clause && <span className="clause">{c.clause}</span>}
                    </p>
                  )}
                  <p>{c.explain || 'No further detail for this check.'}</p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
