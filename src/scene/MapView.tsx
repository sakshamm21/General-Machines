/**
 * The map: MapLibre + our layers + terra-draw. Fills its parent absolutely.
 *
 * The React component renders once; the map talks to the store through useStore.subscribe and applies
 * changes in one requestAnimationFrame flush (source.setData / paint / filter / feature-state only).
 */
import { useEffect, useRef, useState } from 'react';
import maplibregl, { type IControl, type Map as MlMap, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './map.css';
import type { LonLat } from '../types';
import { useStore, type AppStore } from '../state/store';
import { createPlotEditor, type PlotEditor } from './draw';
import {
  ATTRIBUTION,
  BEARING_3D,
  DEFAULT_CENTER,
  DESIGN_OPACITY,
  DESIGN_OPACITY_DRAGGING,
  LYR,
  MAX_BOUNDS,
  PITCH_3D,
  SRC,
  addLayers,
  loadBaseStyle,
  setData,
  setHiddenBuildings,
  setHoverRule,
  setSatellite,
  setSiteData,
} from './layers';
import {
  buildingsInside,
  currentDesign,
  currentEnvelope,
  designGeo,
  edgeLabels,
  envelopeGeo,
  envelopeOutlineGeo,
  guidesGeo,
  indexBuildings,
  nearestOnZone,
  plotBounds,
  plotEdgesGeo,
  plotGeo,
  bestBearing,
  regionsGeo,
  zoneSegments,
  type BuildingIndex,
} from './massing';
import Legend from './Legend';

declare global {
  interface Window {
    __map?: MlMap;
    __store?: typeof useStore;
  }
}

export default function MapView() {
  const ref = useRef<HTMLDivElement>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const ac = new AbortController();
    let destroy: (() => void) | null = null;
    loadBaseStyle(ac.signal).then(({ style, online }) => {
      if (ac.signal.aborted || !ref.current) return;
      setOffline(!online);
      destroy = mountMap(ref.current, style);
    });
    return () => {
      ac.abort();
      destroy?.();
    };
  }, []);

  return (
    <div className="kx-map" data-testid="map">
      <div ref={ref} className="kx-map-canvas" />
      {offline && (
        <div className="kx-map-note" role="status" title="The OpenFreeMap basemap could not be reached; the site data still renders.">
          Basemap unavailable · showing site data only
        </div>
      )}
      <Legend />
    </div>
  );
}

// ---------------------------------------------------------------- controls

/** Building index of the loaded site (for the camera heuristic); set by the map controller. */
let siteIndex: BuildingIndex = { ids: [], pts: [], hs: [], rings: [] };

/** 3D camera bearing for the current plot: the least-occluded side, preferring its roads. */
function bearing3d(): number {
  const { plot, edges } = useStore.getState().state;
  return bestBearing(siteIndex, plot, edges, PITCH_3D, BEARING_3D);
}

class ViewControl implements IControl {
  private el!: HTMLDivElement;
  private map!: MlMap;
  private btn3d!: HTMLButtonElement;
  private btnSat!: HTMLButtonElement;
  private unsub: (() => void) | null = null;

  onAdd(map: MlMap) {
    this.map = map;
    this.el = document.createElement('div');
    this.el.className = 'maplibregl-ctrl maplibregl-ctrl-group kx-ctrl';
    this.btn3d = document.createElement('button');
    this.btn3d.type = 'button';
    this.btn3d.dataset.testid = 'map-3d-toggle';
    this.btn3d.addEventListener('click', this.toggle3d);
    this.btnSat = document.createElement('button');
    this.btnSat.type = 'button';
    this.btnSat.dataset.testid = 'map-satellite-toggle';
    this.btnSat.addEventListener('click', this.toggleSat);
    this.el.append(this.btn3d, this.btnSat);
    map.on('pitchend', this.sync3d);
    this.unsub = useStore.subscribe((s, p) => s.basemap !== p.basemap && this.syncSat());
    this.sync3d();
    this.syncSat();
    return this.el;
  }

  onRemove() {
    this.map.off('pitchend', this.sync3d);
    this.unsub?.();
    this.el.remove();
  }

  private is3d = () => this.map.getPitch() > 5;

  private sync3d = () => {
    const on = this.is3d();
    this.btn3d.textContent = on ? '2D' : '3D';
    this.btn3d.title = on ? 'Flat plan view' : '3D view';
    this.btn3d.setAttribute('aria-label', this.btn3d.title);
  };

  private syncSat = () => {
    const on = useStore.getState().basemap === 'satellite';
    this.btnSat.textContent = on ? 'Map' : 'Satellite';
    this.btnSat.title = on ? 'Show the street map' : 'Show satellite imagery (Esri)';
    this.btnSat.setAttribute('aria-label', this.btnSat.title);
    this.btnSat.setAttribute('aria-pressed', String(on));
  };

