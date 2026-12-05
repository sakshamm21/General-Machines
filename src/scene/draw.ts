/**
 * Plot drawing and editing with terra-draw.
 *
 * - Select mode (default): the plot is always selected; its vertices drag, midpoints insert a vertex
 *   (click or drag), right-click deletes a vertex (never below 3). The whole feature doesn't move, so a
 *   drag anywhere else still pans / rotates the map.
 * - Polygon mode (store.drawing): click to add points, click the first point or press Enter to close,
 *   Escape cancels.
 *
 * The editor never reads the store: MapView wires callbacks and pushes external plot changes in with
 * setPlot(). Changes we caused through the API are ignored (context.origin === 'api'), so there are no loops.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode, type GeoJSONStoreFeatures } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import type { LonLat } from '../types';

export interface PlotEditorCallbacks {
  /** first change of a vertex drag / insert / delete (store: beginGesture + setDragging(true)) */
  onGestureStart(): void;
  /** every change during a gesture (store: setPlot(ring, { record: false })) */
  onEdit(ring: LonLat[]): void;
  /** end of the gesture (store: setDragging(false)) */
  onGestureEnd(): void;
  /** a new polygon was drawn (store: setPlot(ring), setDrawing(false)) */
  onDrawn(ring: LonLat[]): void;
  /** Escape while drawing (store: setDrawing(false)) */
  onDrawCancel(): void;
  /** current store plot (to restore the editable plot after drawing is cancelled) */
  getPlot(): LonLat[];
}

export interface PlotEditor {
  /** sync an external plot change (preset, undo/redo, clear) into terra-draw */
  setPlot(ring: LonLat[]): void;
  setDrawing(on: boolean): void;
  readonly drawing: boolean;
  destroy(): void;
}

const PRECISION = 9;
const round = (v: number) => Math.round(v * 1e9) / 1e9;

function toPolygon(ring: LonLat[]) {
  const c = ring.map(([x, y]) => [round(x), round(y)]);
  c.push([c[0][0], c[0][1]]);
  return { type: 'Polygon' as const, coordinates: [c] };
}

function ringOf(f: GeoJSONStoreFeatures | undefined): LonLat[] | null {
  if (!f || f.geometry.type !== 'Polygon') return null;
  const c = f.geometry.coordinates[0] as LonLat[];
  if (c.length < 4) return null;
  return c.slice(0, -1).map((p) => [p[0], p[1]] as LonLat);
}

const GESTURE_END = new Set(['dragCoordinate', 'dragFeature', 'deleteCoordinate', 'dragCoordinateResize']);

