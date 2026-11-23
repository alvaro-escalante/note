import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app.js';
import { RepositoryProvider } from './data/context.js';
import { LocalRepository } from './data/localRepository.js';
import { configureContentWorker } from './data/localContent.js';
import { desktop, desktopAuth } from './desktop.js';
import './styles.css';
import './mac-shell.css';

configureContentWorker(
  () =>
    new Worker(new URL('./data/content.worker.ts', import.meta.url), {
      type: 'module',
    }),
);

if (desktop && navigator.platform.startsWith('Mac'))
  document.documentElement.classList.add('mac-shell');

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 5000, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});
const root = createRoot(document.getElementById('root')!);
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
        {error instanceof Error ? error.message : 'Could not open notex.'}
      </p>
      <button onClick={() => window.location.reload()}>Retry</button>
    </main>,
  ),
);
