import { ChevronRight, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AccentPicker } from './accent.js';
import { t } from '../../shared/i18n/i18n.js';
import { MacSettingsSections } from './mac-settings.js';
import type { ImportResult } from '../import/apple-notes.js';
import { ImportSettingsSection } from '../import/import-settings.js';
import { NoteFontOptions, NoteSizeOptions } from './note-font.js';
import type { SpellingSettings } from '../spelling/checker.js';
import {
  PersonalDictionary,
  SpellingSettingsSection,
} from '../spelling/spelling-settings.js';

/**
 * Settings: font and accent colours (per device); checklists and spelling
 * (synced).
 */
export const SettingsDialog = ({
  spelling,
  onSpellingChange,
  moveCheckedItems,
  moveCheckedItemsDisabled,
  onMoveCheckedItemsChange,
  onImport,
  onWhatsNew,
  onCheckForUpdates,
  only,
  close,
}: {
  spelling: SpellingSettings;
  onSpellingChange: (next: SpellingSettings) => void;
  moveCheckedItems: boolean;
  moveCheckedItemsDisabled: boolean;
  onMoveCheckedItemsChange: (checked: boolean) => void;
  /** Imports Apple Notes Markdown exports as new notes. */
  onImport?: (files: File[]) => Promise<ImportResult>;
  /** Opens the What's new window (release notes). */
  onWhatsNew?: () => void;
  /** Mac app: checks GitHub for a newer version and offers to install it. */
  onCheckForUpdates?: () => void;
  /** Shows only this section, under its own title. */
  only?: 'import';
  close: () => void;
}) => {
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
          <h2 id="app-settings-title">
            {only === 'import' ? t('Import') : t('Settings')}
          </h2>
          <button
            type="button"
            className="toolbar-icon"
            aria-label={t('Close')}
            onClick={close}
          >
            <X aria-hidden="true" />
          </button>
        </header>
        {only === 'import' && (
          <div className="settings-page">
            {onImport && <ImportSettingsSection onImport={onImport} />}
          </div>
        )}
        {only !== 'import' &&
          (page === 'dictionary' ? (
            <PersonalDictionary
              spelling={spelling}
              onChange={onSpellingChange}
              back={showMain}
            />
          ) : (
            <div className="settings-page">
              {(onWhatsNew || onCheckForUpdates) && (
                <section className="spelling-section">
                  <h3>{t('About')}</h3>
                  <div className="spelling-group">
                    {onWhatsNew && (
                      <button
                        type="button"
                        className="spelling-row settings-link"
                        onClick={onWhatsNew}
                      >
                        <span>{t("What's new")}</span>
                        <ChevronRight aria-hidden="true" />
                      </button>
                    )}
                    {onCheckForUpdates && (
                      <button
                        type="button"
                        className="spelling-row settings-link"
                        onClick={onCheckForUpdates}
                      >
                        <span>{t('Check for Updates…')}</span>
                        <ChevronRight aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </section>
              )}
              <section className="spelling-section">
                <h3>{t('Font')}</h3>
                <div className="settings-panel">
                  <NoteFontOptions />
                </div>
              </section>
              <section className="spelling-section">
                <h3>{t('Text size')}</h3>
                <div className="settings-panel">
                  <NoteSizeOptions label={t('Text size')} />
                </div>
              </section>
              <section className="spelling-section">
                <h3>{t('Accent colour')}</h3>
                <div className="settings-panel">
                  <AccentPicker
                    scope="notes"
                    label={t('Notes')}
                    hint={t('Links and checked items')}
                  />
                  <AccentPicker
                    scope="system"
                    label={t('System')}
                    hint={t('Focus rings, selections and buttons')}
                  />
                </div>
              </section>
              <section className="spelling-section">
                <h3>{t('Checklists')}</h3>
                <div className="spelling-group">
                  <label className="menu-switch spelling-row">
                    <span>{t('Move checked items down')}</span>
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
              <MacSettingsSections />
              <SpellingSettingsSection
                spelling={spelling}
                onChange={onSpellingChange}
                onOpenDictionary={() => setPage('dictionary')}
                dictionaryButton={dictionaryButton}
              />
              {onImport && <ImportSettingsSection onImport={onImport} />}
            </div>
          ))}
      </div>
    </div>,
    document.body,
  );
};