export function createPlotEditor(map: MlMap, cb: PlotEditorCallbacks): PlotEditor {
  const adapter = new TerraDrawMapLibreGLAdapter({
    map,
    prefixId: 'kx-td',
    coordinatePrecision: PRECISION,
    minPixelDragDistanceSelecting: 3,
  });

  const polygonMode = new TerraDrawPolygonMode({
    keyEvents: { cancel: 'Escape', finish: 'Enter' },
    pointerDistance: 30,
    styles: {
      fillColor: '#3d7eff',
      fillOpacity: 0.12,
      outlineColor: '#111827',
      outlineWidth: 2,
      closingPointColor: '#ffffff',
      closingPointOutlineColor: '#111827',
      closingPointWidth: 6,
      closingPointOutlineWidth: 2,
      coordinatePointColor: '#ffffff',
      coordinatePointOutlineColor: '#111827',
      coordinatePointWidth: 4,
      coordinatePointOutlineWidth: 2,
    },
  });

  const selectMode = new TerraDrawSelectMode({
    allowManualDeselection: false,
    allowManualSelection: false,
    pointerDistance: 16,
    keyEvents: { deselect: null, delete: null, rotate: null, scale: null },
    flags: {
      polygon: {
        feature: {
          draggable: false,
          rotateable: false,
          scaleable: false,
          // let the engine explain a self-intersecting plot instead of freezing the drag
          selfIntersectable: true,
          coordinates: { draggable: true, deletable: true, midpoints: { draggable: true } },
        },
      },
    },
    styles: {
      selectedPolygonColor: '#ffffff',
      selectedPolygonFillOpacity: 0,
      selectedPolygonOutlineColor: '#111827',
      selectedPolygonOutlineOpacity: 0,
      selectedPolygonOutlineWidth: 0,
      selectionPointColor: '#ffffff',
      selectionPointOutlineColor: '#111827',
      selectionPointWidth: 5.5,
      selectionPointOutlineWidth: 2.2,
      midPointColor: '#111827',
      midPointOpacity: 0.55,
      midPointOutlineColor: '#ffffff',
      midPointWidth: 3.2,
      midPointOutlineWidth: 1.2,
    },
  });

  const draw = new TerraDraw({ adapter, modes: [selectMode, polygonMode] });
  draw.start();
  draw.setMode('select');

  let plotId: string | number | null = null;
  let drawing = false;
  let gesture = false;
  let destroyed = false;

  const endGesture = () => {
    if (!gesture) return;
    gesture = false;
    cb.onGestureEnd();
  };

  const onChange = (ids: (string | number)[], type: string, context?: { origin?: string; target?: string }) => {
    if (drawing || plotId == null || type !== 'update') return;
    if (context?.origin === 'api' || context?.target !== 'geometry') return;
    if (!ids.includes(plotId)) return;
    const ring = ringOf(draw.getSnapshotFeature(plotId));
    if (!ring) return;
    if (!gesture) {
      gesture = true;
      cb.onGestureStart();
    }
    cb.onEdit(ring);
  };

  const onFinish = (id: string | number, ctx: { mode: string; action: string }) => {
    if (ctx.mode === 'polygon' && ctx.action === 'draw') {
      const ring = ringOf(draw.getSnapshotFeature(id));
      // Let polygon mode finish its own bookkeeping first. Then drop terra-draw's copy: the store's
      // normalised plot comes back through setPlot() once drawing ends.
      queueMicrotask(() => {
        if (destroyed) return;
        if (draw.hasFeature(id)) draw.removeFeatures([id]);
        if (ring && ring.length >= 3) cb.onDrawn(ring);
      });
      return;
    }
    if (GESTURE_END.has(ctx.action)) endGesture();
  };

  // Safety net: a gesture always ends with the pointer (e.g. a midpoint click inserts without a drag).
  const onPointerUp = () => setTimeout(() => !destroyed && endGesture(), 0);
  const onKeyDown = (e: KeyboardEvent) => {
    if (drawing && e.key === 'Escape') cb.onDrawCancel();
  };
  // terra-draw handles right-click (delete vertex); don't show the browser menu over the map
  const canvas = map.getCanvas();
  const onContextMenu = (e: Event) => e.preventDefault();

  draw.on('change', onChange as never);
  draw.on('finish', onFinish as never);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  canvas.addEventListener('contextmenu', onContextMenu);

  function removePlot() {
    if (plotId != null && draw.hasFeature(plotId)) draw.removeFeatures([plotId]);
    plotId = null;
  }

  function setPlot(ring: LonLat[]) {
    if (destroyed) return;
    if (drawing) return; // restored when drawing ends
    endGesture();
    if (!ring || ring.length < 3) {
      removePlot();
      return;
    }
    const geometry = toPolygon(ring);
    if (plotId != null && draw.hasFeature(plotId)) {
      try {
        draw.updateFeatureGeometry(plotId, geometry);
        return;
      } catch {
        removePlot();
      }
    }
    const id = draw.getFeatureId();
    const [res] = draw.addFeatures([{ id, type: 'Feature', geometry, properties: { mode: 'polygon' } }]);
    if (res?.valid) {
      plotId = id;
      if (draw.getMode() === 'select') draw.selectFeature(id);
    } else {
      console.warn('terra-draw rejected the plot', res?.reason);
    }
  }

  function setDrawing(on: boolean) {
    if (destroyed || on === drawing) return;
    endGesture();
    if (on) {
      removePlot();
      drawing = true;
      draw.setMode('polygon');
    } else {
      drawing = false;
      draw.setMode('select'); // stopping polygon mode discards a half-drawn polygon
      setPlot(cb.getPlot());
    }
  }

  return {
    setPlot,
    setDrawing,
    get drawing() {
      return drawing;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      draw.off('change', onChange as never);
      draw.off('finish', onFinish as never);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      canvas.removeEventListener('contextmenu', onContextMenu);
      try {
        draw.stop();
      } catch {
        /* map already gone */
      }
    },
  };
}
