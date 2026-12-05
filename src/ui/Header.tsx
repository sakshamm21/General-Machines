import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { currentLink } from '../state/urlSync';
import { Book, LinkIcon, Logo, Redo, Undo } from './icons';

const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

/** Slim top bar: product name, undo / redo, About. Everything else lives in the sidebar. */
export default function Header({ onAbout }: { onAbout(): void }) {
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const { undo, redo } = useStore.getState();
  const hasPlot = useStore((s) => s.state.plot.length >= 3);
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 2200);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async () => {
    const link = currentLink();
    try {
      await navigator.clipboard.writeText(link);
      setCopied('ok');
    } catch {
      // clipboard blocked: the address bar already holds the same link
      setCopied('fail');
    }
  };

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
        <button
          className="btn btn-ghost hdr-share"
          onClick={copy}
          disabled={!hasPlot}
          data-testid="share-link"
          title="Copy a link to this plot, its sides, the building type and the settings"
        >
          <LinkIcon />
          <span aria-live="polite">{copied === 'ok' ? 'Link copied' : copied === 'fail' ? 'Copy the address bar' : 'Share'}</span>
        </button>
        <button className="btn btn-ghost hdr-about" onClick={onAbout} data-testid="about-open">
          <Book />
          <span>About</span>
        </button>
      </div>
    </header>
  );
}
