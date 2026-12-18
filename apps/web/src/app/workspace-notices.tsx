import { t } from '../shared/i18n/i18n.js';
import { errorText } from '../shared/errors.js';
import { LoginForm } from '../features/auth/login-form.js';
import { useWorkspace } from './hooks/use-workspace.js';

/** The banners under the app bar: first sync, storage, sign-in, errors. */
export const WorkspaceNotices = () => {
  const {
    engine,
    sync,
    storageWarning,
    needsLogin,
    setExpired,
    actionError,
    setActionError,
    client,
    drafts,
    provisional,
    create,
    persistNewNote,
    taxonomyError,
  } = useWorkspace();
  // Set while the first sync downloads the notes.
  const initialSync =
    engine && sync.initial && sync.status === 'syncing' ? sync : undefined;
  const onLogin = () => {
    setExpired(false);
    setActionError('');
    void client.invalidateQueries();
    drafts.retry();
    engine?.retry();
  };
  const dismissError = () => setActionError('');
  // Set when a new note could not be saved on this device.
  const retryNote = provisional?.failed
    ? {
        pending: create.isPending,
        retry: () =>
          persistNewNote(
            provisional.input,
            provisional.scope,
            provisional.note.tagIds[0],
          ),
      }
    : undefined;
  return (
    <>
      {initialSync && (
        <div className="initial-sync" role="status">
          <label>
            Downloading notes{' '}
            <progress
              max={initialSync.total || 1}
              value={
                initialSync.total === undefined
                  ? undefined
                  : Math.min(initialSync.rows, initialSync.total || 1)
              }
            />
          </label>
        </div>
      )}
      {storageWarning && (
        <p className="notice" role="alert">
          {storageWarning}
        </p>
      )}
      {needsLogin && (
        <div className="notice">
          <p>
            {t(
              'Sign in again to sync. Your local notes and pending changes are kept.',
            )}
          </p>
          <LoginForm onLogin={onLogin} />
        </div>
      )}
      {actionError && (
        <div role="alert" className="notice">
          {actionError} <button onClick={dismissError}>{t('Dismiss')}</button>
        </div>
      )}
      {retryNote && (
        <div className="notice" role="status">
          {t(
            'Could not create the new note on this device. Keep this window open to retry.',
          )}
          <button disabled={retryNote.pending} onClick={retryNote.retry}>
            {t('Retry note creation')}
          </button>
        </div>
      )}
      {!!taxonomyError && (
        <div role="alert" className="notice">
          {errorText(taxonomyError)}
        </div>
      )}
    </>
  );
};