  private toggle3d = () => {
    const to3d = !this.is3d();
    this.map.easeTo({ pitch: to3d ? PITCH_3D : 0, bearing: to3d ? bearing3d() : 0, duration: 600 });
  };

  private toggleSat = () => {
    const s = useStore.getState();
    s.setBasemap(s.basemap === 'satellite' ? 'vector' : 'satellite');
  };
}

// ---------------------------------------------------------------- map controller

/** Device pixel ratio for the map canvas: capped at 1.5 unless ?dpr= says otherwise. */
export function mapPixelRatio(): number {
  const dpr = typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const q = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('dpr')) : NaN;
  return q > 0 && q <= 4 ? q : Math.min(dpr, 1.5);
}

function mountMap(container: HTMLElement, style: StyleSpecification): () => void {
  const s0 = useStore.getState();
  const b0 = plotBounds(s0.state.plot, 20);
  const map = new maplibregl.Map({
    container,
    style,
    center: b0 ? [(b0[0][0] + b0[1][0]) / 2, (b0[0][1] + b0[1][1]) / 2] : DEFAULT_CENTER,
    zoom: 18,
    pitch: PITCH_3D,
    bearing: bearing3d(),
    maxPitch: 75,
    minZoom: 14.5,
    maxZoom: 21,
    maxBounds: MAX_BOUNDS,
    attributionControl: { customAttribution: ATTRIBUTION }, // compact (an ⓘ button) on narrow maps
    canvasContextAttributes: { antialias: true },
    // v2 perf: on high-DPI screens draw at most 1.5 device pixels per CSS pixel (2× costs ~1.8× the fill work
    // for little visible gain on extruded blocks); ?dpr=N overrides it for testing
    pixelRatio: mapPixelRatio(),
    fadeDuration: 0,
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(new ViewControl(), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 90 }), 'bottom-right');

  window.__map = map;
  window.__store = useStore;

  let disposed = false;
  let editor: PlotEditor | null = null;
  let unsub: (() => void) | null = null;
  let raf = 0;
  let fromEditor = false;
  let fitted = false;

  // caches (by reference) so a flush only re-sends what changed
  let shownEnv: unknown = undefined;
  let shownDesign: unknown = undefined;
  let hoverEdge: number | null = null;
  let hiddenKey = '';
  let index: BuildingIndex = { ids: [], pts: [], hs: [], rings: [] };
  let zoneSegs: ReturnType<typeof zoneSegments> = [];
  const labels: { marker: maplibregl.Marker; el: HTMLDivElement; key: string; prio: number }[] = [];
  let declutterRaf = 0;
  const zoneLabel = (() => {
    const el = document.createElement('div');
    el.className = 'kx-zone-label';
    el.textContent = 'Sub-area 1 · rules valid here';
    return { el, marker: new maplibregl.Marker({ element: el, anchor: 'bottom' }), shown: false };
  })();

  const dirty = { site: true, plot: true, result: true, hoverEdge: true, hoverRule: true, dragging: true, basemap: true, fit: false, zone: true };

  const schedule = () => {
    if (!raf && !disposed) raf = requestAnimationFrame(flush);
  };

  function fitToPlot(animate: boolean) {
    const b = plotBounds(useStore.getState().state.plot, 24);
    if (!b) return;
    const el = map.getContainer();
    const pad = Math.max(10, Math.min(70, el.clientWidth / 8, el.clientHeight / 8));
    const is3d = map.getPitch() > 5;
    map.fitBounds(b, {
      padding: pad,
      pitch: is3d ? PITCH_3D : 0,
      bearing: is3d ? bearing3d() : 0,
      maxZoom: 19.3,
      duration: animate ? 900 : 0,
    });
  }

  function updateLabels(s: AppStore) {
    const list = edgeLabels(s.state.plot, s.state.edges);
    while (labels.length > list.length) labels.pop()!.marker.remove();
    list.forEach((l, k) => {
      let item = labels[k];
      if (!item) {
        const el = document.createElement('div');
        el.className = 'kx-edge-label';
        item = { el, key: '', prio: 0, marker: new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(l.at).addTo(map) };
        labels[k] = item;
      } else {
        item.marker.setLngLat(l.at);
      }
      // Minimal by default: only road / canal names. Numbers (and neighbour edges) show while the
      // "Roads and sides" editor is open, or for the edge being hovered.
      const numbered = s.showEdgeNumbers || hoverEdge === k;
      // which label wins when two overlap: the hovered edge, then named roads by edge length
      item.prio = (hoverEdge === k ? 1e6 : 0) + (l.text ? 1e3 : 0) + l.length;
      const key = `${l.kind}|${l.num}|${l.text}|${hoverEdge === k}|${numbered}`;
      if (item.key !== key) {
        item.key = key;
        item.el.dataset.kind = l.kind;
        item.el.classList.toggle('is-hover', hoverEdge === k);
        item.el.style.display = numbered || l.text ? '' : 'none';
        item.el.replaceChildren();
        const n = document.createElement('b');
        n.textContent = l.num;
        if (numbered) item.el.append(n);
        if (l.text) {
          const t = document.createElement('span');
          t.textContent = l.text;
          item.el.append(t);
        }
      }
    });
    scheduleDeclutter();
  }

  /** Hide a label that would sit on top of a higher-priority one (HTML markers don't collide on their own). */
  function declutter() {
    declutterRaf = 0;
    if (disposed) return;
    const placed: DOMRect[] = [];
    const order = labels.slice().sort((a, b) => b.prio - a.prio);
    for (const l of order) {
      l.el.classList.remove('is-clash');
      if (l.el.style.display === 'none') continue;
      const r = l.el.getBoundingClientRect();
      const hit = placed.some((p) => r.left < p.right + 3 && r.right > p.left - 3 && r.top < p.bottom + 2 && r.bottom > p.top - 2);
      if (hit) l.el.classList.add('is-clash');
      else placed.push(r);
    }
  }
  function scheduleDeclutter() {
    if (!declutterRaf && !disposed) declutterRaf = requestAnimationFrame(declutter);
  }

  function updateHidden(s: AppStore) {
    const ids = buildingsInside(index, s.state.plot);
    const key = ids.join('|');
    if (key === hiddenKey) return;
    hiddenKey = key;
    setHiddenBuildings(map, ids);
  }

  function updateZoneLabel(s: AppStore) {
    const at = nearestOnZone(zoneSegs, s.state.plot);
    if (!at) {
      if (zoneLabel.shown) zoneLabel.marker.remove();
      zoneLabel.shown = false;
      return;
    }
    zoneLabel.marker.setLngLat(at);
    if (!zoneLabel.shown) zoneLabel.marker.addTo(map);
    zoneLabel.shown = true;
  }

  function setEdgeHover(i: number | null) {
    if (hoverEdge === i) return;
    if (hoverEdge != null) map.setFeatureState({ source: SRC.edges, id: hoverEdge }, { hover: false });
    hoverEdge = i;
    if (i != null) map.setFeatureState({ source: SRC.edges, id: i }, { hover: true });
  }

  function flush() {
    raf = 0;
    if (disposed) return;
    const s = useStore.getState();

    if (dirty.site && s.site) {
      dirty.site = false;
      setSiteData(map, s.site);
      index = indexBuildings(s.site.geo.buildings);
      siteIndex = index;
      zoneSegs = zoneSegments(s.site.geo.zone);
      hiddenKey = '\u0000';
      dirty.plot = true;
      dirty.zone = true;
    }

    if (dirty.plot) {
      dirty.plot = false;
      setData(map, SRC.plot, plotGeo(s.state.plot));
      setData(map, SRC.edges, plotEdgesGeo(s.state.plot, s.state.edges));
      // feature-state survives setData for the same ids; re-assert for a changed vertex count
      const h = hoverEdge;
      hoverEdge = null;
      setEdgeHover(h != null && h < s.state.plot.length ? h : null);
      updateLabels(s);
      if (!s.dragging) {
        updateHidden(s);
        dirty.zone = true;
      }
    }

    if (dirty.zone && !s.dragging) {
      dirty.zone = false;
      updateZoneLabel(s);
    }

    if (dirty.result) {
      dirty.result = false;
      const env = currentEnvelope(s);
      if (env !== shownEnv) {
        shownEnv = env;
        setData(map, SRC.envelope, envelopeGeo(env));
        setData(map, SRC.envelopeOutline, envelopeOutlineGeo(env));
        setData(map, SRC.regions, regionsGeo(env));
        setData(map, SRC.guides, guidesGeo(env));
      }
      const d = currentDesign(s);
      if (d !== shownDesign) {
        shownDesign = d;
        setData(map, SRC.design, designGeo(d));
      }
    }

    if (dirty.hoverEdge) {
      dirty.hoverEdge = false;
      setEdgeHover(s.hoverEdge != null && s.hoverEdge < s.state.plot.length ? s.hoverEdge : null);
      updateLabels(s);
    }

    if (dirty.hoverRule) {
      dirty.hoverRule = false;
      setHoverRule(map, s.hoverRule);
    }

    if (dirty.dragging) {
      dirty.dragging = false;
      map.setPaintProperty(LYR.design, 'fill-extrusion-opacity', s.dragging ? DESIGN_OPACITY_DRAGGING : DESIGN_OPACITY);
      if (!s.dragging) {
        updateHidden(s);
        updateZoneLabel(s);
      }
    }

    if (dirty.basemap) {
      dirty.basemap = false;
      setSatellite(map, s.basemap === 'satellite');
    }

    if (dirty.fit) {
      dirty.fit = false;
      fitToPlot(fitted);
      fitted = true;
    }
  }

  const onLoad = () => {
    if (disposed || editor) return;
    addLayers(map);

    editor = createPlotEditor(map, {
      onGestureStart: () => {
        const st = useStore.getState();
        if (mapHover) onEdgeLeave(); // the edge the pointer crossed on its way to the vertex
        st.beginGesture();
        st.setDragging(true);
      },
      onEdit: (ring: LonLat[]) => {
        fromEditor = true;
        try {
          useStore.getState().setPlot(ring, { record: false });
        } finally {
          fromEditor = false;
        }
      },
      onGestureEnd: () => useStore.getState().setDragging(false),
      onDrawn: (ring: LonLat[]) => {
        const st = useStore.getState();
        st.setPlot(ring);
        st.setDrawing(false);
      },
      onDrawCancel: () => useStore.getState().setDrawing(false),
      getPlot: () => useStore.getState().state.plot,
    });

    const s = useStore.getState();
    editor.setPlot(s.state.plot);
    if (s.drawing) editor.setDrawing(true);
    if (s.state.plot.length >= 3) dirty.fit = true;

    unsub = useStore.subscribe((n, p) => {
      if (n.site !== p.site) dirty.site = true;
      if (n.state.plot !== p.state.plot || n.state.edges !== p.state.edges) dirty.plot = true;
      if (n.state.plot !== p.state.plot && !fromEditor) editor?.setPlot(n.state.plot);
      if (n.result !== p.result || n.selectedDesign !== p.selectedDesign || n.regimeView !== p.regimeView) dirty.result = true;
      if (n.hoverEdge !== p.hoverEdge || n.showEdgeNumbers !== p.showEdgeNumbers) dirty.hoverEdge = true;
      if (n.hoverRule !== p.hoverRule) dirty.hoverRule = true;
      if (n.dragging !== p.dragging) dirty.dragging = true;
      if (n.drawing !== p.drawing) editor?.setDrawing(n.drawing);
      if (n.basemap !== p.basemap) dirty.basemap = true;
      if (n.presetId !== p.presetId && n.presetId) dirty.fit = true;
      else if (!fitted && n.state.plot.length >= 3 && p.state.plot.length < 3) dirty.fit = true;
      schedule();
    });

    // hovering a plot edge on the map highlights it in the edge list too
    map.on('mousemove', LYR.edgesHalo, onEdgeMove);
    map.on('mouseleave', LYR.edgesHalo, onEdgeLeave);

    schedule();
  };

  let mapHover = false; // hoverEdge was set from the map (not from the edge list)
  const onEdgeMove = (e: maplibregl.MapLayerMouseEvent) => {
    const st = useStore.getState();
    if (st.dragging || st.drawing) return;
    const i = e.features?.[0]?.properties?.i;
    if (typeof i === 'number' && st.hoverEdge !== i) {
      mapHover = true;
      st.setHoverEdge(i);
    }
  };
  const onEdgeLeave = () => {
    if (!mapHover) return;
    mapHover = false;
    const st = useStore.getState();
    if (st.hoverEdge != null) st.setHoverEdge(null);
  };

  // 'style.load', not 'load': our layers shouldn't wait for slow or blocked basemap tiles
  map.once('style.load', onLoad);
  map.on('move', scheduleDeclutter);
  map.on('idle', scheduleDeclutter); // after the first render settles (markers are placed by then)
  // On a narrow map the attribution is an ⓘ button; start it folded so it doesn't cover the legend.
  map.once('idle', () => container.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'));

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => !disposed && map.resize()) : null;
  ro?.observe(container);

  return () => {
    disposed = true;
    if (raf) cancelAnimationFrame(raf);
    if (declutterRaf) cancelAnimationFrame(declutterRaf);
    map.off('move', scheduleDeclutter);
    map.off('idle', scheduleDeclutter);
    ro?.disconnect();
    unsub?.();
    map.off('style.load', onLoad);
    map.off('mousemove', LYR.edgesHalo, onEdgeMove);
    map.off('mouseleave', LYR.edgesHalo, onEdgeLeave);
    editor?.destroy();
    for (const l of labels) l.marker.remove();
    zoneLabel.marker.remove();
    if (window.__map === map) delete window.__map;
    map.remove();
  };
}
