import { useId, useState, type ReactNode } from 'react';
import { Chevron } from './icons';

/** A panel section with a small-caps heading; optionally collapsible. */
export default function Section({
  title,
  id,
  hint,
  aside,
  collapsible,
  defaultOpen = true,
  children,
}: {
  title: ReactNode;
  id?: string;
  hint?: ReactNode;
  aside?: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const show = !collapsible || open;
  return (
    <section className="section" id={id ? `sec-${id}` : undefined} data-section={id}>
      <header className="section-head">
        {collapsible ? (
          <button className="section-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
            <Chevron open={open} />
            <h2 className="section-title">{title}</h2>
          </button>
        ) : (
          <h2 className="section-title">{title}</h2>
        )}
        {aside && <div className="section-aside">{aside}</div>}
      </header>
      {show && hint && <p className="section-hint">{hint}</p>}
      {show && (
        <div className="section-body" id={bodyId}>
          {children}
        </div>
      )}
    </section>
  );
}
