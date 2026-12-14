import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import branding from '../../desktop/src/shared/branding.json' with { type: 'json' };
import { applyAccents } from './features/settings/accent.js';
import { applyTheme, readTheme } from './features/settings/theme.js';
import { App } from './app/app.js';
import { preloadEditor } from './app/lazy-views.js';
import { WorkspaceSkeleton } from './app/workspace-skeleton.js';
import { RepositoryProvider } from './data/context.js';
import { LocalRepository } from './data/localRepository.js';
import { configureContentWorker } from './data/localContent.js';
import { configureSearchWorker } from './data/search-client.js';
import { setApiTarget } from './data/api.js';
import { desktop, desktopAuth } from './platform/desktop.js';
import { applyLanguage } from './shared/i18n/i18n.js';
import {
  applyNoteFont,
  applyNoteSize,
  followScreenSize,
  readNoteFont,
  readNoteSize,
} from './features/settings/note-font.js';
import { usePanes } from './app/panes.js';
import { revealScrollbarsWhileScrolling } from './shared/scrollbars/scrollbars.js';
import './styles/index.css';
import './platform/mac-shell.css';
import './platform/mobile-shell.css';
import { phoneServer } from './platform/phone-server.js';
import { setSystemBarsStyle } from './platform/system-bars.js';
import { t } from './shared/i18n/i18n.js';
import { apiError } from './data/repository.js';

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

applyTheme(readTheme());
applyAccents();
applyNoteFont(readNoteFont());
applyNoteSize(readNoteSize());
followScreenSize();
applyLanguage();

if (desktop && navigator.platform.startsWith('Mac'))
  document.documentElement.classList.add('mac-shell');
const mobile = import.meta.env.MODE === 'mobile';
if (mobile) document.documentElement.classList.add('mobile-shell');
// The phone app keeps the system's overlay scrollbars.
else revealScrollbarsWhileScrolling();

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 5000, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});
const root = createRoot(document.getElementById('root')!);
root.render(<WorkspaceSkeleton />);
if (
  !desktop &&
  !mobile &&
  import.meta.env.PROD &&
  'serviceWorker' in navigator
) {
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
/** Android: back steps out of the note, then the list, like the back button. */
const mobileBack = () => {
  const { mobile, show } = usePanes.getState();
  if (mobile === 'sidebar') return false;
  show(mobile === 'editor' ? 'list' : 'sidebar');
  return true;
};

const mount = async () => {
  // Startup reopens the last viewed note: fetch the editor in parallel.
  void preloadEditor().catch(() => undefined);
  const native = mobile
    ? await (
        await import('../../mobile/src/bridge.js')
      ).startMobile({
        origin: phoneServer(),
        setApiTarget,
        unauthorized: (message) => apiError(401, message),
        back: mobileBack,
      })
    : undefined;
  if (native) setSystemBarsStyle(native.systemBars);
  let repository: LocalRepository;
  if (native)
    repository = new LocalRepository(native.auth, native.database, true);
  else if (desktop && desktopAuth)
    repository = new LocalRepository(
      desktopAuth,
      `notex-desktop:${(await desktop.settings()).apiOrigin}`,
      true,
    );
  else repository = new LocalRepository();
  root.render(
    <QueryClientProvider client={client}>
      <RepositoryProvider repository={repository}>
        <BrowserRouter>
          <App local={repository} />
        </BrowserRouter>
      </RepositoryProvider>
    </QueryClientProvider>,
  );
};
void mount().catch((error: unknown) =>
  root.render(
    <main className="login">
      <p role="alert">
        {error instanceof Error
          ? error.message
          : t('Could not open {app}.', { app: branding.APP_NAME })}
      </p>
      <button onClick={() => window.location.reload()}>{t('Retry')}</button>
    </main>,
  ),
);
