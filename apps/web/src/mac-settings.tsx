import { useEffect, useState } from 'react';
import type {
  DesktopSettings,
  Preferences,
} from '../../desktop/src/contract.js';
import { desktop } from './desktop.js';
import { folderName } from './downloads/toast.js';
import { t } from './i18n.js';

export const preferences = (settings: DesktopSettings): Preferences => ({
  apiOrigin: settings.apiOrigin,
  shortcut: settings.shortcut,
  launchAtLogin: settings.launchAtLogin,
  runInMenuBar: settings.runInMenuBar,
  downloadFolder: settings.downloadFolder,
  askWhereToSave: settings.askWhereToSave,
  fitToScreen: settings.fitToScreen,
  smallestZoom: settings.smallestZoom,
});

/** Choices for how far Fit to screen size may zoom out. */
const smallestZooms = [0.7, 0.75, 0.8, 0.85, 0.9, 0.95];

/**
 * Settings > Downloads and Settings > Mac app, Mac app only. Both save the
 * same desktop preferences file, so they share one copy of it. Browsers and
 * Android decide where files go themselves and have no menu bar.
 */
export function MacSettingsSections() {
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
  const fit = settings?.fitToScreen ?? true;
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
          <label className="menu-switch spelling-row">
            <span>{t('Fit to screen size')}</span>
            <input
              type="checkbox"
              role="switch"
              checked={fit}
              aria-describedby="mac-zoom-hint"
              disabled={!settings}
              onChange={(event) =>
                void save({ fitToScreen: event.target.checked })
              }
            />
          </label>
          <label className="spelling-row mac-zoom">
            <span>{t('Smallest size')}</span>
            <select
              value={settings?.smallestZoom ?? 0.85}
              disabled={!settings || !fit}
              onChange={(event) =>
                void save({ smallestZoom: Number(event.target.value) })
              }
            >
              {smallestZooms.map((zoom) => (
                <option key={zoom} value={zoom}>
                  {Math.round(zoom * 100)}%
                </option>
              ))}
            </select>
          </label>
          {errorText}
        </div>
        <p id="mac-shortcut-hint" className="spelling-hint">
          {t(
            'The shortcut opens a new note from any app. Leave it blank to turn it off.',
          )}
        </p>
        <p id="mac-zoom-hint" className="spelling-hint">
          {t(
            'Fit to screen size makes the app smaller on smaller screens, such as a 1920×1080 monitor.',
          )}
        </p>
      </section>
    </>
  );
}

/**
 * Mac sign-in screen: which notes server this app uses. Changing it saves the
 * desktop preferences and reloads, so the local copy opens for that server.
 */
export function DesktopServerField() {
  const [settings, setSettings] = useState<DesktopSettings>();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    void desktop?.settings().then(setSettings, () => undefined);
  }, []);
  if (!desktop?.chooseDownloadFolder || !settings) return null;
  const host = new URL(settings.apiOrigin).host;
  if (!editing)
    return (
      <p className="login-server">
        {t('Server: {host}', { host })}{' '}
        <button type="button" onClick={() => setEditing(true)}>
          {t('Change…')}
        </button>
      </p>
    );
  return (
    <form
      className="login-server"
      onSubmit={(event) => {
        event.preventDefault();
        const value = String(new FormData(event.currentTarget).get('server'));
        setError('');
        desktop!
          .saveSettings({ ...preferences(settings), apiOrigin: value })
          .then(
            () => location.reload(),
            (reason: unknown) =>
              setError(
                reason instanceof Error
                  ? reason.message
                  : t('Could not save settings.'),
              ),
          );
      }}
    >
      <label>
        <span className="sr-only">{t('Server URL')}</span>
        <input
          required
          name="server"
          type="url"
          defaultValue={settings.apiOrigin}
          placeholder="https://notes.example.com"
          autoFocus
        />
      </label>{' '}
      <button type="submit">{t('Save')}</button>{' '}
      <button type="button" onClick={() => setEditing(false)}>
        {t('Cancel')}
      </button>
      {error && (
        <p className="login-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
