import { ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  DesktopSettings,
  Preferences,
} from '../../../../desktop/src/shared/contract.js';
import branding from '../../../../desktop/src/shared/branding.json' with { type: 'json' };
import { desktop } from '../../platform/desktop.js';
import { folderName } from '../downloads/toast.js';
import { t } from '../../shared/i18n/i18n.js';

export const preferences = (settings: DesktopSettings): Preferences => ({
  apiOrigin: settings.apiOrigin,
  shortcut: settings.shortcut,
  launchAtLogin: settings.launchAtLogin,
  runInMenuBar: settings.runInMenuBar,
  downloadFolder: settings.downloadFolder,
  askWhereToSave: settings.askWhereToSave,
  autoUpdate: settings.autoUpdate,
});

/**
 * Settings > Downloads and Settings > Mac app, Mac app only. Both save the
 * same desktop preferences file, so they share one copy of it. Browsers and
 * Android decide where files go themselves and have no menu bar.
 */
export const MacSettingsSections = () => {
  const [settings, setSettings] = useState<DesktopSettings>();
  const [error, setError] = useState('');
  useEffect(() => {
    void desktop
      ?.settings()
      .then(setSettings, (reason: Error) => setError(reason.message));
  }, []);
  if (!desktop?.chooseDownloadFolder) return null;
  const save = async (change: Partial<Preferences>) => {
    if (!settings) return;
    setError('');
    try {
      setSettings(
        await desktop!.saveSettings({ ...preferences(settings), ...change }),
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : t('Could not save settings.'),
      );
    }
  };
  const ask = settings?.askWhereToSave ?? false;
  const autoUpdate = settings?.autoUpdate ?? false;
  const folder = settings?.downloadPath;
  const errorText = error && (
    <p className="settings-error" role="alert">
      {error}
    </p>
  );
  return (
    <>
      <section className="spelling-section download-settings">
        <h3>{t('Downloads')}</h3>
        <div className="spelling-group">
          <div className="spelling-row download-folder">
            <span>
              Save to{' '}
              <b title={folder}>{folder ? folderName(`${folder}/x`) : '…'}</b>
            </span>
            <button
              type="button"
              className="settings-button"
              disabled={!settings}
              onClick={() =>
                void desktop!.chooseDownloadFolder!().then((path) => {
                  if (path) void save({ downloadFolder: path });
                })
              }
            >
              {t('Change…')}
            </button>
          </div>
          <label className="spelling-row">
            <span>{t('Always save to this folder')}</span>
            <input
              type="radio"
              name="download-mode"
              checked={!ask}
              disabled={!settings}
              onChange={() => void save({ askWhereToSave: false })}
            />
          </label>
          <label className="spelling-row">
            <span>{t('Ask where to save each time')}</span>
            <input
              type="radio"
              name="download-mode"
              checked={ask}
              disabled={!settings}
              onChange={() => void save({ askWhereToSave: true })}
            />
          </label>
        </div>
      </section>
      <section className="spelling-section download-settings mac-settings">
        <h3>{t('Mac app')}</h3>
        <div className="spelling-group">
          <label className="spelling-row mac-shortcut">
            <span>{t('Quick note shortcut')}</span>
            <input
              // Remounted after each save so it shows what was kept.
              key={settings?.shortcut ?? ''}
              defaultValue={settings?.shortcut ?? ''}
              placeholder="Command+Option+N"
              aria-describedby="mac-shortcut-hint"
              disabled={!settings}
              spellCheck={false}
              autoComplete="off"
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
              }}
              onBlur={(event) => {
                const shortcut = event.currentTarget.value.trim();
                if (settings && shortcut !== settings.shortcut)
                  void save({ shortcut });
              }}
            />
          </label>
          <label className="menu-switch spelling-row">
            <span>{t('Open at login')}</span>
            <input
              type="checkbox"
              role="switch"
              checked={settings?.launchAtLogin ?? false}
              disabled={!settings}
              onChange={(event) =>
                void save({ launchAtLogin: event.target.checked })
              }
            />
          </label>
          <label className="menu-switch spelling-row">
            <span>{t('Keep running in the menu bar')}</span>
            <input
              type="checkbox"
              role="switch"
              checked={settings?.runInMenuBar ?? false}
              disabled={!settings}
              onChange={(event) =>
                void save({ runInMenuBar: event.target.checked })
              }
            />
          </label>
          {errorText}
        </div>
        <p id="mac-shortcut-hint" className="spelling-hint">
          {t(
            'The shortcut opens a new note from any app. Leave it blank to turn it off.',
          )}
        </p>
      </section>
      <section className="spelling-section download-settings">
        <h3>{t('Updates')}</h3>
        <div className="spelling-group">
          <label className="spelling-row">
            <span>{t('Ask me first')}</span>
            <input
              type="radio"
              name="update-mode"
              checked={!autoUpdate}
              disabled={!settings}
              onChange={() => void save({ autoUpdate: false })}
            />
          </label>
          <label className="spelling-row">
            <span>{t('Install updates automatically')}</span>
            <input
              type="radio"
              name="update-mode"
              checked={autoUpdate}
              disabled={!settings}
              onChange={() => void save({ autoUpdate: true })}
            />
          </label>
          {desktop.checkForUpdates && (
            <button
              type="button"
              className="spelling-row settings-link"
              onClick={() => void desktop!.checkForUpdates!()}
            >
              <span>{t('Check for Updates…')}</span>
              <ChevronRight aria-hidden="true" />
            </button>
          )}
        </div>
        <p className="spelling-hint">
          {t(
            'Ask me first shows a notification when a new version is out. Automatically downloads it in the background and installs it the next time you quit {app}.',
            { app: branding.APP_NAME },
          )}
        </p>
      </section>
    </>
  );
};
