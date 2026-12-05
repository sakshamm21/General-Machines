import { useStore } from '../state/store';
import type { Assumptions, RegimeId, ZoneId } from '../types';
import { CLAUSE, isCommercial, isResidential, REGIMES, ROOF_ALLOWANCE, ZONES } from '../rules/zone';
import { REGIME_LABEL } from './Designs';
import NumberField from './NumberField';
import Tooltip from './Tooltip';
import { Info } from './icons';
import { fmtArea, fmtM, fmtPct } from './format';

const ZONE_TIP = (
  <>
    <b>Conservation zones, Bangkok Comprehensive Plan 2013.</b>
    <br />
    ศ.1 ({CLAUSE.far.S1}): FAR {ZONES.S1.far} : 1, open space {fmtPct(ZONES.S1.osr)} of floor area.
    <br />
    ศ.2 ({CLAUSE.far.S2}): FAR {ZONES.S2.far} : 1, open space {fmtPct(ZONES.S2.osr)}; shops up to 2,000 m² with 16 m frontage on a 16 m road.
    <br />
    The official map could not be checked, so ศ.1 is assumed. Outer Rattanakosin sub-area 1 (ordinance 2530) applies either way.
  </>
);

/** Fine-tuning: zone class, which envelope the map shows, floor heights, roof and target area. */
export default function Settings() {
  return (
    <div className="settings">
      <ZoneField />
      <EnvelopeField />
      <AssumptionsForm />
    </div>
  );
}

function ZoneField() {
  const zone = useStore((s) => s.state.zone);
  const setZone = useStore((s) => s.setZone);
  return (
    <div className="set-row">
      <span className="set-label">
        Zone
        <Tooltip tip={ZONE_TIP} className="help" label="About the zone">
          <Info size={12} />
        </Tooltip>
      </span>
      <div className="seg seg-sm" role="radiogroup" aria-label="Zoning class">
        {(['S1', 'S2'] as ZoneId[]).map((z) => (
          <button key={z} role="radio" aria-checked={zone === z} className={zone === z ? 'is-on' : ''} data-testid={`zone-${z}`} onClick={() => setZone(z)} lang="th">
            {ZONES[z].label}
          </button>
        ))}
      </div>
      <span className="set-note">Outer Rattanakosin, sub-area 1</span>
    </div>
  );
}

function EnvelopeField() {
  const result = useStore((s) => (s.result?.plot.valid ? s.result : null));
  const view = useStore((s) => s.regimeView);
  const setView = useStore((s) => s.setRegimeView);
  if (!result) return null;
  const regimes = (['R1', 'R2', 'R3'] as RegimeId[]).filter((r) => result.envelopes[r]);
  if (!regimes.length) return null;
  const shown: RegimeId | null = view === 'auto' ? result.mainRegime : result.envelopes[view] ? view : result.mainRegime;
  const env = shown ? result.envelopes[shown] : undefined;

  return (
    <div className="set-row" data-testid="envelope-view">
      <span className="set-label">Envelope on the map</span>
      <div className="seg seg-sm" role="radiogroup" aria-label="Envelope regime">
        <button role="radio" aria-checked={view === 'auto'} className={view === 'auto' ? 'is-on' : ''} onClick={() => setView('auto')} data-testid="regime-auto" title="Follows the selected design">
          Auto
        </button>
        {regimes.map((r) => (
          <button
            key={r}
            role="radio"
            aria-checked={view === r}
            className={view === r ? 'is-on' : ''}
            onClick={() => setView(r)}
            data-testid={`regime-${r}`}
            title={`${REGIME_LABEL[r]}: ${REGIMES[r].clearance} m clearance, ground slice ${fmtArea(result.envelopes[r]!.groundArea, 0)}`}
          >
            {r}
          </button>
        ))}
      </div>
      {env && (
        <span className="set-note">
          {env.regime}: {REGIME_LABEL[env.regime]}, up to {fmtM(env.hMax, 0)}, ground slice <span className="num">{fmtArea(env.groundArea, 0)}</span>
        </span>
      )}
    </div>
  );
}

function AssumptionsForm() {
  const a = useStore((s) => s.state.assumptions);
  const type = useStore((s) => s.state.type);
  const capacity = useStore((s) => s.result?.capacity ?? null);
  const put = useStore((s) => s.setAssumptions) as (p: Partial<Assumptions>) => void;

  const res = isResidential(type);
  const com = isCommercial(type);
  const both = !res && !com;

  return (
    <div className="form-grid">
      <NumberField label="Ground floor height" value={a.groundFloor} min={2.4} max={6} step={0.1} unit="m" testId="as-ground" onCommit={(v) => v != null && put({ groundFloor: v })} />
      {(res || !com) && (
        <NumberField
          label={both ? 'Upper, residential' : 'Upper floor height'}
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
          label={both ? 'Upper, commercial' : 'Upper floor height'}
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
        label="Target floor area"
        value={a.targetGfa}
        min={50}
        max={100000}
        step={50}
        decimals={0}
        unit="m²"
        allowEmpty
        placeholder="the maximum"
        help={a.targetGfa == null ? (capacity ? `Empty: the maximum, ${fmtArea(capacity.maxGfa, 0)}` : 'Empty: the maximum') : 'Clear to use the maximum'}
        testId="as-target"
        title="Leave empty to use the legal maximum"
        onCommit={(v) => put({ targetGfa: v })}
      />
      <p className="muted small span-2">
        Floor heights are floor to floor. Height is measured from road level to the highest point, parapet or ridge included (16 m cap).
      </p>
    </div>
  );
}
