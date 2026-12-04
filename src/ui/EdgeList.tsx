import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../state/store';
import type { EdgeKind, EdgeTag, Openings, Preset, Pt, SiteContext } from '../types';
import { dist, distPointSegment } from '../geo/poly';
import { ringToLocal } from '../geo/project';
import { canalStrip, roadSetback } from '../rules/zone';
import { EDGE_COLORS } from '../scene/colors';
import NumberField from './NumberField';
import { fmtM, fmtNum } from './format';
import { Info } from './icons';
import Tooltip from './Tooltip';
import { usePreset } from './usePreset';

const KIND_LABEL: Record<EdgeKind, string> = { road: 'Road', canal: 'Canal', neighbour: 'Neighbour' };

const SOURCE_LABEL: Record<string, string> = {
  osm: 'estimated from OSM width tag',
  polygon: 'estimated from the OSM road-area polygon',
  gap_p25: 'estimated from the gap between building rows (25th percentile)',
  manual: 'estimated from aerial imagery',
  default: 'default for this road class',
  user: 'set by you',
};

export const OPENINGS_HELP =
  'Openings (BMA 2544 cl. 54, D13b). Auto: the design decides per façade, so blank walls may stand at the 1 m clearance line ' +
  'and windows go where there is room. Yes: every façade facing this boundary has windows, so it must stay 2 m back ' +
  '(storeys 1–2, up to 9 m) or 3 m back (storey 3 and above, or above 9 m). No: blank wall on this side.';

interface Near {
  id: string;
  name: string;
  width: number;
  widthSource?: EdgeTag['widthSource'];
  d: number;
}

function nearest(lines: { id: string; name: string; width: number; widthSource?: EdgeTag['widthSource']; lines: Pt[][] }[], mid: Pt): Near[] {
  return lines
    .map((r) => {
      let d = Infinity;
      for (const l of r.lines) for (let k = 0; k + 1 < l.length; k++) d = Math.min(d, distPointSegment(mid, l[k], l[k + 1]));
      return { id: r.id, name: r.name, width: r.width, widthSource: r.widthSource, d };
    })
    .sort((a, b) => a.d - b.d);
}

function sameTag(a: EdgeTag, b: EdgeTag) {
  return a.kind === b.kind && (a.roadId ?? '') === (b.roadId ?? '') && (a.width ?? 0) === (b.width ?? 0) && a.openings === b.openings && (a.name ?? '') === (b.name ?? '');
}

export default function EdgeList() {
  const plot = useStore((s) => s.state.plot);
  const edges = useStore((s) => s.state.edges);
  const site = useStore((s) => s.site);
  const hoverEdge = useStore((s) => s.hoverEdge);
  const setHoverEdge = useStore((s) => s.setHoverEdge);

  const local = useMemo(() => ringToLocal(plot), [plot]);
  const { preset } = usePreset();

  if (plot.length < 3) {
    return <p className="muted small">Edges appear here once there is a plot.</p>;
  }

  return (
    <ol className="edge-list" onMouseLeave={() => setHoverEdge(null)}>
      {edges.map((e, i) => {
        const a = local[i];
        const b = local[(i + 1) % local.length];
        if (!a || !b) return null;
        return (
          <EdgeRow
            key={i}
            i={i}
            n={edges.length}
            tag={e}
            a={a}
            b={b}
            ctx={site?.ctx ?? null}
            preset={preset}
            hovered={hoverEdge === i}
            onHover={setHoverEdge}
          />
        );
      })}
    </ol>
  );
}

