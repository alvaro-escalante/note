import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { useDeferredValue, useEffect, useRef, useState, type Ref } from 'react';
import type { SpellingSettings } from './checker.js';
import { LANGUAGE_NAMES as names, LANGUAGES } from './engine.js';
import { t } from '../../shared/i18n/i18n.js';
const wordCount = (count: number) =>
  t(count === 1 ? '{count} word' : '{count} words', {
    count: count.toLocaleString(),
  });

/** Settings > Spelling: the synced spelling preferences. */
export const SpellingSettingsSection = ({
  spelling,
  onChange,
  onOpenDictionary,
  dictionaryButton,
}: {
  spelling: SpellingSettings;
  onChange: (next: SpellingSettings) => void;
  onOpenDictionary: () => void;
  dictionaryButton?: Ref<HTMLButtonElement>;
}) => {
  return (
    <section className="spelling-section" aria-labelledby="spelling-title">
      <h3 id="spelling-title">{t('Spelling')}</h3>
      <div className="spelling-group">
        <label className="menu-switch spelling-row">
          <span>{t('Check spelling while typing')}</span>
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
          {t(
            'To skip one note, right-click in it and choose Spelling › Don’t Check This Note. Notes you skip say so at the top.',
          )}
        </p>
      </fieldset>
      <section
        className="spelling-section"
        aria-labelledby="spelling-dictionary-title"
      >
        <h3 id="spelling-dictionary-title">{t('Personal dictionary')}</h3>
        <div className="spelling-group">
          {/* The words have their own page, so Settings stays one height. */}
          <button
            ref={dictionaryButton}
            type="button"
            className="spelling-row settings-link"
            onClick={onOpenDictionary}
          >
            <span>{t('Personal dictionary')}</span>
            <span className="settings-link-count">
              {wordCount(spelling.words.length)}
            </span>
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      </section>
    </section>
  );
};

/**
 * Settings > Personal dictionary: the words added with “Add to Dictionary”,
 * on a page of their own with a search box, so a long list scrolls here
 * instead of stretching Settings.
 */
export const PersonalDictionary = ({
  spelling,
  onChange,
  back,
}: {
  spelling: SpellingSettings;
  onChange: (next: SpellingSettings) => void;
  back: () => void;
}) => {
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query.trim().toLocaleLowerCase());
  const backButton = useRef<HTMLButtonElement>(null);
  useEffect(() => backButton.current?.focus(), []);
  const words = [...spelling.words].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' }),
  );
  const shown = deferred
    ? words.filter((word) => word.toLocaleLowerCase().includes(deferred))
    : words;
  return (
    <section
      className="spelling-section settings-subpage"
      aria-labelledby="personal-dictionary-title"
    >
      <div className="settings-subpage-bar">
        <button
          ref={backButton}
          type="button"
          className="settings-back"
          onClick={back}
        >
          <ChevronLeft aria-hidden="true" />
          {t('Back')}
        </button>
        <h3 id="personal-dictionary-title">{t('Personal dictionary')}</h3>
        <span className="settings-link-count">
          {wordCount(spelling.words.length)}
        </span>
      </div>
      {spelling.words.length ? (
        <>
          <label className="settings-search">
            <Search aria-hidden="true" />
            <input
              type="search"
              aria-label={t('Search the dictionary')}
              placeholder={t('Search')}
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          {shown.length ? (
            <ul
              className="spelling-group spelling-words"
              aria-label={t('Dictionary words')}
            >
              {shown.map((word) => (
                <li key={word} className="spelling-row">
                  <span>{word}</span>
                  <button
                    type="button"
                    className="spelling-remove"
                    aria-label={t('Remove {name}', { name: word })}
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
              No words match “{query.trim()}”.
            </p>
          )}
        </>
      ) : (
        <p className="spelling-group spelling-empty">
          {t(
            'No words yet. Words you add with “Add to Dictionary” appear here.',
          )}
        </p>
      )}
    </section>
  );
};
