import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { DownloadToasts } from '../features/downloads/toast.js';
import type { LocalRepository } from '../data/localRepository.js';
import { t } from '../shared/i18n/i18n.js';
import { useRepository } from '../data/hooks/use-repository.js';
import { LoginForm } from '../features/auth/login-form.js';
import { WorkspaceSkeleton } from './workspace-skeleton.js';
import { errorText, unauthorized } from '../shared/errors.js';
import { Workspace } from './workspace.js';
import { LocalWorkspace } from './local-workspace.js';

export const App = ({ local }: { local?: LocalRepository } = {}) => {
  const repo = useRepository();
  const client = useQueryClient();
  const session = useQuery({
    queryKey: ['session'],
    queryFn: () => repo.me(),
    staleTime: Infinity,
    retry: (count, error) => !unauthorized(error) && count < 2,
  });
  useEffect(
    () =>
      local?.observeSession(() => {
        void client.invalidateQueries({ queryKey: ['session'], exact: true });
      }),
    [local, client],
  );
  if ((!session.data || local) && unauthorized(session.error))
    return (
      <LoginForm
        full
        onLogin={(user) => client.setQueryData(['session'], user)}
      />
    );
  if (!session.data && session.isError)
    return (
      <main className="login">
        <p role="alert">{errorText(session.error)}</p>
        <button onClick={() => void session.refetch()}>{t('Retry')}</button>
      </main>
    );
  if (!session.data) return <WorkspaceSkeleton />;
  return (
    <>
      <DownloadToasts />
      <Routes>
        <Route
          path="/app/:kind?/:noteId?"
          element={
            local ? (
              <LocalWorkspace
                key={session.data.id}
                local={local}
                account={session.data.id}
              />
            ) : (
              <Workspace key={session.data.id} account={session.data.id} />
            )
          }
        />
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Routes>
    </>
  );
};
