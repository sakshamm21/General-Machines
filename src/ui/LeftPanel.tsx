import { useState } from 'react';
import { useStore } from '../state/store';
import { BUILDING_TYPES } from '../rules/buildingTypes';
import { isCommercial, isResidential, ROOF_ALLOWANCE } from '../rules/zone';
import type { Assumptions } from '../types';
import EdgeList from './EdgeList';
import NumberField from './NumberField';
import Section from './Section';
import { Pencil, Redo, Trash, Undo } from './icons';
import { fmtArea } from './format';
import { usePreset } from './usePreset';

const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

export default function LeftPanel() {
  return (
    <div className="panel-inner">
      <Section title="Plot" id="plot">
        <PlotControls />
      </Section>
      <Section
        title="Edges"
        id="edges"
        hint="Tag each side: the road it faces sets the setback. Hover a row to find it on the map."
      >
        <EdgeList />
      </Section>
      <Section title="Building type" id="type">
        <TypePicker />
      </Section>
      <Section title="Assumptions" id="assumptions" collapsible defaultOpen={false}>
        <AssumptionsForm />
      </Section>
    </div>
  );
}

function PlotControls() {
  const site = useStore((s) => s.site);
  const { preset: current, exact } = usePreset();
  const drawing = useStore((s) => s.drawing);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const hasPlot = useStore((s) => s.state.plot.length >= 3);
  const { applyPreset, setDrawing, undo, redo, clearPlot } = useStore.getState();

  return (
    <div className="plot-controls">
      <div className="preset-list" role="group" aria-label="Example sites">
        {site?.presets.map((p) => (
          <button
            key={p.id}
            className={`preset ${current?.id === p.id ? (exact ? 'is-on' : 'is-edited') : ''}`}
            data-testid={`preset-${p.id}`}
            aria-pressed={current?.id === p.id && exact}
            title={p.description}
            onClick={() => {
              setDrawing(false);
              applyPreset(p.id);
            }}
          >
            <span className="preset-name">
              {p.name}
              {current?.id === p.id && !exact && <span className="tag tag-muted">edited · click to reset</span>}
            </span>
            <span className="preset-desc">{p.description}</span>
          </button>
        ))}
        {!site && <div className="skeleton" style={{ height: 52 }} />}
      </div>

      <div className="btn-row">
        <button
          className={`btn ${drawing ? 'btn-primary' : ''}`}
          data-testid="draw-plot"
          aria-pressed={drawing}
          disabled={!site}
          onClick={() => setDrawing(!drawing)}
        >
          <Pencil />
          {drawing ? 'Drawing… (cancel)' : 'Draw a new plot'}
        </button>
      </div>
      {drawing && (
        <p className="hint" role="status">
          Click points on the map. Click the first point or double-click to finish. <kbd>Esc</kbd> cancels.
        </p>
      )}

      <div className="btn-row">
        <button className="btn btn-sm" data-testid="undo" disabled={!canUndo} onClick={undo} title={`Undo (${MOD}Z)`}>
          <Undo /> Undo
        </button>
        <button className="btn btn-sm" data-testid="redo" disabled={!canRedo} onClick={redo} title={`Redo (${MOD}Shift+Z)`}>
          <Redo /> Redo
        </button>
        <button
          className="btn btn-sm btn-quiet"
          data-testid="clear-plot"
          disabled={!hasPlot}
          onClick={() => {
            setDrawing(false);
            clearPlot();
          }}
          title="Remove the plot (undo brings it back)"
        >
          <Trash /> Clear
        </button>
      </div>
      {hasPlot && !drawing && <p className="muted small">Drag the corners on the map to reshape the plot; everything updates live.</p>}
    </div>
  );
}

