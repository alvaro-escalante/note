import { Check, TriangleAlert, X } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { fileTile, FileGlyph } from '../attachments/file-card/file-glyph.js';
import { downloadCancelled } from '../../../../desktop/src/shared/contract.js';
import { desktop } from '../../platform/desktop.js';
import { t } from '../../shared/i18n/i18n.js';

/** The folder a saved file is in, by name: "Downloads", "Desktop". */
export const folderName = (path: string) =>
  path.split('/').slice(-2, -1)[0] || 'Downloads';

// Slack-style download cards, bottom right: name and progress while the file
// is prepared, then a short "Saved" before they fade and slide out right.

export type DownloadToast = {
  id: number;
  name: string;
  /** 0..1, or undefined while the size is unknown. */
  progress?: number;
  state: 'running' | 'done' | 'error';
  path?: string;
  error?: string;
  leaving?: boolean;
};

const DONE_MS = 3_500;
const ERROR_MS = 6_000;
const LEAVE_MS = 280;

let toasts: readonly DownloadToast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const patch = (id: number, change: Partial<DownloadToast>) => {
  toasts = toasts.map((toast) =>
    toast.id === id ? { ...toast, ...change } : toast,
  );
  emit();
};

export const dismissDownload = (id: number) => {
  if (!toasts.some((toast) => toast.id === id && !toast.leaving)) return;
  patch(id, { leaving: true });
  setTimeout(() => {
    toasts = toasts.filter((toast) => toast.id !== id);
    emit();
  }, LEAVE_MS);
};

export const downloadToasts = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get: () => toasts,
};

/**
 * Shows a card for a download. The task reports progress (0..1) when it can
 * and resolves with the saved path on desktop.
 */
const downloadError = (error: unknown) => {
  if (!navigator.onLine) return "Can't download while offline.";
  return error instanceof Error ? error.message : t('Download failed.');
};

/** The line under the file name: progress, where it went, or the error. */
const toastDetail = (toast: DownloadToast) => {
  if (toast.state === 'running')
    return toast.progress === undefined
      ? t('Preparing download…')
      : t('Downloading… {percent}%', {
          percent: Math.round(toast.progress * 100),
        });
  if (toast.state === 'done')
    return toast.path
      ? t('Saved to {folder}', { folder: folderName(toast.path) })
      : t('Download ready');
  return toast.error;
};

const StateBadge = ({ state }: { state: DownloadToast['state'] }) => {
  if (state === 'done') return <Check size={10} strokeWidth={3} />;
  if (state === 'error') return <TriangleAlert size={10} strokeWidth={2.5} />;
  return <span className="download-toast-spinner" />;
};

export const trackDownload = async <T extends string | undefined | void>(
  name: string,
  task: (progress: (fraction: number) => void) => Promise<T>,
): Promise<T> => {
  const id = nextId++;
  toasts = [...toasts, { id, name, state: 'running' }];
  emit();
  let last = 0;
  const progress = (fraction: number) => {
    const next = Math.max(0, Math.min(1, fraction));
    // A repaint per percent is plenty.
    if (next - last < 0.01 && next < 1) return;
    last = next;
    patch(id, { progress: next });
  };
  try {
    const result = await task(progress);
    patch(id, {
      state: 'done',
      progress: 1,
      path: typeof result === 'string' ? result : undefined,
    });
    setTimeout(() => dismissDownload(id), DONE_MS);
    return result;
  } catch (error) {
    // Cancelled in the Mac save panel: nothing went wrong, just go away.
    if (error instanceof Error && error.message.includes(downloadCancelled)) {
      dismissDownload(id);
      throw error;
    }
    patch(id, {
      state: 'error',
      error: downloadError(error),
    });
    setTimeout(() => dismissDownload(id), ERROR_MS);
    throw error;
  }
};

export const DownloadToasts = () => {
  const list = useSyncExternalStore(
    downloadToasts.subscribe,
    downloadToasts.get,
  );
  if (!list.length) return null;
  return (
    <div className="download-toasts" role="status" aria-live="polite">
      {list.map((toast) => (
        <div
          key={toast.id}
          className="download-toast"
          data-state={toast.state}
          data-leaving={toast.leaving ? 'true' : undefined}
        >
          <FileTile name={toast.name} state={toast.state} />
          <span className="download-toast-body">
            <span className="download-toast-name" title={toast.name}>
              {toast.name}
            </span>
            <span className="download-toast-detail">
              {toastDetail(toast)}
              {toast.state === 'done' &&
                toast.path &&
                desktop?.showInFolder && (
                  <button
                    type="button"
                    onClick={() => void desktop?.showInFolder?.(toast.path!)}
                  >
                    {t('Show in Finder')}
                  </button>
                )}
            </span>
            {toast.state !== 'error' && (
              <span
                className="download-toast-bar"
                data-indeterminate={
                  toast.state === 'running' && toast.progress === undefined
                    ? 'true'
                    : undefined
                }
              >
                <span
                  style={{
                    transform: `scaleX(${toast.state === 'done' ? 1 : (toast.progress ?? 0.3)})`,
                  }}
                />
              </span>
            )}
          </span>
          <button
            type="button"
            className="download-toast-close"
            aria-label={t('Dismiss {name}', { name: toast.name })}
            onClick={() => dismissDownload(toast.id)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
};

/** A coloured tile for the file's type, with the state as a corner badge. */
const FileTile = ({
  name,
  state,
}: {
  name: string;
  state: DownloadToast['state'];
}) => {
  const { kind, color } = fileTile(name);
  return (
    <span
      className="download-toast-icon"
      data-kind={kind}
      style={{ background: color }}
      aria-hidden="true"
    >
      <FileGlyph kind={kind} size={18} />
      <span className="download-toast-badge">
        <StateBadge state={state} />
      </span>
    </span>
  );
};
