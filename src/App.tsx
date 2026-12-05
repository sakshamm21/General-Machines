import { useCallback, useEffect, useState } from 'react';
import MapView from './scene/MapView';
import { useStore } from './state/store';
import AboutModal from './ui/AboutModal';
import Header from './ui/Header';
import Sidebar from './ui/Sidebar';
import PerfOverlay, { PERF_ON } from './ui/PerfOverlay';

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
};

export default function App() {
  const [about, setAbout] = useState(false);
  const drawing = useStore((s) => s.drawing);
  const closeAbout = useCallback(() => setAbout(false), []);

  // Keyboard: undo / redo (outside text fields, so native text undo still works), Esc cancels drawing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (e.key === 'Escape' && s.drawing) {
        s.setDrawing(false);
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey || isTyping(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        s.undo();
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        s.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <Header onAbout={() => setAbout(true)} />

      <aside className="panel" aria-label="Plot, building and results" data-testid="panel">
        <Sidebar />
      </aside>

      <main className="map-col" aria-label="Map">
        <div className="map-wrap">
          <MapView />
          {PERF_ON && <PerfOverlay />}
          {drawing && (
            <div className="map-banner" role="status">
              <span>
                <b>Drawing.</b> Click the corners of the plot. Click the first point or double-click to finish.
              </span>
              <button className="btn btn-sm" onClick={() => useStore.getState().setDrawing(false)}>
                Cancel <kbd>Esc</kbd>
              </button>
            </div>
          )}
        </div>
      </main>

      {about && <AboutModal onClose={closeAbout} />}
    </div>
  );
}