function TypePicker() {
  const type = useStore((s) => s.state.type);
  const setType = useStore((s) => s.setType);
  return (
    <div className="type-list" role="radiogroup" aria-label="Building type">
      {BUILDING_TYPES.map((t) => {
        const on = t.id === type;
        return (
          <button
            key={t.id}
            role="radio"
            aria-checked={on}
            data-testid={`type-${t.id}`}
            className={`type-opt ${on ? 'is-on' : ''} ${t.id === 'hotel' ? 'is-banned' : ''}`}
            onClick={() => setType(t.id)}
          >
            <span className="radio-dot" aria-hidden />
            <span className="type-text">
              <span className="type-label">
                {t.label}
                {t.id === 'hotel' && <span className="tag tag-fail">not permitted</span>}
              </span>
              <span className="type-thai" lang="th">
                {t.thai}
              </span>
              {on && <span className="type-blurb">{t.blurb}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function AssumptionsForm() {
  const a = useStore((s) => s.state.assumptions);
  const type = useStore((s) => s.state.type);
  const capacity = useStore((s) => s.result?.capacity ?? null);
  const set = useStore((s) => s.setAssumptions);
  const put = (patch: Partial<Assumptions>) => set(patch);

  const res = isResidential(type);
  const com = isCommercial(type);
  const both = !res && !com;

  return (
    <div className="form-grid">
      <NumberField label="Ground floor height" value={a.groundFloor} min={2.4} max={6} step={0.1} unit="m" testId="as-ground" onCommit={(v) => v != null && put({ groundFloor: v })} />
      {(res || !com) && (
        <NumberField
          label={both ? "Upper, residential" : "Upper floor height"}
          value={a.upperResidential}
          min={2.4}
          max={6}
          step={0.1}
          unit="m"
          testId="as-upper-res"
          onCommit={(v) => v != null && put({ upperResidential: v })}
        />
      )}
      {(com || !res) && (
        <NumberField
          label={both ? "Upper, commercial" : "Upper floor height"}
          value={a.upperCommercial}
          min={2.4}
          max={6}
          step={0.1}
          unit="m"
          testId="as-upper-com"
          onCommit={(v) => v != null && put({ upperCommercial: v })}
        />
      )}

      <div className="field span-2">
        <span className="numfield-label" id="roof-label">
          Roof
        </span>
        <div className="seg seg-sm seg-fill" role="radiogroup" aria-labelledby="roof-label">
          {(['flat', 'pitched'] as const).map((r) => (
            <button key={r} role="radio" aria-checked={a.roof === r} className={a.roof === r ? 'is-on' : ''} data-testid={`roof-${r}`} onClick={() => put({ roof: r })}>
              {r === 'flat' ? `Flat, ${ROOF_ALLOWANCE.flat.toFixed(1)} m parapet` : `Pitched, ${ROOF_ALLOWANCE.pitched.toFixed(1)} m ridge`}
            </button>
          ))}
        </div>
      </div>

      {type === 'residential' && (
        <NumberField
          label="Average unit size"
          value={a.unitSize}
          min={20}
          max={500}
          step={5}
          decimals={0}
          unit="m²"
          testId="as-unit"
          title="Used for the unit count and parking (units of 60 m² or more need one space each)"
          onCommit={(v) => v != null && put({ unitSize: v })}
        />
      )}

      <NumberField
        label="Target GFA"
        value={a.targetGfa}
        min={50}
        max={100000}
        step={50}
        decimals={0}
        unit="m²"
        allowEmpty
        placeholder="legal maximum"
        help={a.targetGfa == null ? (capacity ? `Empty: the legal maximum, ${fmtArea(capacity.maxGfa, 0)}` : 'Empty: the legal maximum') : 'Clear to use the legal maximum'}
        testId="as-target"
        title="Leave empty to use the legal capacity"
        onCommit={(v) => put({ targetGfa: v })}
      />
      <p className="muted small span-2">
        Floor heights are floor to floor. Heights are measured from road level to the highest point, parapet or ridge included (16 m cap). GFA counts every enclosed floor plate, circulation included.
      </p>
    </div>
  );
}
