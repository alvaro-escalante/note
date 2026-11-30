import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import branding from '../../desktop/src/branding.json' with { type: 'json' };
import { applyAccents } from './accent.js';
import { App, WorkspaceSkeleton } from './app.js';
import { RepositoryProvider } from './data/context.js';
import { LocalRepository } from './data/localRepository.js';
import { configureContentWorker } from './data/localContent.js';
import { configureSearchWorker } from './data/search-client.js';
import { desktop, desktopAuth } from './desktop.js';
import { applyNoteFont, readNoteFont } from './note-font.js';
import { revealScrollbarsWhileScrolling } from './scrollbars.js';
import './styles.css';
import './mac-shell.css';

configureContentWorker(
  () =>
    new Worker(new URL('./data/content.worker.ts', import.meta.url), {
      type: 'module',
    }),
);
configureSearchWorker(
  () =>
    new Worker(new URL('./data/search.worker.ts', import.meta.url), {
      type: 'module',
    }),
);

revealScrollbarsWhileScrolling();
applyAccents();
applyNoteFont(readNoteFont());

if (desktop && navigator.platform.startsWith('Mac'))
  document.documentElement.classList.add('mac-shell');

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 5000, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});
const root = createRoot(document.getElementById('root')!);
root.render(<WorkspaceSkeleton />);
if (!desktop && import.meta.env.PROD && 'serviceWorker' in navigator) {
  const register = () => {
    void navigator.serviceWorker
      .register('/sw.js')
      .catch((error: unknown) =>
        console.warn('Could not enable the offline web shell.', error),
      );
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
async function mount() {
  const repository =
    desktop && desktopAuth
      ? new LocalRepository(
          desktopAuth,
          `notex-desktop:${(await desktop.settings()).apiOrigin}`,
          true,
        )
      : new LocalRepository();
  root.render(
    <QueryClientProvider client={client}>
      <RepositoryProvider repository={repository}>
        <BrowserRouter>
          <App local={repository} />
        </BrowserRouter>
      </RepositoryProvider>
    </QueryClientProvider>,
  );
}
void mount().catch((error: unknown) =>
  root.render(
    <main className="login">
      <p role="alert">
        {error instanceof Error
          ? error.message
          : `Could not open ${branding.APP_NAME}.`}
      </p>
      <button onClick={() => window.location.reload()}>Retry</button>
    </main>,
  ),
);
