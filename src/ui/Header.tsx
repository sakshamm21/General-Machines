import { useStore } from '../state/store';
import { Book, Logo, Redo, Undo } from './icons';

const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

/** Slim top bar: product name, undo / redo, About. Everything else lives in the sidebar. */
export default function Header({ onAbout }: { onAbout(): void }) {
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const { undo, redo } = useStore.getState();

  return (
    <header className="app-header">
      <div className="brand">
        <Logo />
        <div className="brand-text">
          <h1 className="brand-name">Khaosan Envelope</h1>
          <span className="brand-sub">What can be built on a plot near Khaosan Road, Bangkok</span>
        </div>
      </div>
      <div className="hdr-actions">
        <button className="btn-icon btn-icon-lg" data-testid="undo" disabled={!canUndo} onClick={undo} title={`Undo (${MOD}Z)`} aria-label="Undo">
          <Undo />
        </button>
        <button className="btn-icon btn-icon-lg" data-testid="redo" disabled={!canRedo} onClick={redo} title={`Redo (${MOD}Shift+Z)`} aria-label="Redo">
          <Redo />
        </button>
        <button className="btn btn-ghost hdr-about" onClick={onAbout} data-testid="about-open">
          <Book />
          <span>About</span>
        </button>
      </div>
    </header>
  );
}
