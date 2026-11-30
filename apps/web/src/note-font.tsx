import { useState } from 'react';

/** Interface and note font preference. Per device, applied before first render. */
const key = 'notex:note-font';

export const noteFonts = [
  { id: 'system', name: 'System' },
  { id: 'anthropic-sans', name: 'Anthropic Sans' },
] as const;

export type NoteFont = (typeof noteFonts)[number]['id'];

const isNoteFont = (value: unknown): value is NoteFont =>
  noteFonts.some((font) => font.id === value);

export function readNoteFont(): NoteFont {
  try {
    const stored = localStorage.getItem(key);
    return isNoteFont(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

/** `system` removes the attribute so the default stylesheet applies unchanged. */
export function applyNoteFont(font: NoteFont) {
  const root = document.documentElement;
  if (isNoteFont(font) && font !== 'system') root.dataset.noteFont = font;
  else delete root.dataset.noteFont;
}

export function saveNoteFont(font: NoteFont) {
  applyNoteFont(font);
  try {
    if (font === 'system') localStorage.removeItem(key);
    else localStorage.setItem(key, font);
  } catch {
    // Storage unavailable: the font still applies for this session.
  }
}

/** Settings > Font: radio options for the interface and note font. */
export function NoteFontOptions() {
  const [current, setCurrent] = useState(readNoteFont);
  return (
    <div className="note-font-options" role="radiogroup" aria-label="Font">
      {noteFonts.map((font) => (
        <label key={font.id} className="note-font-option" data-font={font.id}>
          <input
            type="radio"
            name="note-font"
            className="sr-only"
            checked={current === font.id}
            onChange={() => {
              setCurrent(font.id);
              saveNoteFont(font.id);
            }}
          />
          {font.name}
        </label>
      ))}
    </div>
  );
}
