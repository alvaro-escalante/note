import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { SpellingSettings } from './checker.js';
import { LANGUAGES, type Language } from './engine.js';

const names: Record<Language, string> = { en: 'English', es: 'Spanish' };

/** Settings > Spelling: the synced spelling preferences. */
export function SpellingSettingsDialog({
  spelling,
  onChange,
  close,
}: {
  spelling: SpellingSettings;
  onChange: (next: SpellingSettings) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.querySelector<HTMLElement>('input')?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeRef.current();
    };
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('keydown', escape);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  return createPortal(
    <div className="spelling-backdrop" onPointerDown={close}>
      <div
        ref={ref}
        className="spelling-settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="spelling-settings-title"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header>
          <h2 id="spelling-settings-title">Spelling</h2>
          <button
            type="button"
            className="toolbar-icon"
            aria-label="Close"
            onClick={close}
          >
            <X aria-hidden="true" />
          </button>
        </header>
        <label>
          <input
            type="checkbox"
            checked={spelling.enabled}
            onChange={(event) =>
              onChange({ ...spelling, enabled: event.target.checked })
            }
          />{' '}
          Check spelling while typing
        </label>
        <fieldset disabled={!spelling.enabled}>
          <legend>Languages</legend>
          {LANGUAGES.map((language) => (
            <label key={language}>
              <input
                type="checkbox"
                checked={spelling.languages.includes(language)}
                onChange={(event) =>
                  onChange({
                    ...spelling,
                    languages: LANGUAGES.filter((other) =>
                      other === language
                        ? event.target.checked
                        : spelling.languages.includes(other),
                    ),
                  })
                }
              />{' '}
              {names[language]}
            </label>
          ))}
        </fieldset>
        <p className="spelling-hint">
          To skip one note, right-click in it and choose Spelling › Don’t Check
          This Note. Notes you skip say so at the top.
        </p>
        <h3>Personal dictionary</h3>
        {spelling.words.length ? (
          <ul className="spelling-words">
            {spelling.words.map((word) => (
              <li key={word}>
                <span>{word}</span>
                <button
                  type="button"
                  aria-label={`Remove ${word}`}
                  onClick={() =>
                    onChange({
                      ...spelling,
                      words: spelling.words.filter((other) => other !== word),
                    })
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="spelling-hint">
            Words you add with “Add to Dictionary” appear here.
          </p>
        )}
      </div>
    </div>,
    document.body,
  );
}
