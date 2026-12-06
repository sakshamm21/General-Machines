import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../state/store';
import { BUILDING_TYPES } from '../rules/buildingTypes';
import { ZONES } from '../rules/zone';
import { EDGE_COLORS } from '../scene/colors';
import type { EdgeTag, Result } from '../types';
import { Callout, CalloutList, type Level } from './Callouts';
import CapacitySummary from './Capacity';
import Designs from './Designs';
import EdgeList from './EdgeList';
import RulesList from './RulesList';
import Settings from './Settings';
import { Chevron, Pencil } from './icons';
import { fmtArea, fmtM } from './format';
import { usePreset } from './usePreset';

/** Short names for the example sites; the full name and description show on hover. */
const PRESET_SHORT: Record<string, string> = { corner: 'Corner site', vacant: 'Vacant lot' };
const TYPE_SHORT: Record<string, string> = {
  residential: 'Condo',
  house: 'House',
  shop: 'Shop',
  office: 'Office',
  hotel: 'Hotel',
};

/**
 * The whole tool in one column: 1 plot (and the roads it faces), 2 building type, then what fits.
 * Everything that is reference or fine-tuning (rules list, zone, floor heights) sits in folds below.
 */
export default function Sidebar() {
  return (
    <div className="sb" data-testid="sidebar">
      <Step n={1} title="Pick a plot">
        <PlotStep />
      </Step>
      <Step n={2} title="Choose a building">
        <TypeStep />
      </Step>
      <ResultStep />
      <MoreFolds />
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="sb-step" aria-label={title}>
      <h2 className="sb-step-title">
        <span className="sb-step-n" aria-hidden>
          {n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ 1 plot */

function PlotStep() {
  const site = useStore((s) => s.site);
  const drawing = useStore((s) => s.drawing);
  const nPts = useStore((s) => s.state.plot.length);
  const plot = useStore((s) => s.result?.plot ?? null);
  const { preset: current, exact } = usePreset();
  const { applyPreset, setDrawing } = useStore.getState();

  return (
    <div className="plot-step">
      <div className="chips" role="group" aria-label="Plot">
        {site?.presets.map((p) => {
          const on = !drawing && current?.id === p.id;
          return (
            <button
              key={p.id}
              className={`chip ${on ? 'is-on' : ''}`}
              data-testid={`preset-${p.id}`}
              aria-pressed={on && exact}
              title={`${p.name}: ${p.description}`}
              onClick={() => {
                setDrawing(false);
                applyPreset(p.id);
              }}
            >
              {PRESET_SHORT[p.id] ?? p.name}
            </button>
          );
        })}
        <button
          className={`chip chip-draw ${drawing ? 'is-on' : ''}`}
          data-testid="draw-plot"
          aria-pressed={drawing}
          disabled={!site}
          onClick={() => setDrawing(!drawing)}
        >
          <Pencil size={13} />
          {drawing ? 'Cancel drawing' : 'Draw your own'}
        </button>
        {!site && <span className="skeleton chip-skeleton" />}
      </div>

      {drawing ? (
        <p className="sb-hint is-active" role="status">
          Click the plot's corners on the map. Click the first corner or double-click to finish.
        </p>
      ) : nPts >= 3 && plot ? (
        <>
          <p className="plot-line" data-testid="plot-summary">
            <b className="num" data-testid="plot-area">
              {fmtArea(plot.area)}
            </b>
            <span className="muted num" title="Thai land units: 1 rai = 1,600 m², 1 ngan = 400 m², 1 sq wah = 4 m²">
              {plot.thaiUnits}
            </span>
            {current && !exact && (
              <button className="link-btn small" onClick={() => applyPreset(current.id)} title="Restore the example site's outline">
                Reset shape
              </button>
            )}
          </p>
          <RoadsLine />
          <p className="sb-hint">Drag the white corners on the map to reshape the plot.</p>
        </>
      ) : null}
    </div>
  );
}

/** The roads the plot faces, with an inline editor for every side. */
function RoadsLine() {
  const edges = useStore(useShallow((s) => s.state.edges));
  const setShowEdgeNumbers = useStore((s) => s.setShowEdgeNumbers);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setShowEdgeNumbers(open);
    return () => setShowEdgeNumbers(false);
  }, [open, setShowEdgeNumbers]);

  const faces = facing(edges);

  return (
    <div className="roads" ref={ref}>
      <div className="roads-line">
        <span className="roads-label">Faces</span>
        <span className="roads-list" data-testid="roads-summary">
          {faces.length ? (
            faces.map((f) => (
              <span key={f.key} className="road-pill" title={`${f.kind === 'road' ? 'Road' : 'Canal'}, ${fmtM(f.width, 1)} wide${f.estimated ? ' (estimated)' : ''}`}>
                <i style={{ background: EDGE_COLORS[f.kind] }} aria-hidden />
                {f.name} <span className="num muted">{fmtM(f.width, 1)}</span>
              </span>
            ))
          ) : (
            <span className="roads-none">no public road (landlocked)</span>
          )}
          <button
            className="link-btn small roads-edit"
            aria-expanded={open}
            data-testid="edit-sides"
            onClick={() => {
              setOpen(!open);
              if (!open) requestAnimationFrame(() => ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
            }}
          >
            {open ? 'Done' : 'Edit sides'}
            <Chevron open={open} size={11} />
          </button>
        </span>
      </div>
      {open && (
        <div className="roads-editor">
          <p className="sb-hint">
            Numbers match the sides on the map. The road a side faces, and its width, set the setback.
          </p>
          <EdgeList />
        </div>
      )}
    </div>
  );
}

function facing(edges: EdgeTag[]) {
  const out: { key: string; kind: 'road' | 'canal'; name: string; width: number; estimated: boolean }[] = [];
  for (const e of edges) {
    if (e.kind === 'neighbour') continue;
    const name = e.name || (e.kind === 'road' ? 'Unnamed road' : 'Unnamed canal');
    const key = `${e.kind}|${e.roadId ?? name}|${e.width ?? 0}`;
    if (out.some((o) => o.key === key)) continue;
    out.push({ key, kind: e.kind, name, width: e.width ?? 0, estimated: e.widthSource !== 'user' });
  }
  return out;
}

/* ------------------------------------------------------------------ 2 building type */

function TypeStep() {
  const type = useStore((s) => s.state.type);
  const setType = useStore((s) => s.setType);
  const info = BUILDING_TYPES.find((t) => t.id === type);
  return (
    <div className="type-step">
      <div className="chips" role="radiogroup" aria-label="Building type">
        {BUILDING_TYPES.map((t) => {
          const on = t.id === type;
          return (
            <button
              key={t.id}
              role="radio"
              aria-checked={on}
              data-testid={`type-${t.id}`}
              className={`chip ${on ? 'is-on' : ''} ${t.id === 'hotel' ? 'is-banned' : ''}`}
              title={`${t.label} · ${t.thai}`}
              onClick={() => setType(t.id)}
            >
              {TYPE_SHORT[t.id] ?? t.label}
            </button>
          );
        })}
      </div>
      {info && (
        <p className="sb-hint">
          <b>{info.label}</b>{' '}
          <span lang="th" className="muted">
            {info.thai}
          </span>
          . {info.blurb}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ result */

function ResultStep() {
  const site = useStore((s) => s.site);
  const siteError = useStore((s) => s.siteError);
  const result = useStore((s) => s.result);
  const nPts = useStore((s) => s.state.plot.length);
  const drawing = useStore((s) => s.drawing);

  let body: ReactNode;
  if (siteError) {
    body = (
      <Callout level="error" title="The site data could not be loaded">
        {siteError}. Reload the page; if it persists, the data files are missing from this deployment.
      </Callout>
    );
  } else if (!site) {
    body = (
      <div aria-busy="true">
        <div className="skeleton" style={{ height: 64 }} />
        <div className="skeleton" style={{ height: 160, marginTop: 10 }} />
      </div>
    );
  } else if (nPts < 3) {
    body = (
      <p className="muted" data-testid="empty-state">
        {drawing ? 'Finish the outline on the map to see what fits.' : 'Pick an example site or draw a plot to see what fits.'}
      </p>
    );
  } else if (!result) {
    body = (
      <p className="muted" aria-busy="true">
        Working out the rules for this plot…
      </p>
    );
  } else if (!result.plot.valid) {
    body = <InvalidPlot result={result} />;
  } else {
    body = <Results result={result} />;
  }

  return (
    <section className="sb-step sb-result" aria-label="What fits" data-testid="results">
      <h2 className="sb-step-title">
        <span className="sb-step-n" aria-hidden>
          3
        </span>
        See what fits
      </h2>
      {body}
    </section>
  );
}

function InvalidPlot({ result }: { result: Result }) {
  const issues = result.plot.issues.length ? result.plot.issues : [{ level: 'error' as const, message: 'This outline is not a usable plot.' }];
  return (
    <div data-testid="invalid-plot">
      <CalloutList items={issues} />
      <p className="muted small">Drag a corner to fix the outline, press Undo, or pick an example site.</p>
    </div>
  );
}

function Results({ result }: { result: Result }) {
  const notes: { level: Level; message: string }[] = [
    ...result.plot.issues,
    ...result.warnings.map((w) => ({ level: 'warn' as const, message: w })),
  ];
  return (
    <>
      <CalloutList items={notes} />
      {!result.permitted && (
        <div className="not-permitted" data-testid="not-permitted">
          <b>Not permitted here.</b> {result.notPermittedReason || 'This building type is not permitted on this plot.'}
        </div>
      )}
      {result.capacity && result.permitted && (
        <CapacitySummary
          capacity={result.capacity}
          plotArea={result.plot.area}
          split={result.designs.find((d) => d.design.id === 'D' && d.design.status === 'ok')}
          noSplit={result.splitNote}
        />
      )}
      {result.permitted && <Designs designs={result.designs} noSplit={result.splitNote} />}
    </>
  );
}

/* ------------------------------------------------------------------ folds */

function MoreFolds() {
  const rules = useStore((s) => (s.result?.plot.valid ? s.result.rules : null));
  const zone = useStore((s) => s.state.zone);
  return (
    <div className="folds">
      {rules && rules.length > 0 && (
        <Fold id="rules" title="Rules that apply" meta={`${rules.length}`}>
          <p className="sb-hint">Hover a rule with a colour swatch to see the part of the plot it takes away.</p>
          <RulesList rules={rules} />
        </Fold>
      )}
      <Fold id="settings" title="Settings" meta={`Zone ${ZONES[zone].label}`}>
        <Settings />
      </Fold>
    </div>
  );
}

function Fold({ id, title, meta, children }: { id: string; title: string; meta?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className={`fold ${open ? 'is-open' : ''}`} data-section={id}>
      <button className="fold-head" aria-expanded={open} onClick={() => setOpen(!open)} data-testid={`fold-${id}`}>
        <Chevron open={open} size={12} />
        <span className="fold-title">{title}</span>
        {meta && (
          <span className="fold-meta" lang="th">
            {meta}
          </span>
        )}
      </button>
      {open && <div className="fold-body">{children}</div>}
    </section>
  );
}