function EdgeRow({
  i,
  tag,
  a,
  b,
  ctx,
  preset,
  hovered,
  onHover,
}: {
  i: number;
  n: number;
  tag: EdgeTag;
  a: Pt;
  b: Pt;
  ctx: SiteContext | null;
  preset: Preset | undefined;
  hovered: boolean;
  onHover(i: number | null): void;
}) {
  const setEdge = useStore((s) => s.setEdge);
  const resetEdge = useStore((s) => s.resetEdge);
  const len = dist(a, b);
  const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

  const roads = useMemo(() => (ctx ? nearest(ctx.roads, mid).slice(0, 10) : []), [ctx, mid[0], mid[1]]);
  const canals = useMemo(() => (ctx ? nearest(ctx.canals, mid).slice(0, 6) : []), [ctx, mid[0], mid[1]]);

  const presetTag = preset && preset.edges[i];
  const origin = tag.auto ? 'auto' : presetTag && sameTag(tag, presetTag) ? 'preset' : 'user';
  const originLabel = origin === 'auto' ? 'auto-detected' : origin === 'preset' ? 'preset' : 'set by you';
  const originShort = origin === 'auto' ? 'auto' : origin === 'preset' ? 'preset' : 'yours';

  const setKind = (kind: EdgeKind) => {
    if (kind === tag.kind) return;
    if (kind === 'neighbour') {
      setEdge(i, { kind, roadId: undefined, name: undefined, width: undefined, widthSource: undefined });
    } else if (kind === 'road') {
      const r = roads[0];
      if (r) setEdge(i, { kind, roadId: r.id, name: r.name, width: r.width, widthSource: r.widthSource ?? 'default' });
      else setEdge(i, { kind, roadId: 'custom', name: 'Unnamed road', width: 6, widthSource: 'user' });
    } else {
      const c = canals[0];
      if (c) setEdge(i, { kind, roadId: c.id, name: c.name, width: c.width, widthSource: 'osm' });
      else setEdge(i, { kind, roadId: 'custom', name: 'Unnamed canal', width: 8, widthSource: 'user' });
    }
  };

  const pickLine = (list: Near[], id: string, kind: 'road' | 'canal') => {
    if (id === 'custom') {
      setEdge(i, { roadId: 'custom', name: kind === 'road' ? 'Unnamed road' : 'Unnamed canal', width: tag.width ?? (kind === 'road' ? 6 : 8), widthSource: 'user' });
      return;
    }
    const r = list.find((x) => x.id === id);
    if (r) setEdge(i, { roadId: r.id, name: r.name, width: r.width, widthSource: r.widthSource ?? (kind === 'road' ? 'default' : 'osm') });
  };

  const list = tag.kind === 'road' ? roads : tag.kind === 'canal' ? canals : [];
  // Keep the current road in the options even if it is not among the nearest.
  const options: Near[] =
    tag.roadId && tag.roadId !== 'custom' && !list.some((r) => r.id === tag.roadId)
      ? [...list, { id: tag.roadId, name: tag.name ?? tag.roadId, width: tag.width ?? 0, widthSource: tag.widthSource, d: NaN }]
      : list;

  const w = tag.width ?? 0;
  const s2 = roadSetback(w, 2);
  const s1 = roadSetback(w, 1);
  const estimated = tag.widthSource !== 'user';

  return (
    <li
      className={`edge-row ${hovered ? 'is-hovered' : ''}`}
      data-testid={`edge-${i}`}
      onMouseEnter={() => onHover(i)}
      onFocus={() => onHover(i)}
    >
      <div className="edge-head">
        <span className="edge-chip" style={{ background: EDGE_COLORS[tag.kind] }} title={`Edge ${i + 1}: ${KIND_LABEL[tag.kind]}`}>
          {i + 1}
        </span>
        <select
          className="select select-sm edge-kind"
          aria-label={`Edge ${i + 1} kind`}
          data-testid={`edge-kind-${i}`}
          value={tag.kind}
          onChange={(e) => setKind(e.target.value as EdgeKind)}
        >
          <option value="road">Road</option>
          <option value="canal">Canal</option>
          <option value="neighbour">Neighbour</option>
        </select>
        <span className="edge-len num" title="Edge length">
          {fmtM(len, 1)}
        </span>
        <span
          className={`origin origin-${origin}`}
          title={origin === 'user' ? 'You changed this edge' : origin === 'preset' ? 'Tagged by the example site' : 'Tagged automatically from the road and canal data'}
        >
          <span className="lbl-long">{originLabel}</span>
          <span className="lbl-short">{originShort}</span>
        </span>
        {!tag.auto && ctx ? (
          <button className="btn-icon" title="Reset to the auto-detected tag" aria-label={`Reset edge ${i + 1} to auto`} data-testid={`edge-reset-${i}`} onClick={() => resetEdge(i)}>
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 8a5 5 0 1 0 1.6-3.7M3 2.5v2.8h2.8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        ) : (
          <span className="btn-icon-spacer" aria-hidden />
        )}
      </div>

      {(tag.kind === 'road' || tag.kind === 'canal') && (
        <div className="edge-body">
          <div className="edge-field">
            <select
              className="select select-sm"
              aria-label={`Edge ${i + 1} ${tag.kind}`}
              data-testid={`edge-road-${i}`}
              value={tag.roadId ?? 'custom'}
              onChange={(e) => pickLine(options, e.target.value, tag.kind as 'road' | 'canal')}
            >
              {options.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {Number.isFinite(r.d) ? ` · ${fmtNum(r.d, 0)} m` : ''}
                </option>
              ))}
              <option value="custom">{tag.kind === 'road' ? 'Other road…' : 'Other canal…'}</option>
            </select>
          </div>
          {tag.roadId === 'custom' && (
            <div className="edge-field">
              <NameField
                label={`Edge ${i + 1} ${tag.kind} name`}
                value={tag.name ?? ''}
                placeholder={tag.kind === 'road' ? 'Road name' : 'Canal name'}
                onCommit={(name) => setEdge(i, { name })}
              />
            </div>
          )}
          <div className="edge-field edge-width">
            <NumberField
              label="Width"
              value={tag.width ?? null}
              min={1}
              max={120}
              step={0.5}
              decimals={2}
              unit="m"
              testId={`edge-width-${i}`}
              title={tag.kind === 'road' ? 'Right-of-way width, building line to building line' : 'Water width'}
              onCommit={(v) => v != null && setEdge(i, { width: v, widthSource: 'user' })}
            />
            <span className={`tag ${estimated ? 'tag-warn' : 'tag-muted'}`} title={SOURCE_LABEL[tag.widthSource ?? 'default'] ?? ''}>
              {estimated ? 'estimated' : 'set by you'}
            </span>
          </div>
          {tag.kind === 'road' ? (
            <div
              className="edge-result"
              title="BMA 2544 cl. 50, measured from this edge. Class 2: buildings over 2 storeys or 8 m, shops, offices and large buildings. Class 1: low-rise residential."
            >
              Setback <b className="num">{fmtM(s2, 2)}</b> class 2
              {Math.abs(s1 - s2) > 1e-9 && (
                <span className="muted">
                  {' · '}
                  <span className="num">{s1 > 0 ? fmtM(s1, 2) : 'none'}</span> class 1
                </span>
              )}
            </div>
          ) : (
            <div className="edge-result" title="Plan 2013 cl. 40: a planted strip along the canal bank, 3 m for canals under 10 m wide, 6 m otherwise">
              Planted strip <b className="num">{fmtM(canalStrip(w), 0)}</b> <span className="muted">canal {w < 10 ? 'under 10 m' : '10 m or wider'}</span>
            </div>
          )}
        </div>
      )}

      {tag.kind === 'neighbour' && (
        <div className="edge-body edge-openings">
          <span className="edge-sub">Windows</span>
          <div className="seg seg-sm" role="radiogroup" aria-label={`Edge ${i + 1} openings`}>
            {(['auto', 'yes', 'no'] as Openings[]).map((o) => (
              <button
                key={o}
                role="radio"
                aria-checked={tag.openings === o}
                className={tag.openings === o ? 'is-on' : ''}
                data-testid={`edge-openings-${i}-${o}`}
                onClick={() => setEdge(i, { openings: o })}
              >
                {o === 'auto' ? 'Auto' : o === 'yes' ? 'Yes' : 'No'}
              </button>
            ))}
          </div>
          <Tooltip tip={OPENINGS_HELP} className="help" label="About openings">
            <Info />
          </Tooltip>
          {tag.openings !== 'auto' && (
            <span className="edge-result edge-result-inline">
              {tag.openings === 'yes' ? 'Windows on this side: façade kept 2 m back (3 m from storey 3 or above 9 m).' : 'Blank wall on this side: 1 m clearance (2 m above 15 m).'}
            </span>
          )}
        </div>
      )}
    </li>
  );
}

/** Free-text name; commits on blur / Enter so typing doesn't add an undo step per keystroke. */
function NameField({ label, value, placeholder, onCommit }: { label: string; value: string; placeholder: string; onCommit(v: string): void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    const t = text.trim().slice(0, 60);
    if (t && t !== value) onCommit(t);
    else setText(value);
  };
  return (
    <input
      className="input input-sm"
      aria-label={label}
      maxLength={60}
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setText(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}
