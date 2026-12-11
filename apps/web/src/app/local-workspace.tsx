import { useEffect, useState } from 'react';
import { apiError } from '../data/repository.js';
import { type SyncRuntime } from '../data/hooks/use-sync.js';
import { AttachmentService } from '../features/attachments/service.js';
import type { LocalRepository } from '../data/localRepository.js';
import { t } from '../shared/i18n/i18n.js';
import { errorText, unauthorized } from '../shared/errors.js';
import { Workspace } from './workspace.js';

export const LocalWorkspace = ({
  local,
  account,
}: {
  local: LocalRepository;
  account: string;
}) => {
  const [binding, setBinding] = useState<{
    runtime: SyncRuntime;
    attachments: AttachmentService;
    uploads: (signal: AbortSignal) => Promise<void>;
  }>();
  const [failure, setFailure] = useState<string>();
  useEffect(() => {
    let active = true;
    let generation = 0;
    const unsubscribe = local.observeSession(() => {
      const current = ++generation;
      void Promise.all([local.bindSync(), local.database()]).then(
        ([bound, db]) => {
          if (!active || current !== generation) return;
          const runtime: SyncRuntime = {
            ...bound,
            account,
            recoveryPrefix: `notex:recover:${db.name}:`,
            observeLocalWrites: (listener) =>
              local.observeLocalWrites(listener),
            pendingCount: async () =>
              (await bound.pendingCount()) +
              (await db.pendingAttachments
                .filter(
                  (row) => row.blob !== undefined || row.terminate === true,
                )
                .count()),
          };
          let authError = false;
          const attachments = new AttachmentService({
            db,
            noteOnServer: (id) => local.noteOnServer(id, db),
            onUnauthorized: () => {
              authError = true;
            },
            onUploaded: () => window.dispatchEvent(new Event('notex-upload')),
            onQueueChanged: () =>
              window.dispatchEvent(new Event('notex-upload')),
          });
          setBinding({
            runtime,
            attachments,
            uploads: async (signal) => {
              authError = false;
              await attachments.drain(signal);
              if (authError)
                throw apiError(401, t('Sign in again to upload attachments.'));
            },
          });
          setFailure(undefined);
        },
        (error: unknown) => {
          if (!active || current !== generation) return;
          setBinding(undefined);
          if (!unauthorized(error)) setFailure(errorText(error));
        },
      );
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [local, account]);
  if (!binding)
    return (
      <main className="login">
        {failure ? <p role="alert">{failure}</p> : t('Opening local notes...')}
      </main>
    );
  return <Workspace {...binding} account={account} />;
};
