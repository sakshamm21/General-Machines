import { useEffect, useRef } from 'react';
import { Close } from './icons';

/** "About & assumptions": what the tool assumes, where every rule comes from, data sources, attribution. */
export default function AboutModal({ onClose }: { onClose(): void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const prevFocus = useRef<Element | null>(null);

  useEffect(() => {
    prevFocus.current = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      (prevFocus.current as HTMLElement | null)?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="about-title" data-testid="about-modal">
        <header className="modal-head">
          <h2 id="about-title">About &amp; assumptions</h2>
          <button ref={closeRef} className="btn-icon" onClick={onClose} aria-label="Close">
            <Close size={16} />
          </button>
        </header>
        <div className="modal-body">
          <p className="lead">
            Khaosan Envelope answers a developer's first question about a plot on Khaosan Road, Bangkok (Talat Yot, Phra Nakhon): what may be built here, how big and how tall.
            Draw or pick a plot, tag the road each side faces and choose a building type. The tool applies the three layers of rules that cover this area, draws the allowed 3D
            envelope among the real surrounding buildings, and tests concept designs against every rule with a pass / fail checklist. It is a feasibility sketch, not a permit
            drawing.
          </p>

          <h3>Rules applied (all layers apply; the strictest wins)</h3>
          <dl className="sources">
            <dt>
              Bangkok Comprehensive Plan 2013 <span className="muted">(Ministerial Regulation B.E. 2556, Royal Gazette vol. 130 part 41 ก)</span>
            </dt>
            <dd>
              Zone ศ.1, conservation (cl. 31): FAR 3 : 1, open space 10 % of floor area, half the open space planted, multi-family residential ≤ 1,000 m² (31(11)), commerce
              ≤ 1,000 m² (31(12)). Zone ศ.2 (cl. 32): FAR 4 : 1, OSR 7.5 %, commerce up to 2,000 m² with ≥ 16 m frontage on a ≥ 16 m road (32(12), 36(3)). Canal strip
              (cl. 40). Detached and semi-detached houses are exempt from FAR and OSR.
            </dd>
            <dt>
              Outer Rattanakosin ordinance B.E. 2530 (1987), sub-area 1 <span className="muted">(Royal Gazette vol. 104 part 56, pp. 108–117)</span>
            </dt>
            <dd>
              No new hotels (cl. 5(4)), no new row houses or shophouses (5(10)), private offices ≤ 300 m² (5(12)), department stores ≤ 300 m² (5(13)), and no building taller
              than 16 m from the nearest road level to its highest point (5(17)). Buildings that predate 1987 may continue (cl. 10–13).
            </dd>
            <dt>
              BMA Building Control Ordinance B.E. 2544 (2001)
            </dt>
            <dd>
              Height measured from road level to the highest point (def. 5(7)); large building (def. 101); 2 : 1 plane from the opposite side of the road (cl. 49); road
              setbacks by road width, class 1 and class 2 (cl. 50); corner splay (cl. 51); open space 30 % residential / 10 % other (cl. 52), front open space (52(6)), rear
              walkway for commercial buildings (52(7)); road frontage (cl. 53); windows 2 m / 3 m from a private boundary (cl. 54); clearance 1 m / 2 m all round (cl. 55);
              parking (cl. 83–86).
            </dd>
          </dl>

          <h3>Assumptions</h3>
          <ol className="assumptions">
            <li>
              <b>Zone ศ.1</b> by default. The official zoning map could not be verified; the ศ.1 / ศ.2 switch in the header shows the difference. The limits that usually bind
              (use caps, 16 m) are the same in both zones.
            </li>
            <li>
              A plot edge tagged <b>road</b> is the right-of-way line; setbacks are measured from it. Road widths are estimates from map data and imagery, marked
              "estimated", and editable.
            </li>
            <li>
              A <b>public road</b> is a named street or soi from OpenStreetMap; driveways, parking aisles, footways and unnamed service ways are not, unless you tag them.
            </li>
            <li>The site is flat and at road level.</li>
            <li>
              <b>Hotels</b> are banned for new construction in sub-area 1 at any size. Existing guesthouses predate 1987, fall outside the Hotel Act, or may not comply.
            </li>
            <li>
              A <b>shop</b> is not a department store, so it is capped at 1,000 m² (plan), not the ordinance's 300 m².
            </li>
            <li>
              <b>Windows are decided per façade</b>: blank walls may stand at the clearance line, façades with windows keep 2 m / 3 m back. Any neighbour edge can be forced
              to windows yes or no.
            </li>
            <li>Every public road within 60 m applies the 2 : 1 plane, not only the nearest (conservative). In practice it only binds on lanes under about 4 m.</li>
            <li>
              The cl. 50 low-rise exemption is read strictly: residential, ≤ 3 storeys <b>and</b> ≤ 10 m <b>and</b> ≤ 1,000 m².
            </li>
            <li>The cl. 51 corner splay applies when at least one of the two corner roads is 3–8 m wide (conservative).</li>
            <li>
              <b>GFA</b> is the sum of every enclosed floor plate, circulation included; open roof terraces and parapets are excluded.
            </li>
            <li>
              <b>Flats</b> are counted on net area: each floor's plate × the net-to-gross share (75 % by default; the rest is corridor, stairs, lift and lobby), filled
              with a mix of studio, 1-bed and 2-bed flats (28 / 35 / 55 m² at 30 / 50 / 20 % by default). All of it is editable in Settings.
            </li>
            <li>
              <b>Parking</b> (cl. 83–85): one space per flat of 60 m² or more, read per flat (the stricter reading, every flat once any is that large, is shown too);
              shops and offices with 300 m² or more of usable area, one per 60 m². The count is checked; the layout is not.
            </li>
            <li>The default site assumes five existing buildings at the Khaosan × Tanao corner are assembled into one 588 m² plot.</li>
            <li>
              Shops and offices are commercial buildings (อาคารพาณิชย์): always class 2 setbacks, and a 2 m uncovered rear walkway along every neighbour edge
              (conservative where "rear" is unclear).
            </li>
            <li>The plan words shop and office caps as operating area; the tool applies them to GFA (conservative).</li>
            <li>
              Planted area is 50 % of the open space actually provided (plot minus footprint), the stricter reading.
            </li>
            <li>
              <b>Separate buildings (design D)</b>: the condominium cap (plan cl. 31(11)) and the office cap (ordinance cl. 5(12)) are worded per building, while FAR
              and open space count every building on the plot (plan cl. 4). Where the plot has room, D puts up two or more buildings, each under the cap. This is a
              reading, flagged as a warning in D's checklist; the one-building designs stay the main answer. The buildings keep their own clearances (BMA 55 ¶3), and
              windows facing the other building stay as far from it as from a boundary drawn between them (the tool's conservative reading of cl. 54). The plot
              is cut side by side so each building has road frontage, or front to back on a deep, narrow plot (the back buildings ≤ 3 storeys, BMA 52(6)). Shops
              get no D: their cap counts operating area across all buildings (plan cl. 31(12)). When D isn't offered, the design list says why.
            </li>
          </ol>

          <h3>Not modelled</h3>
          <p>
            Parking layout (only the number of spaces is checked), fire code, EIA, the plan's FAR bonuses, building-control details below envelope level, the draft 2027 plan, and the
            plan's 2 m strip on listed roads (cl. 40; the list is in an annex we do not have). Rows the tool cannot check are shown as <i>info</i>, never as a pass.
          </p>

          <h3>Site data</h3>
          <ul className="plain">
            <li>Buildings, roads, canals: OpenStreetMap extract of 4 Dec 2026, processed offline and shipped with the app (no runtime calls to Thai government servers).</li>
            <li>
              Building heights: OSM height or levels where tagged; otherwise estimated and drawn in a lighter tone.
            </li>
            <li>
              Road widths: aerial imagery, OSM width tags, road-area polygons or gaps between building rows where they can be measured; otherwise, for
              main roads, 3 m a lane plus 5 m of kerbs and footpaths (calibrated on the narrowest measured road with each lane count), and 4 m for
              unmeasured sois, the narrow and stricter case. Always editable.
            </li>
            <li>Sub-area 1 boundary: traced from the ordinance's annexed map onto OSM roads and waterways.</li>
            <li>Basemap: OpenFreeMap vector tiles; optional satellite view from Esri World Imagery.</li>
          </ul>

          <h3>Attribution</h3>
          <p className="small">
            Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> (ODbL). Basemap tiles{' '}
            <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> ©{' '}
            <a href="https://openmaptiles.org" target="_blank" rel="noreferrer">OpenMapTiles</a>. Satellite imagery © Esri World Imagery (Esri, Maxar, Earthstar Geographics and
            the GIS user community), when shown.
          </p>
        </div>
      </div>
    </div>
  );
}
