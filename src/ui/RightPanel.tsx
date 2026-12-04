import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../state/store';
import type { RegimeId, Result } from '../types';
import { REGIMES } from '../rules/zone';
import CapacityCard from './CapacityCard';
import { Callout, CalloutList, type Level } from './Callouts';
import Designs, { REGIME_LABEL } from './Designs';
import RulesList from './RulesList';
import Section from './Section';
import { fmtArea, fmtM, fmtMs } from './format';

const NAV = [
  { id: 'summary', label: 'Summary' },
  { id: 'rules', label: 'Rules' },
  { id: 'designs', label: 'Designs' },
] as const;

export default function RightPanel() {
  const site = useStore((s) => s.site);
  const siteError = useStore((s) => s.siteError);
  const result = useStore((s) => s.result);
  const nPts = useStore((s) => s.state.plot.length);
  const drawing = useStore((s) => s.drawing);

  let body: ReactNode;
  if (siteError) {
    body = (
      <div className="state-pad">
        <Callout level="error" title="The site data could not be loaded">
          {siteError}. Reload the page; if it persists, the data files are missing from this deployment.
        </Callout>
      </div>
    );
  } else if (!site) {
    body = (
      <div className="state-pad" aria-busy="true">
        <p className="muted">Loading the Khaosan site data…</p>
        <div className="skeleton" style={{ height: 120 }} />
        <div className="skeleton" style={{ height: 200 }} />
      </div>
    );
  } else if (nPts < 3) {
    body = <EmptyState drawing={drawing} />;
  } else if (!result) {
    body = (
      <div className="state-pad" aria-busy="true">
        <p className="muted">Working out the rules for this plot…</p>
      </div>
    );
  } else if (!result.plot.valid) {
    body = <InvalidPlot result={result} />;
  } else {
    return <Results result={result} />;
  }
  return (
    <div className="rp">
      <div className="rp-scroll">{body}</div>
      <Footer ms={result?.ms} />
    </div>
  );
}

function EmptyState({ drawing }: { drawing: boolean }) {
  return (
    <div className="empty" data-testid="empty-state">
      <h2>{drawing ? 'Drawing a plot' : 'Start with a plot'}</h2>
      <ol>
        <li>
          Pick an example site on the left, or choose <b>Draw a new plot</b> and click its corners on the map. Click the first point or double-click to finish.
        </li>
        <li>Check the edge list: tag the sides that face a road and confirm the road widths.</li>
        <li>Choose a building type. The rules, the allowed 3D envelope and concept designs appear here and update as you edit.</li>
      </ol>
      <p className="muted small">Plots must lie in Outer Rattanakosin sub-area 1 (around Khaosan Road), where these rules apply.</p>
    </div>
  );
}

function InvalidPlot({ result }: { result: Result }) {
  const issues = result.plot.issues.length ? result.plot.issues : [{ level: 'error' as const, message: 'This outline is not a usable plot.' }];
  return (
    <div className="state-pad" data-testid="invalid-plot">
      <h2 className="state-title">This plot can't be assessed</h2>
      <CalloutList items={issues} />
      <p className="muted small">
        Drag a corner to fix the outline, use Undo, or pick an example site. Area {fmtArea(result.plot.area)}.
      </p>
    </div>
  );
}

