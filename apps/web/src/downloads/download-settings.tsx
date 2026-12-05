import { useEffect, useState } from 'react';
import type {
  DesktopSettings,
  Preferences,
} from '../../../desktop/src/contract.js';
import { desktop } from '../desktop.js';
import { folderName } from './toast.js';

const preferences = (settings: DesktopSettings): Preferences => ({
  apiOrigin: settings.apiOrigin,
  shortcut: settings.shortcut,
  launchAtLogin: settings.launchAtLogin,
  runInMenuBar: settings.runInMenuBar,
  downloadFolder: settings.downloadFolder,
  askWhereToSave: settings.askWhereToSave,
});

/**
 * Settings > Downloads, Mac app only: the folder downloads go to, or a save
 * panel for each one. Browsers and Android decide where files go themselves.
 */
export function DownloadSettingsSection() {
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
        reason instanceof Error ? reason.message : 'Could not save settings.',
      );
    }
  };
  const ask = settings?.askWhereToSave ?? false;
  const folder = settings?.downloadPath;
  return (
    <section className="spelling-section download-settings">
      <h3>Downloads</h3>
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
            Change…
          </button>
        </div>
        <label className="spelling-row">
          <span>Always save to this folder</span>
          <input
            type="radio"
            name="download-mode"
            checked={!ask}
            disabled={!settings}
            onChange={() => void save({ askWhereToSave: false })}
          />
        </label>
        <label className="spelling-row">
          <span>Ask where to save each time</span>
          <input
            type="radio"
            name="download-mode"
            checked={ask}
            disabled={!settings}
            onChange={() => void save({ askWhereToSave: true })}
          />
        </label>
        {error && (
          <p className="settings-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
