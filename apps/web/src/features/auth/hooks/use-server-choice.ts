import { useEffect, useState } from 'react';
import type { DesktopSettings } from '../../../../../desktop/src/shared/contract.js';
import { desktop } from '../../../platform/desktop.js';
import {
  phoneServer,
  savePhoneServer,
} from '../../../platform/phone-server.js';
import { preferences } from '../../settings/mac-settings-context.js';

export interface ServerChoice {
  origin: string;
  /** Rejects with a readable message when the address is not accepted. */
  save(origin: string): Promise<unknown>;
}

const phone = import.meta.env.MODE === 'mobile';

/**
 * Which notes server this app uses and how to change it: the Mac app's
 * preferences file or the Android app's storage. Browsers use the server
 * that serves them, so there is nothing to choose.
 */
export const useServerChoice = (): ServerChoice | undefined => {
  const [settings, setSettings] = useState<DesktopSettings>();
  useEffect(() => {
    if (!phone) void desktop?.settings().then(setSettings, () => undefined);
  }, []);
  if (phone)
    return {
      origin: phoneServer(),
      save: (origin) => Promise.resolve().then(() => savePhoneServer(origin)),
    };
  if (!desktop?.chooseDownloadFolder || !settings) return undefined;
  const mac = desktop;
  return {
    origin: settings.apiOrigin,
    save: (apiOrigin) =>
      mac.saveSettings({ ...preferences(settings), apiOrigin }),
  };
};
