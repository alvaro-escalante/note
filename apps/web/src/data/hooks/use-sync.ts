import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createLeader } from '../leader.js';
import { SyncEngine, type SyncState, type SyncStore } from '../sync-engine.js';
import { syncTransport } from '../sync-transport.js';
import { backgroundSync } from '../sync-worker.js';
import type { WorkerBinding } from '../sync-worker-contract.js';
import { t } from '../../shared/i18n/i18n.js';

export interface SyncRuntime extends SyncStore {
  account: string;
  workerBinding?: WorkerBinding;
  recoveryPrefix: string;
  observeChanges(listener: () => void): () => void;
  observeLocalWrites(listener: () => void): () => void;
  pendingCount(): Promise<number>;
  pendingNote(id: string): Promise<boolean>;
}

const idle: SyncState = { status: 'synced', initial: false, rows: 0 };
const idleSnapshot = () => idle;
const noopSubscribe = () => () => {};
const localKeys = new Set([
  'sections',
  'folders',
  'tags',
  'smart-folders',
  'settings',
  'notes',
  'note',
  'lists',
  'list',
  'search',
  'link-picker',
  'attachments',
  'backlinks',
  'note-pending',
]);

export const useSync = (
  runtime?: SyncRuntime,
  uploads?: (signal: AbortSignal) => Promise<void>,
  flushDrafts?: () => Promise<void>,
) => {
  const client = useQueryClient();
  const [storageWarning, setStorageWarning] = useState('');
  const background = useMemo(
    () =>
      runtime?.workerBinding && typeof Worker === 'function'
        ? backgroundSync(runtime.workerBinding, runtime)
        : undefined,
    [runtime],
  );
  const engine = useMemo(() => {
    if (!runtime) return;
    const lead = createLeader(`notex-sync:${runtime.account}`);
    return background
      ? new SyncEngine(background.store, background.transport, lead, uploads)
      : new SyncEngine(runtime, syncTransport(runtime.account), lead, uploads);
  }, [runtime, uploads, background]);
  const state = useSyncExternalStore(
    engine?.subscribe ?? noopSubscribe,
    engine?.getSnapshot ?? idleSnapshot,
  );

  useEffect(() => {
    if (!runtime || !engine) return;
    const channel =
      typeof BroadcastChannel === 'function'
        ? new BroadcastChannel(`notex-sync-wake:${runtime.account}`)
        : undefined;
    engine.preparePush = flushDrafts;
    const stop = engine.start();
    let lastBroadcast = -Infinity;
    const edit = (event: Event) => {
      const at = (event as CustomEvent<number>).detail;
      engine.userEdit(at);
      if (at - lastBroadcast >= 250) {
        lastBroadcast = at;
        channel?.postMessage({ editedAt: at });
      }
    };
    const visible = () => {
      if (document.visibilityState === 'visible') engine.wake(0);
    };
    const fromTab = (event: MessageEvent) => {
      if (typeof event.data?.editedAt === 'number')
        engine.userEdit(event.data.editedAt);
      else if (event.data === 'local-write') engine.localWrite();
      else engine.wake();
    };
    const uploadChanged = () => {
      engine.localWrite();
      channel?.postMessage('local-write');
    };
    channel?.addEventListener('message', fromTab);
    const estimate = async () => {
      try {
        const capacity = await navigator.storage?.estimate?.();
        if (capacity?.quota && (capacity.usage ?? 0) >= capacity.quota * 0.8) {
          setStorageWarning(
            t(
              'Device storage is nearly full. Sync pending work and free space before adding large attachments.',
            ),
          );
        } else setStorageWarning('');
      } catch {
        setStorageWarning('Unable to check available device storage.');
      }
    };
    const unobserve = runtime.observeChanges(() => {
      void client.invalidateQueries({
        predicate: (query) => localKeys.has(String(query.queryKey[0])),
      });
    });
    const unobserveWrites = runtime.observeLocalWrites(() => {
      void runtime
        .pendingCount()
        .then((count) => {
          if (!count) return;
          engine.wake();
          channel?.postMessage('pending');
        })
        .catch(() => setStorageWarning('Unable to read the local sync queue.'));
    });
    const interval = setInterval(() => {
      void estimate();
    }, 60000);
    void estimate();
    void navigator.storage?.persist?.().catch(() => {
      setStorageWarning('This browser did not grant persistent storage.');
    });
    window.addEventListener('offline', engine.offline);
    window.addEventListener('notex-edit', edit);
    window.addEventListener('notex-upload', uploadChanged);
    document.addEventListener('visibilitychange', visible);
    return () => {
      stop();
      background?.stop();
      unobserve();
      unobserveWrites();
      channel?.close();
      clearInterval(interval);
      window.removeEventListener('offline', engine.offline);
      window.removeEventListener('notex-edit', edit);
      window.removeEventListener('notex-upload', uploadChanged);
      document.removeEventListener('visibilitychange', visible);
      engine.preparePush = undefined;
    };
  }, [client, engine, runtime, flushDrafts, background]);
  return { engine, state, storageWarning };
};
