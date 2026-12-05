import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AccentPicker } from './accent.js';
import { DownloadSettingsSection } from './downloads/download-settings.js';
import { NoteFontOptions } from './note-font.js';
import type { SpellingSettings } from './spelling/checker.js';
import {
  PersonalDictionary,
  SpellingSettingsSection,
} from './spelling/spelling-settings.js';

/**
 * Settings: font and accent colours (per device); checklists and spelling
 * (synced).
 */
export function SettingsDialog({
  spelling,
  onSpellingChange,
  moveCheckedItems,
  moveCheckedItemsDisabled,
  onMoveCheckedItemsChange,
  close,
}: {
  spelling: SpellingSettings;
  onSpellingChange: (next: SpellingSettings) => void;
  moveCheckedItems: boolean;
  moveCheckedItemsDisabled: boolean;
  onMoveCheckedItemsChange: (checked: boolean) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  // Settings, or the personal dictionary's own page.
  const [page, setPage] = useState<'main' | 'dictionary'>('main');
  const pageRef = useRef(page);
  pageRef.current = page;
  const dictionaryButton = useRef<HTMLButtonElement>(null);
  const showMain = () => {
    setPage('main');
    requestAnimationFrame(() => dictionaryButton.current?.focus());
  };
  const showMainRef = useRef(showMain);
  showMainRef.current = showMain;
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      // Escape steps back from the dictionary, then closes.
      if (pageRef.current === 'dictionary') showMainRef.current();
      else closeRef.current();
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
        className="spelling-settings app-settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-settings-title"
        tabIndex={-1}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header>
          <h2 id="app-settings-title">Settings</h2>
          <button
            type="button"
            className="toolbar-icon"
            aria-label="Close"
            onClick={close}
          >
            <X aria-hidden="true" />
          </button>
        </header>
        {page === 'dictionary' ? (
          <PersonalDictionary
            spelling={spelling}
            onChange={onSpellingChange}
            back={showMain}
          />
        ) : (
          <div className="settings-page">
            <section className="spelling-section">
              <h3>Font</h3>
              <div className="settings-panel">
                <NoteFontOptions />
              </div>
            </section>
            <section className="spelling-section">
              <h3>Accent colour</h3>
              <div className="settings-panel">
                <AccentPicker
                  scope="notes"
                  label="Notes"
                  hint="Links and checked items"
                />
                <AccentPicker
                  scope="system"
                  label="System"
                  hint="Focus rings, selections and buttons"
                />
              </div>
            </section>
            <section className="spelling-section">
              <h3>Checklists</h3>
              <div className="spelling-group">
                <label className="menu-switch spelling-row">
                  <span>Move checked items down</span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={moveCheckedItems}
                    disabled={moveCheckedItemsDisabled}
                    onChange={(event) =>
                      onMoveCheckedItemsChange(event.target.checked)
                    }
                  />
                </label>
              </div>
            </section>
            <DownloadSettingsSection />
            <SpellingSettingsSection
              spelling={spelling}
              onChange={onSpellingChange}
              onOpenDictionary={() => setPage('dictionary')}
              dictionaryButton={dictionaryButton}
            />
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
