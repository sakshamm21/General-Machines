import { useCallback, useEffect, useState } from 'react';
import MapView from './scene/MapView';
import { useStore } from './state/store';
import AboutModal from './ui/AboutModal';
import Header from './ui/Header';
import LeftPanel from './ui/LeftPanel';
import RightPanel from './ui/RightPanel';

type Tab = 'inputs' | 'results';

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
};

export default function App() {
  const [about, setAbout] = useState(false);
  const [tab, setTab] = useState<Tab>('results');
  const drawing = useStore((s) => s.drawing);
  const nPass = useStore((s) => s.result?.designs.filter((d) => d.design.status === 'ok' && d.pass).length ?? 0);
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

  // On narrow screens, drawing needs the map and the hint: show the inputs tab.
  useEffect(() => {
    if (drawing) setTab('inputs');
  }, [drawing]);

  return (
    <div className="app" data-tab={tab}>
      <Header onAbout={() => setAbout(true)} />

      <aside className="panel panel-left" aria-label="Inputs" data-testid="panel-inputs">
        <LeftPanel />
      </aside>

      <main className="map-col" aria-label="Map">
        <div className="map-wrap">
          <MapView />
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

      <nav className="tabbar" aria-label="Panels">
        <button className={tab === 'inputs' ? 'is-on' : ''} aria-pressed={tab === 'inputs'} onClick={() => setTab('inputs')} data-testid="tab-inputs">
          Plot &amp; inputs
        </button>
        <button className={tab === 'results' ? 'is-on' : ''} aria-pressed={tab === 'results'} onClick={() => setTab('results')} data-testid="tab-results">
          Rules &amp; designs
          {nPass > 0 && <span className="nav-count is-pass">{nPass}</span>}
        </button>
      </nav>

      <aside className="panel panel-right" aria-label="Results" data-testid="panel-results">
        <RightPanel />
      </aside>

      {about && <AboutModal onClose={closeAbout} />}
    </div>
  );
}
