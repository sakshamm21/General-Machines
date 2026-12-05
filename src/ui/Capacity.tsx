import { useState } from 'react';
import type { Capacity } from '../types';
import { Chevron } from './icons';
import { fmtArea, fmtNum, plural } from './format';

/** The headline: the most floor area the rules allow, what limits it, and every limit on demand. */
export default function CapacitySummary({ capacity, plotArea }: { capacity: Capacity; plotArea: number }) {
  const [open, setOpen] = useState(false);
  const binding = capacity.rows.find((r) => r.id === capacity.bindingId) ?? capacity.rows.find((r) => r.binding);
  const far = plotArea > 0 ? capacity.maxGfa / plotArea : NaN;
  const rows = capacity.rows.slice().sort((a, b) => (a.gfa ?? Infinity) - (b.gfa ?? Infinity));

  return (
    <div className="cap" data-testid="capacity">
      <div className="cap-top">
        <div>
          <div className="cap-eyebrow">Most floor area allowed</div>
          <div className="cap-big num" data-testid="max-gfa">
            {fmtArea(capacity.maxGfa, 0)}
          </div>
        </div>
        <div className="cap-facts num">
          {capacity.bestFloors > 0 && <span>{plural(capacity.bestFloors, 'storey')}</span>}
          {Number.isFinite(far) && <span>FAR {fmtNum(far, 2)}</span>}
        </div>
      </div>
      {binding && (
        <p className="cap-limit" title={binding.note ?? undefined}>
          Limited by <b>{binding.label}</b> <span className="clause">· {binding.clause}</span>
        </p>
      )}
      <button className="link-btn small cap-more" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="capacity-more">
        <Chevron open={open} size={11} />
        {open ? 'Hide the limits' : 'Compare every limit'}
      </button>
      {open && (
        <ul className="cap-rows" aria-label="Every limit on floor area, smallest first">
          {rows.map((r) => {
            const bind = r.binding || r.id === capacity.bindingId;
            return (
              <li key={r.id} className={bind ? 'is-binding' : ''} title={r.note ?? r.clause}>
                <span className="cap-row-label">
                  {r.label}
                  <span className="clause">{r.clause}</span>
                </span>
                <span className="num cap-row-val">{r.gfa == null ? 'no limit' : fmtArea(r.gfa, 0)}</span>
              </li>
            );
          })}
          {capacity.note && <li className="cap-note">{capacity.note}</li>}
        </ul>
      )}
    </div>
  );
}
