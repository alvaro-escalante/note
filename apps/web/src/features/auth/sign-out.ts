import type { QueryClient } from '@tanstack/react-query';
import type { useRepository } from '../../data/hooks/use-repository.js';
import type { SyncRuntime } from '../../data/hooks/use-sync.js';
import { settleDraftsForSignOut, type Drafts } from '../editor/drafts.js';
import { t } from '../../shared/i18n/i18n.js';

/**
 * Signs this device out once pending edits are saved. Unsynced changes stay
 * for the next sign-in, after asking. False when the user kept the session.
 */
export const signOutDevice = async ({
  repo,
  client,
  drafts,
  runtime,
}: {
  repo: ReturnType<typeof useRepository>;
  client: QueryClient;
  drafts: Drafts;
  runtime?: SyncRuntime;
}) => {
  if (!(await settleDraftsForSignOut(drafts))) return false;
  if (
    runtime &&
    (await runtime.pendingCount()) &&
    !window.confirm(
      t(
        'There are unsynced changes on this device. Sign out and keep them for your next sign-in?',
      ),
    )
  )
    return false;
  await repo.logout();
  client.removeQueries({
    predicate: (query) => query.queryKey[0] !== 'session',
  });
  await client.resetQueries({ queryKey: ['session'], exact: true });
  return true;
};
