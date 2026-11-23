// A small, throttled store for per-attachment upload progress.
//
// This is intentionally separate from the Dexie-backed `service.ts` queue:
// progress ticks can arrive many times per second from the transport layer,
// but nothing in the editor or note list should ever re-render that often.
// Consumers subscribe per-attachment id (the attachment node view) or to the
// aggregate snapshot (the footer indicator); updates to either are throttled
// so they never cause editor transactions or document re-renders.

export type UploadRingState =
  | 'waiting'
  | 'uploading'
  | 'retrying'
  | 'error'
  | 'done';

export interface UploadProgress {
  id: string;
  name: string;
  state: UploadRingState;
  loaded: number;
  total: number;
  startedAt: number;
}

type Listener = (progress: UploadProgress | undefined) => void;
type AggregateListener = (snapshot: AggregateProgress) => void;

export interface AggregateProgress {
  active: number;
  /** Average percent across all active uploads, 0-100. */
  percent: number;
  items: UploadProgress[];
}

const THROTTLE_MS = 150;

const items = new Map<string, UploadProgress>();
const listeners = new Map<string, Set<Listener>>();
const aggregateListeners = new Set<AggregateListener>();

let pendingFlush: ReturnType<typeof setTimeout> | undefined;
const dirty = new Set<string>();
let aggregateDirty = false;

function scheduleFlush() {
  if (pendingFlush) return;
  pendingFlush = setTimeout(() => {
    pendingFlush = undefined;
    const ids = Array.from(dirty);
    dirty.clear();
    for (const id of ids) {
      const subs = listeners.get(id);
      if (!subs || subs.size === 0) continue;
      const value = items.get(id);
      for (const listener of subs) listener(value);
    }
    if (aggregateDirty) {
      aggregateDirty = false;
      const snapshot = getAggregateSnapshot();
      for (const listener of aggregateListeners) listener(snapshot);
    }
  }, THROTTLE_MS);
}

function markDirty(id: string) {
  dirty.add(id);
  aggregateDirty = true;
  scheduleFlush();
}

export function setUploadProgress(progress: UploadProgress): void {
  items.set(progress.id, progress);
  markDirty(progress.id);
}

export function clearUploadProgress(id: string): void {
  if (!items.delete(id)) return;
  markDirty(id);
}

export function getUploadProgress(id: string): UploadProgress | undefined {
  return items.get(id);
}

export function subscribeUploadProgress(
  id: string,
  listener: Listener,
): () => void {
  let subs = listeners.get(id);
  if (!subs) {
    subs = new Set();
    listeners.set(id, subs);
  }
  subs.add(listener);
  return () => {
    subs?.delete(listener);
    if (subs && subs.size === 0) listeners.delete(id);
  };
}

export function getAggregateSnapshot(): AggregateProgress {
  const active = Array.from(items.values()).filter(
    (item) => item.state !== 'done' && item.state !== 'error',
  );
  const percent = active.length
    ? Math.round(
        (active.reduce(
          (sum, item) => sum + (item.total ? item.loaded / item.total : 0),
          0,
        ) /
          active.length) *
          100,
      )
    : 0;
  return { active: active.length, percent, items: active };
}

export function subscribeAggregateUploadProgress(
  listener: AggregateListener,
): () => void {
  aggregateListeners.add(listener);
  return () => {
    aggregateListeners.delete(listener);
  };
}
