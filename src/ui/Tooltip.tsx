import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Hover / focus tooltip rendered in a fixed-position portal, so it is never clipped by the
 * scrolling panels. Wraps its trigger in an inline span.
 */
export default function Tooltip({ tip, children, className, label }: { tip: ReactNode; children: ReactNode; className?: string; label?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null);

  useLayoutEffect(() => {
    if (!open || !ref.current || !tipRef.current) return;
    const r = ref.current.getBoundingClientRect();
    const t = tipRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const below = r.top - t.height - 8 < 4;
    const top = below ? r.bottom + 6 : r.top - t.height - 6;
    const left = Math.max(8, Math.min(vw - t.width - 8, r.left + r.width / 2 - t.width / 2));
    setPos({ left, top, below });
  }, [open]);

  return (
    <span
      ref={ref}
      className={`tip-trigger ${className ?? ''}`}
      tabIndex={0}
      aria-label={label}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        setOpen(false);
        setPos(null);
      }}
      onFocus={() => setOpen(true)}
      onBlur={() => {
        setOpen(false);
        setPos(null);
      }}
    >
      {children}
      {open &&
        createPortal(
          <div
            ref={tipRef}
            role="tooltip"
            className="tooltip"
            style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0, visibility: 'hidden' }}
          >
            {tip}
          </div>,
          document.body,
        )}
    </span>
  );
}
