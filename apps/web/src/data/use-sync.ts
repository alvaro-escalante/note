import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createLeader } from './leader.js';
import { SyncEngine, type SyncState, type SyncStore } from './sync-engine.js';
import { syncTransport } from './sync-transport.js';

export interface SyncRuntime extends SyncStore {
  account: string;
  observeChanges(listener: () => void): () => void;
  observeLocalWrites(listener: () => void): () => void;
  pendingCount(): Promise<number>;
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
  'search',
  'backlinks',
  'link-picker',
  'attachments',
]);

export function useSync(
  runtime?: SyncRuntime,
  uploads?: (signal: AbortSignal) => Promise<void>,
) {
  const client = useQueryClient();
  const [storageWarning, setStorageWarning] = useState('');
  const engine = useMemo(
    () =>
      runtime
        ? new SyncEngine(
            runtime,
            syncTransport(runtime.account),
            createLeader(`notex-sync:${runtime.account}`),
            uploads,
          )
        : undefined,
    [runtime, uploads],
  );
  const state = useSyncExternalStore(
    engine?.subscribe ?? noopSubscribe,
    engine?.getSnapshot ?? idleSnapshot,
  );

  useEffect(() => {
    if (!runtime || !engine) return;
    const channel =
      typeof BroadcastChannel === 'function'
        ? new BroadcastChannel('notex-sync-wake')
        : undefined;
    const stop = engine.start();
    const online = () => {
      if (engine.getSnapshot().status !== 'auth') engine.retry();
    };
    const visible = () => {
      if (document.visibilityState === 'visible') engine.wake(0);
    };
    const fromTab = (event: MessageEvent) => {
      if (event.data === 'local-write') engine.localWrite();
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
            'Device storage is nearly full. Sync pending work and free space before adding large attachments.',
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
    window.addEventListener('online', online);
    window.addEventListener('offline', engine.offline);
    window.addEventListener('notex-upload', uploadChanged);
    document.addEventListener('visibilitychange', visible);
    return () => {
      stop();
      unobserve();
      unobserveWrites();
      channel?.close();
      clearInterval(interval);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', engine.offline);
      window.removeEventListener('notex-upload', uploadChanged);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [client, engine, runtime]);
  return { engine, state, storageWarning };
}
