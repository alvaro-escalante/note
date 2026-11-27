// Toolbar glyphs modelled on Apple Notes' checklist and add-link symbols.
const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

const cutout = { stroke: 'var(--paper)' };

export function ChecklistIcon() {
  return (
    <svg {...base}>
      <circle cx="5" cy="6.5" r="3.75" fill="currentColor" stroke="none" />
      <path d="m3.3 6.6 1.2 1.2 2.2-2.6" style={cutout} strokeWidth="1.5" />
      <circle cx="5" cy="17.5" r="3.25" strokeWidth="1.5" />
      <path d="M11.5 6.5h10M11.5 17.5h10" />
    </svg>
  );
}

export function AddLinkIcon() {
  return (
    <svg {...base}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      <circle
        cx="17.5"
        cy="17.5"
        r="5"
        fill="currentColor"
        style={cutout}
        strokeWidth="2"
      />
      <path
        d="M17.5 15.25v4.5M15.25 17.5h4.5"
        style={cutout}
        strokeWidth="1.6"
      />
    </svg>
  );
}