function Results({ result }: { result: Result }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string>('summary');

  // Scroll-spy: highlight the section whose top is nearest above the viewport's top.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      const top = el.getBoundingClientRect().top;
      let cur: string = NAV[0].id;
      for (const n of NAV) {
        const s = el.querySelector<HTMLElement>(`[data-section="${n.id}"]`);
        if (s && s.getBoundingClientRect().top - top < 60) cur = n.id;
      }
      if (el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 4) cur = NAV[NAV.length - 1].id;
      setActive(cur);
    };
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [result]);

  const go = (id: string) => {
    const el = scrollRef.current;
    const s = el?.querySelector<HTMLElement>(`[data-section="${id}"]`);
    if (el && s) el.scrollTo({ top: Math.max(0, s.offsetTop - 2), behavior: 'smooth' });
  };

  const notes: { level: Level; message: string }[] = [
    ...result.plot.issues,
    ...result.warnings.map((w) => ({ level: 'warn' as const, message: w })),
  ];
  const okDesigns = result.designs.filter((d) => d.design.status === 'ok');
  const nPass = okDesigns.filter((d) => d.pass).length;

  return (
    <div className="rp">
      <nav className="rp-nav" aria-label="Results sections">
        {NAV.map((n) => (
          <button key={n.id} className={active === n.id ? 'is-on' : ''} onClick={() => go(n.id)}>
            {n.label}
            {n.id === 'designs' && result.designs.length > 0 && (
              <span className={`nav-count ${nPass > 0 ? 'is-pass' : 'is-fail'}`}>
                {nPass}/{result.designs.length}
              </span>
            )}
          </button>
        ))}
      </nav>
      <div className="rp-scroll" ref={scrollRef} data-testid="results">
        <section className="section" data-section="summary">
          <CalloutList items={notes} />
          {!result.permitted && (
            <div className="card not-permitted" data-testid="not-permitted">
              <div className="eyebrow">Not permitted here</div>
              <p>{result.notPermittedReason || 'This building type is not permitted on this plot.'}</p>
            </div>
          )}
          {result.capacity && <CapacityCard capacity={result.capacity} plotArea={result.plot.area} />}
          <EnvelopeView result={result} />
        </section>

        <Section title="Rules that apply" id="rules" hint="Hover a coloured rule to see the part of the plot it takes away.">
          <RulesList rules={result.rules} />
        </Section>

        <Section title="Concept designs" id="designs">
          {result.permitted ? (
            <Designs designs={result.designs} />
          ) : (
            <p className="muted small">No designs: this building type is not permitted in sub-area 1. Choose another type on the left.</p>
          )}
        </Section>
      </div>
      <Footer ms={result.ms} />
    </div>
  );
}

function EnvelopeView({ result }: { result: Result }) {
  const view = useStore((s) => s.regimeView);
  const setView = useStore((s) => s.setRegimeView);
  const regimes = (['R1', 'R2', 'R3'] as RegimeId[]).filter((r) => result.envelopes[r]);
  if (!regimes.length) return null;
  const shown: RegimeId | null = view === 'auto' ? result.mainRegime : result.envelopes[view] ? view : result.mainRegime;
  const env = shown ? result.envelopes[shown] : undefined;

  return (
    <div className="card envelope-card" data-testid="envelope-view">
      <div className="env-head">
        <span className="eyebrow">Allowed envelope on the map</span>
        <span className="muted small">Auto follows the selected design</span>
      </div>
      <div className="seg seg-env" role="radiogroup" aria-label="Envelope regime">
        <button role="radio" aria-checked={view === 'auto'} className={view === 'auto' ? 'is-on' : ''} onClick={() => setView('auto')} data-testid="regime-auto">
          <span className="seg-main">Auto</span>
          <span className="seg-sub">{result.mainRegime ?? '–'}</span>
        </button>
        {regimes.map((r) => (
          <button
            key={r}
            role="radio"
            aria-checked={view === r}
            className={view === r ? 'is-on' : ''}
            onClick={() => setView(r)}
            data-testid={`regime-${r}`}
            title={`${REGIME_LABEL[r]}: ${REGIMES[r].clearance} m clearance`}
          >
            <span className="seg-main">{r}</span>
            <span className="seg-sub num">{fmtArea(result.envelopes[r]!.groundArea, 0)}</span>
          </button>
        ))}
      </div>
      {env && (
        <p className="env-desc">
          <b>{env.regime}</b> · {REGIME_LABEL[env.regime]} · {REGIMES[env.regime].clearance} m side clearance · top at {fmtM(env.hMax, 0)}. Ground slice{' '}
          <b className="num">{fmtArea(env.groundArea)}</b>
          {result.plot.area > 0 && <span className="muted"> ({Math.round((env.groundArea / result.plot.area) * 100)} % of the plot)</span>}.
        </p>
      )}
    </div>
  );
}

function Footer({ ms }: { ms?: number }) {
  const basemap = useStore((s) => s.basemap);
  return (
    <footer className="rp-foot">
      {ms != null && <span className="num">Computed in {fmtMs(ms)}</span>}
      <span className="attrib">
        ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap
        </a>{' '}
        contributors · OpenFreeMap · OpenMapTiles{basemap === 'satellite' ? ' · Esri World Imagery' : ''}
      </span>
    </footer>
  );
}
