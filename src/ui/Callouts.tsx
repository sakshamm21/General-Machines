import type { ReactNode } from 'react';
import { Bang, Cross, IGlyph } from './icons';

export type Level = 'error' | 'warn' | 'info';

export function Callout({ level, children, title }: { level: Level; children: ReactNode; title?: ReactNode }) {
  const Icon = level === 'error' ? Cross : level === 'warn' ? Bang : IGlyph;
  return (
    <div className={`callout callout-${level}`} role={level === 'error' ? 'alert' : undefined}>
      <span className="callout-icon" aria-hidden>
        <Icon size={12} />
      </span>
      <div className="callout-text">
        {title && <div className="callout-title">{title}</div>}
        {children}
      </div>
    </div>
  );
}

export function CalloutList({ items }: { items: { level: Level; message: string }[] }) {
  if (!items.length) return null;
  // errors first, then warnings, then info; drop exact duplicates
  const order = { error: 0, warn: 1, info: 2 } as const;
  const seen = new Set<string>();
  const list = items
    .filter((x) => {
      const k = x.level + x.message;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => order[a.level] - order[b.level]);
  return (
    <div className="callouts">
      {list.map((x, i) => (
        <Callout key={i} level={x.level}>
          {x.message}
        </Callout>
      ))}
    </div>
  );
}
