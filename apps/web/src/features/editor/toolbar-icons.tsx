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

export const ChecklistIcon = () => {
  return (
    <svg {...base}>
      <circle cx="5" cy="6.5" r="3.75" fill="currentColor" stroke="none" />
      <path d="m3.3 6.6 1.2 1.2 2.2-2.6" style={cutout} strokeWidth="1.5" />
      <circle cx="5" cy="17.5" r="3.25" strokeWidth="1.5" />
      <path d="M11.5 6.5h10M11.5 17.5h10" />
    </svg>
  );
};

export const AddLinkIcon = () => {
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
};

// Code block: a </> glyph tucked into the open top-left corner of a
// rounded frame, so neither part is squeezed inside the other.
export const CodeBlockIcon = () => {
  return (
    <svg {...base}>
      <path
        d="M17.5 7h1a2.5 2.5 0 0 1 2.5 2.5v9a2.5 2.5 0 0 1-2.5 2.5H9a2.5 2.5 0 0 1-2.5-2.5V13"
        strokeWidth="1.5"
      />
      <path
        d="M5.25 3 2 6.5 5.25 10M12.25 3l3.25 3.5-3.25 3.5M9.75 2l-2 9"
        strokeWidth="1.6"
      />
    </svg>
  );
};

// Markdown download: the M-and-arrow mark inside the same soft squircle.
export const MarkdownIcon = () => {
  return (
    <svg {...base}>
      <rect
        x="2.25"
        y="5.25"
        width="19.5"
        height="13.5"
        rx="4.5"
        strokeWidth="1.5"
      />
      <path d="M6.25 15V9l2.5 3 2.5-3v6" strokeWidth="1.6" />
      <path d="M16.25 9v5.75m-2.25-2.25 2.25 2.5 2.25-2.5" strokeWidth="1.6" />
    </svg>
  );
};

// PDF download: a page with a folded corner and a downward arrow.
export const PdfIcon = () => {
  return (
    <svg {...base}>
      <path
        d="M13.75 3.25H8A2.75 2.75 0 0 0 5.25 6v12A2.75 2.75 0 0 0 8 20.75h8A2.75 2.75 0 0 0 18.75 18V8.25Z"
        strokeWidth="1.5"
      />
      <path d="M13.75 3.25v3.5a1.5 1.5 0 0 0 1.5 1.5h3.5" strokeWidth="1.5" />
      <path d="M12 10.75v5.5m-2.25-2.25L12 16.25 14.25 14" strokeWidth="1.6" />
    </svg>
  );
};
