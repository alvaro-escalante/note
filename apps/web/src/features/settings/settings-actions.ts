import type { QueryClient } from '@tanstack/react-query';
import type { useRepository } from '../../data/hooks/use-repository.js';
import { spellChecker, type SpellingSettings } from '../spelling/checker.js';
import { keepTheme, type Theme } from './theme.js';

type Repository = ReturnType<typeof useRepository>;
type SettingsData = Parameters<Repository['updateSettings']>[0];

/** Changes to the synced user settings, which reach every device. */
export const settingsActions = ({
  repo,
  client,
  run,
  cached,
}: {
  repo: Repository;
  client: QueryClient;
  run: (operation: () => Promise<unknown>) => void;
  /** The settings as last read. */
  cached?: SettingsData;
}) => {
  const store = async (data: SettingsData) =>
    client.setQueryData(['settings'], await repo.updateSettings(data));
  return {
    // Read again first: the dictionary may have changed on another device.
    saveSpelling: (next: SpellingSettings) => {
      spellChecker().configure(next);
      run(async () => {
        const latest = await repo.settings();
        await store({ ...latest.data, spelling: next });
      });
    },
    setMoveCheckedItems: (checked: boolean) =>
      run(() => store({ ...cached, moveCheckedItems: checked })),
    // Applies at once on this device, then reaches the others.
    setTheme: (theme: Theme) => {
      keepTheme(theme);
      run(() => store({ ...cached, theme }));
    },
  };
};
