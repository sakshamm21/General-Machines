import { useState } from 'react';
import { useStore } from '../state/store';
import type { CheckRow, CheckStatus, DesignResult, RegimeId } from '../types';
import { COLORS } from '../scene/colors';
import { fmtArea, fmtInt, fmtM, fmtNum } from './format';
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

  return (
    <div className="designs">
      <p className="muted small designs-sum">
        {fmtInt(ok.length)} of {fmtInt(designs.length)} schemes fit; {fmtInt(passing)} pass every check. Select one to show it on the map.
      </p>
      {designs.map((d) => (
        <DesignCard key={d.design.id} d={d} selected={selected === d.design.id} onSelect={() => select(d.design.id)} />
      ))}
    </div>
  );
}

function DesignCard({ d, selected, onSelect }: { d: DesignResult; selected: boolean; onSelect(): void }) {
  const { design: g, checks, pass } = d;
  const infeasible = g.status !== 'ok';
  const m = g.metrics;
  const counts = countChecks(checks);

  return (
    <article className={`card design ${selected ? 'is-selected' : ''} ${infeasible ? 'is-infeasible' : ''}`} data-testid={`design-${g.id}`}>
      <button className="design-head" onClick={onSelect} disabled={infeasible} aria-pressed={selected} aria-label={`${g.name}${infeasible ? ', does not fit' : pass ? ', passes' : ', fails'}`}>
        <span className="design-badge">{g.id.replace('_', ' ')}</span>
        <span className="design-title">
          <span className="design-name">{g.name}</span>
          <span className="design-summary">{g.summary}</span>
        </span>
        {infeasible ? (
          <span className="verdict verdict-na">No fit</span>
        ) : pass ? (
          <span className="verdict verdict-pass" data-testid={`verdict-${g.id}`}>
            <Check size={12} /> Pass
          </span>
        ) : (
          <span className="verdict verdict-fail" data-testid={`verdict-${g.id}`}>
            <Cross size={12} /> Fail
          </span>
        )}
      </button>

      {infeasible ? (
        <p className="design-reason">{g.reason || 'No design of this kind fits the allowed envelope.'}</p>
      ) : (
        <>
          <dl className="metrics">
            <Metric k="GFA" v={fmtArea(m.gfa)} strong />
            <Metric k="Floors" v={fmtInt(m.floors)} />
            <Metric k="Height" v={fmtM(g.height)} />
            <Metric k="Footprint" v={fmtArea(m.footprint)} />
            <Metric k="FAR" v={fmtNum(m.far, 2)} />
            <Metric k="Open space" v={fmtArea(m.openSpace)} />
            <Metric k="Planted" v={fmtArea(m.planted)} />
            {m.units != null && <Metric k="Units" v={fmtInt(m.units)} />}
            {m.parking != null && <Metric k="Parking" v={m.parking > 0 ? `${fmtInt(m.parking)} spaces` : 'none required'} />}
          </dl>
          <div className="design-foot">
            <span className={`regime-chip regime-${g.regime}`} title={REGIME_LABEL[g.regime]}>
              {g.regime} · {REGIME_LABEL[g.regime]}
            </span>
            <span className="roof-note muted small">
              {g.roof.type === 'flat' ? 'flat roof' : 'pitched roof'} +{fmtM(g.roof.allowance)}
            </span>
          </div>
          {g.notes.length > 0 && (
            <ul className="design-notes">
              {g.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
          {selected ? (
            <Checklist checks={checks} counts={counts} />
          ) : (
            <button className="link-btn" onClick={onSelect}>
              Show on map and open the checklist ({summary(counts)})
            </button>
          )}
        </>
      )}
    </article>
  );
}

function Metric({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className={`metric ${strong ? 'is-strong' : ''}`}>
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
function summary(c: Counts) {
  return (['fail', 'pass', 'warn', 'info', 'na'] as CheckStatus[])
    .filter((s) => c[s] > 0)
    .map((s) => `${c[s]} ${STATUS_META[s].label}`)
    .join(' · ');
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
                <span className="check-text">
                  <span className="check-label">{c.label}</span>
                  <span className="check-vals">
                    <span className="num">{c.measured || '–'}</span>
                    {c.limit && (
                      <>
                        <span className="muted"> vs </span>
                        <span className="num">{c.limit}</span>
                      </>
                    )}
                    {c.clause && <span className="clause"> · {c.clause}</span>}
                  </span>
                </span>
                <Chevron open={expanded} size={12} className="check-chev" />
              </button>
              {expanded && (
                <div className="check-detail">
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
