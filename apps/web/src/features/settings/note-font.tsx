import { useEffect, useState } from 'react';

/** Interface and note font preference. Per device, applied before first render. */
const key = 'notex:note-font';

export const noteFonts = [
  { id: 'system', name: 'System' },
  { id: 'anthropic-sans', name: 'Anthropic Sans' },
] as const;

export type NoteFont = (typeof noteFonts)[number]['id'];

const isNoteFont = (value: unknown): value is NoteFont =>
  noteFonts.some((font) => font.id === value);

export const readNoteFont = (): NoteFont => {
  try {
    const stored = localStorage.getItem(key);
    return isNoteFont(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
};

/** `system` removes the attribute so the default stylesheet applies unchanged. */
export const applyNoteFont = (font: NoteFont) => {
  const root = document.documentElement;
  if (isNoteFont(font) && font !== 'system') root.dataset.noteFont = font;
  else delete root.dataset.noteFont;
};

export const saveNoteFont = (font: NoteFont) => {
  applyNoteFont(font);
  try {
    if (font === 'system') localStorage.removeItem(key);
    else localStorage.setItem(key, font);
  } catch {
    // Storage unavailable: the font still applies for this session.
  }
};

/** Settings > Font: radio options for the interface and note font. */
export const NoteFontOptions = () => {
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
};

/**
 * Note body text size, per device. On a computer the whole interface scales
 * with it from 16px, the size it was designed at, and each kind of screen
 * keeps its own size: 16px by default on a large screen, 15px on a 1080p one.
 * The phone app keeps 15px by default and scales only the note body.
 */
const sizeKey = 'notex:note-size';
const smallScreenSizeKey = 'notex:note-size-small-screen';
const phone = import.meta.env.MODE === 'mobile';
const designSize = 16;

export const noteSizes = [14, 15, 16, 17] as const;

export type NoteSize = (typeof noteSizes)[number];

const isNoteSize = (value: unknown): value is NoteSize =>
  noteSizes.some((size) => size === value);

/** A screen up to 1920 points on its long side, such as a 1080p monitor. */
export const isSmallScreen = () =>
  Math.max(screen.width, screen.height) <= 1920;

const sizeSlot = (): { key: string; fallback: NoteSize } => {
  if (phone) return { key: sizeKey, fallback: 15 };
  return isSmallScreen()
    ? { key: smallScreenSizeKey, fallback: 15 }
    : { key: sizeKey, fallback: 16 };
};

export const readNoteSize = (): NoteSize => {
  const { key, fallback } = sizeSlot();
  try {
    const stored = Number(localStorage.getItem(key));
    return isNoteSize(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
};

/** Sets --note-body-size, and on a computer --text-scale for the rest. */
export const applyNoteSize = (size: NoteSize) => {
  const root = document.documentElement;
  if (!isNoteSize(size)) return;
  if (phone) {
    if (size === 15) root.style.removeProperty('--note-body-size');
    else root.style.setProperty('--note-body-size', `${size}px`);
    return;
  }
  root.style.setProperty('--note-body-size', `${size}px`);
  if (size === designSize) {
    root.style.removeProperty('--text-scale');
    root.style.removeProperty('--text-step');
  } else {
    root.style.setProperty('--text-scale', String(size / designSize));
    root.style.setProperty('--text-step', '1px');
  }
};

/** Saves the size for the kind of screen the window is on now. */
export const saveNoteSize = (size: NoteSize) => {
  applyNoteSize(size);
  try {
    localStorage.setItem(sizeSlot().key, String(size));
  } catch {
    // Storage unavailable: the size still applies for this session.
  }
};

const sizeChanged = 'notex:note-size-changed';

/**
 * On a computer, switches to the other screen's size when the window moves
 * between a large screen and a 1080p one. Only compares two numbers, so it
 * is cheap to run on every resize.
 */
export const followScreenSize = () => {
  if (phone)
    return () => {
      // The phone app has one screen: nothing to follow.
    };
  let key = sizeSlot().key;
  const check = () => {
    const next = sizeSlot().key;
    if (next === key) return;
    key = next;
    applyNoteSize(readNoteSize());
    globalThis.dispatchEvent(new Event(sizeChanged));
  };
  // Screen is an EventTarget in Chromium and Safari, not in every DOM.
  const display: unknown = screen;
  const target = display instanceof EventTarget ? display : undefined;
  globalThis.addEventListener('resize', check);
  globalThis.addEventListener('focus', check);
  target?.addEventListener('change', check);
  return () => {
    globalThis.removeEventListener('resize', check);
    globalThis.removeEventListener('focus', check);
    target?.removeEventListener('change', check);
  };
};

/** Settings > Text size: a four-stop slider (14 to 17px) with a dot on
 * the track at each stop and an A under it, drawn at the size it applies.
 * The dots are their own layer over the track, not part of the input. */
export const NoteSizeOptions = ({ label }: { label: string }) => {
  const [current, setCurrent] = useState(readNoteSize);
  useEffect(() => {
    const follow = () => setCurrent(readNoteSize());
    globalThis.addEventListener(sizeChanged, follow);
    return () => globalThis.removeEventListener(sizeChanged, follow);
  }, []);
  const first = noteSizes[0];
  const last = noteSizes.at(-1) ?? designSize;
  const choose = (next: number) => {
    if (!isNoteSize(next)) return;
    setCurrent(next);
    saveNoteSize(next);
  };
  return (
    <div className="note-size">
      <div className="note-size-rail">
        <input
          type="range"
          className="note-size-slider"
          aria-label={label}
          aria-valuetext={`${current} px`}
          min={first}
          max={last}
          step={1}
          value={current}
          style={
            {
              '--note-size-fill': `${((current - first) / (last - first)) * 100}%`,
            } as React.CSSProperties
          }
          onChange={(event) => choose(Number(event.target.value))}
        />
        {/* A dot on the track at each stop; the handle's own stop has none. */}
        <div className="note-size-dots" aria-hidden="true">
          {noteSizes.map((size, index) =>
            size === current ? null : (
              <i
                key={size}
                style={
                  {
                    '--stop': index / (noteSizes.length - 1),
                  } as React.CSSProperties
                }
              />
            ),
          )}
        </div>
      </div>
      {/* An A under each stop, at the real size it applies. Clicking one
          moves the slider there; the slider itself takes the keyboard. */}
      <div className="note-size-marks">
        {noteSizes.map((size, index) => (
          <button
            key={size}
            type="button"
            tabIndex={-1}
            aria-label={`${size} px`}
            title={`${size} px`}
            style={
              {
                '--stop': index / (noteSizes.length - 1),
                fontSize: `${size}px`,
              } as React.CSSProperties
            }
            onClick={() => choose(size)}
          >
            A
          </button>
        ))}
      </div>
    </div>
  );
};
