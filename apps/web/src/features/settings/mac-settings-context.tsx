import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import type {
  DesktopSettings,
  Preferences,
} from '../../../../desktop/src/shared/contract.js';
import { desktop } from '../../platform/desktop.js';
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

type MacSettings = {
  settings?: DesktopSettings;
  error: string;
  save: (change: Partial<Preferences>) => Promise<void>;
};
const MacSettingsContext = createContext<MacSettings | null>(null);

/**
 * One copy of the desktop preferences for every Mac-only section: they all
 * save the same file, so separate copies would overwrite each other.
 */
export const MacSettingsProvider = ({ children }: { children: ReactNode }) => {
  const [settings, setSettings] = useState<DesktopSettings>();
  const [error, setError] = useState('');
  useEffect(() => {
    void desktop
      ?.settings()
      .then(setSettings, (reason: Error) => setError(reason.message));
  }, []);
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
  return (
    <MacSettingsContext value={{ settings, error, save }}>
      {children}
    </MacSettingsContext>
  );
};

/** The shared preferences; null outside the provider. */
export const useMacSettings = () => use(MacSettingsContext);
