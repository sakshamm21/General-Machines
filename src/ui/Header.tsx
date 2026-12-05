import { useStore } from '../state/store';
import type { ZoneId } from '../types';
import { CLAUSE, ZONES } from '../rules/zone';
import Tooltip from './Tooltip';
import { usePreset } from './usePreset';
import { Book, Info, Logo } from './icons';
import { fmtArea, fmtPct } from './format';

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

export default function Header({ onAbout }: { onAbout(): void }) {
  const nPts = useStore((s) => s.state.plot.length);
  const zone = useStore((s) => s.state.zone);
  const setZone = useStore((s) => s.setZone);
  const plot = useStore((s) => s.result?.plot ?? null);

  const { preset, exact } = usePreset();
  const plotName = nPts < 3 ? 'No plot yet' : preset ? (exact ? preset.name : `${preset.name} (edited)`) : 'Custom plot';

  return (
    <header className="app-header">
      <div className="brand">
        <Logo />
        <div className="brand-text">
          <h1 className="brand-name">Khaosan Envelope</h1>
          <span className="brand-sub">What can be built here</span>
        </div>
      </div>

      <div className="hdr-plot" data-testid="plot-summary">
        <span className="hdr-plot-name" title={preset?.description}>
          {plotName}
        </span>
        {nPts >= 3 && plot && (
          <>
            <span className="hdr-area num" data-testid="plot-area">
              {fmtArea(plot.area)}
            </span>
            <span className="hdr-thai num" title="Thai land units: 1 rai = 1,600 m², 1 ngan = 400 m², 1 sq wah = 4 m²">
              {plot.thaiUnits}
            </span>
          </>
        )}
      </div>

      <div className="hdr-zone">
        <Tooltip tip={ZONE_TIP} className="zone-label" label="About the zone">
          <span className="zone-name">Zone</span>
          <Info size={12} />
        </Tooltip>
        <div className="seg seg-zone" role="radiogroup" aria-label="Zoning class">
          {(['S1', 'S2'] as ZoneId[]).map((z) => (
            <button key={z} role="radio" aria-checked={zone === z} className={zone === z ? 'is-on' : ''} data-testid={`zone-${z}`} onClick={() => setZone(z)} lang="th">
              {ZONES[z].label}
            </button>
          ))}
        </div>
        <span className="zone-sub">Outer Rattanakosin, sub-area 1</span>
      </div>

      <button className="btn btn-ghost hdr-about" onClick={onAbout} data-testid="about-open">
        <Book />
        <span>About &amp; assumptions</span>
      </button>
    </header>
  );
}
