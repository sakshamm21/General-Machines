/** Small inline SVG icons (16 px grid, currentColor). */
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 14) => ({ width: size, height: size, viewBox: '0 0 16 16', 'aria-hidden': true as const, focusable: false as const });
const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export const Info = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="8" cy="8" r="6.2" {...stroke} strokeWidth={1.3} />
    <path d="M8 7.2v4" {...stroke} />
    <circle cx="8" cy="4.9" r="0.9" fill="currentColor" />
  </svg>
);

export const Check = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M3.5 8.5l3 3 6-7" {...stroke} strokeWidth={2} />
  </svg>
);

export const Cross = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" {...stroke} strokeWidth={2} />
  </svg>
);

export const Bang = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M8 3.5v5.5" {...stroke} strokeWidth={2} />
    <circle cx="8" cy="12" r="1.1" fill="currentColor" />
  </svg>
);

export const IGlyph = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M8 7v5" {...stroke} strokeWidth={2} />
    <circle cx="8" cy="4.3" r="1.1" fill="currentColor" />
  </svg>
);

export const Dash = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4.5 8h7" {...stroke} strokeWidth={2} />
  </svg>
);

export const Undo = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M5.5 3.5L2.5 6.5l3 3" {...stroke} />
    <path d="M2.8 6.5H10a3.5 3.5 0 0 1 0 7H7" {...stroke} />
  </svg>
);

export const Redo = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M10.5 3.5l3 3-3 3" {...stroke} />
    <path d="M13.2 6.5H6a3.5 3.5 0 0 0 0 7h3" {...stroke} />
  </svg>
);

export const Trash = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M2.8 4.5h10.4M6.3 4.5V3h3.4v1.5M4.2 4.5l.7 8.5h6.2l.7-8.5" {...stroke} strokeWidth={1.4} />
  </svg>
);

export const Pencil = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M10.5 2.8l2.7 2.7-7.6 7.6-3.2.5.5-3.2z" {...stroke} strokeWidth={1.4} />
  </svg>
);

export const Close = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4 4l8 8M12 4l-8 8" {...stroke} />
  </svg>
);

export const Chevron = ({ size, open, ...p }: P & { open?: boolean }) => (
  <svg {...base(size)} {...p} style={{ transition: 'transform .15s', transform: open ? 'rotate(90deg)' : undefined, ...p.style }}>
    <path d="M6 3.5L10.5 8 6 12.5" {...stroke} />
  </svg>
);

export const Book = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M2.5 3.2c2-.6 3.9-.4 5.5.8 1.6-1.2 3.5-1.4 5.5-.8v9.3c-2-.6-3.9-.4-5.5.8-1.6-1.2-3.5-1.4-5.5-.8z M8 4v9.3" {...stroke} strokeWidth={1.3} />
  </svg>
);

export const LinkIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M6.6 9.4l2.8-2.8 M7.2 4.6l1.2-1.2a2.6 2.6 0 0 1 3.7 3.7l-1.2 1.2 M8.8 11.4l-1.2 1.2a2.6 2.6 0 0 1-3.7-3.7l1.2-1.2" {...stroke} strokeWidth={1.4} />
  </svg>
);

export const Logo = ({ size = 22, ...p }: P) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden focusable={false} {...p}>
    <rect width="32" height="32" rx="7" fill="#1f2a44" />
    <path d="M7 24V13l9-5 9 5v11z" fill="none" stroke="#9db8ff" strokeWidth="1.6" strokeDasharray="2.2 1.8" />
    <path d="M11 24v-8.5l5-2.8 5 2.8V24z" fill="#f4efe6" />
    <path d="M11 18.5h10M11 21.2h10" stroke="#1f2a44" strokeWidth="0.9" />
  </svg>
);
