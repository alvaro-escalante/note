import { X } from 'lucide-react';
import type { SpellingSettings } from './checker.js';
import { LANGUAGES, type Language } from './engine.js';

const names: Record<Language, string> = { en: 'English', es: 'Spanish' };

/** Settings > Spelling: the synced spelling preferences. */
export function SpellingSettingsSection({
  spelling,
  onChange,
}: {
  spelling: SpellingSettings;
  onChange: (next: SpellingSettings) => void;
}) {
  return (
    <section className="spelling-section" aria-labelledby="spelling-title">
      <h3 id="spelling-title">Spelling</h3>
      <div className="spelling-group">
        <label className="menu-switch spelling-row">
          <span>Check spelling while typing</span>
          <input
            type="checkbox"
            checked={spelling.enabled}
            onChange={(event) =>
              onChange({ ...spelling, enabled: event.target.checked })
            }
          />
        </label>
      </div>
      <fieldset className="spelling-section" disabled={!spelling.enabled}>
        <legend>Languages</legend>
        <div className="spelling-group">
          {LANGUAGES.map((language) => (
            <label key={language} className="menu-switch spelling-row">
              <span>{names[language]}</span>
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
              />
            </label>
          ))}
        </div>
        <p className="spelling-hint">
          To skip one note, right-click in it and choose Spelling › Don’t Check
          This Note. Notes you skip say so at the top.
        </p>
      </fieldset>
      <section
        className="spelling-section"
        aria-labelledby="spelling-dictionary-title"
      >
        <h3 id="spelling-dictionary-title">Personal dictionary</h3>
        {spelling.words.length ? (
          <ul className="spelling-group spelling-words">
            {spelling.words.map((word) => (
              <li key={word} className="spelling-row">
                <span>{word}</span>
                <button
                  type="button"
                  className="spelling-remove"
                  aria-label={`Remove ${word}`}
                  onClick={() =>
                    onChange({
                      ...spelling,
                      words: spelling.words.filter((other) => other !== word),
                    })
                  }
                >
                  <X aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="spelling-group spelling-empty">
            Words you add with “Add to Dictionary” appear here.
          </p>
        )}
      </section>
    </section>
  );
}
