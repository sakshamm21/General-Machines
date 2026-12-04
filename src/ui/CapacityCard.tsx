import type { Capacity } from '../types';
import { fmtArea, fmtNum, plural } from './format';

const SHORT: Record<string, string> = {
  far: 'Floor area ratio',
  usecap: 'Use cap',
  openspace: 'Open space',
  envelope: 'Allowed envelope',
};

/** Max GFA, which limit binds, and every limit side by side as bars. */
export default function CapacityCard({ capacity, plotArea }: { capacity: Capacity; plotArea: number }) {
  const finite = capacity.rows.map((r) => r.gfa).filter((v): v is number => v != null && Number.isFinite(v));
  const top = Math.max(1, ...finite);
  const binding = capacity.rows.find((r) => r.id === capacity.bindingId) ?? capacity.rows.find((r) => r.binding);
  const far = plotArea > 0 ? capacity.maxGfa / plotArea : NaN;
  const rows = capacity.rows.slice().sort((a, b) => (a.gfa ?? Infinity) - (b.gfa ?? Infinity));

  return (
    <div className="card capacity" data-testid="capacity">
      <div className="cap-head">
        <div>
          <div className="eyebrow">Max floor area (GFA)</div>
          <div className="big num" data-testid="max-gfa">
            {fmtArea(capacity.maxGfa)}
          </div>
        </div>
        <div className="cap-side">
          <div>
            <span className="muted">Storeys</span> <b className="num">{capacity.bestFloors > 0 ? fmtNum(capacity.bestFloors, 0) : '–'}</b>
          </div>
          <div>
            <span className="muted">Effective FAR</span> <b className="num">{fmtNum(far, 2)}</b>
          </div>
        </div>
      </div>
      {binding && (
        <p className="cap-binding">
          Limited by <b>{binding.label}</b>
          <span className="clause"> · {binding.clause}</span>
        </p>
      )}

      <ul className="bars" aria-label="Every limit on floor area, smallest first">
        {rows.map((r) => {
          const pct = r.gfa == null ? 100 : Math.max(1.5, Math.min(100, (r.gfa / top) * 100));
          return (
            <li key={r.id} className={`bar-row ${r.binding || r.id === capacity.bindingId ? 'is-binding' : ''}`} title={r.note ?? r.clause}>
              <div className="bar-label">
                <span>{r.label || SHORT[r.id]}</span>
                <span className="num bar-val">{r.gfa == null ? 'no limit' : fmtArea(r.gfa, 0)}</span>
              </div>
              <div className={`bar-track ${r.gfa == null ? 'is-open' : ''}`}>
                <div className="bar-fill" style={{ width: `${pct}%` }} />
              </div>
              <div className="bar-meta">
                <span className="clause">{r.clause}</span>
                {(r.binding || r.id === capacity.bindingId) && <span className="tag tag-bind">binding</span>}
              </div>
              {r.note && <div className="bar-note">{r.note}</div>}
            </li>
          );
        })}
      </ul>

      {capacity.note && <p className="cap-note">{capacity.note}</p>}
      {capacity.bestFloors > 0 && <p className="sr-only">Best storey count: {plural(capacity.bestFloors, 'storey')}</p>}
    </div>
  );
}
