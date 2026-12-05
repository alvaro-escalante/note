import { Check, TriangleAlert, X } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { desktop } from '../desktop.js';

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

export function dismissDownload(id: number) {
  if (!toasts.some((toast) => toast.id === id && !toast.leaving)) return;
  patch(id, { leaving: true });
  setTimeout(() => {
    toasts = toasts.filter((toast) => toast.id !== id);
    emit();
  }, LEAVE_MS);
}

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
export async function trackDownload<T extends string | undefined | void>(
  name: string,
  task: (progress: (fraction: number) => void) => Promise<T>,
): Promise<T> {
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
    patch(id, {
      state: 'error',
      error: !navigator.onLine
        ? "Can't download while offline."
        : error instanceof Error
          ? error.message
          : 'Download failed.',
    });
    setTimeout(() => dismissDownload(id), ERROR_MS);
    throw error;
  }
}

export function DownloadToasts() {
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
          <span className="download-toast-icon" aria-hidden="true">
            {toast.state === 'done' ? (
              <Check size={16} />
            ) : toast.state === 'error' ? (
              <TriangleAlert size={16} />
            ) : (
              <span className="download-toast-spinner" />
            )}
          </span>
          <span className="download-toast-body">
            <span className="download-toast-name" title={toast.name}>
              {toast.name}
            </span>
            <span className="download-toast-detail">
              {toast.state === 'running'
                ? toast.progress === undefined
                  ? 'Preparing download…'
                  : `Downloading… ${Math.round(toast.progress * 100)}%`
                : toast.state === 'done'
                  ? toast.path
                    ? 'Saved to Downloads'
                    : 'Download ready'
                  : toast.error}
              {toast.state === 'done' &&
                toast.path &&
                desktop?.showInFolder && (
                  <button
                    type="button"
                    onClick={() => void desktop?.showInFolder?.(toast.path!)}
                  >
                    Show in Finder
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
            aria-label={`Dismiss ${toast.name}`}
            onClick={() => dismissDownload(toast.id)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
