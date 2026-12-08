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

/** Note body text size, per device. 15px is the default look. */
const sizeKey = 'notex:note-size';

export const noteSizes = [15, 16, 17] as const;

export type NoteSize = (typeof noteSizes)[number];

const isNoteSize = (value: unknown): value is NoteSize =>
  noteSizes.some((size) => size === value);

export function readNoteSize(): NoteSize {
  try {
    const stored = Number(localStorage.getItem(sizeKey));
    return isNoteSize(stored) ? stored : 15;
  } catch {
    return 15;
  }
}

/** Sets --note-body-size; line height and letter spacing scale from it. */
export function applyNoteSize(size: NoteSize) {
  const root = document.documentElement;
  if (isNoteSize(size) && size !== 15)
    root.style.setProperty('--note-body-size', `${size}px`);
  else root.style.removeProperty('--note-body-size');
}

export function saveNoteSize(size: NoteSize) {
  applyNoteSize(size);
  try {
    if (size === 15) localStorage.removeItem(sizeKey);
    else localStorage.setItem(sizeKey, String(size));
  } catch {
    // Storage unavailable: the size still applies for this session.
  }
}

/** Settings > Text size: 15, 16 or 17px for the note body. */
export function NoteSizeOptions({ label }: { label: string }) {
  const [current, setCurrent] = useState(readNoteSize);
  return (
    <div className="note-font-options" role="radiogroup" aria-label={label}>
      {noteSizes.map((size) => (
        <label key={size} className="note-font-option" data-size={size}>
          <input
            type="radio"
            name="note-size"
            className="sr-only"
            checked={current === size}
            onChange={() => {
              setCurrent(size);
              saveNoteSize(size);
            }}
          />
          {size} px
        </label>
      ))}
    </div>
  );
}
