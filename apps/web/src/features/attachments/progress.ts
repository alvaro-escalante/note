export type UploadStatus = 'wait' | 'uploading' | 'retry' | 'err' | 'done';

export interface UploadProgress {
  id: string;
  name: string;
  status: UploadStatus;
  sent: number;
  size: number;
  startedAt: number;
}

export const PROGRESS_INTERVAL_MS = 150;
export const RING_DELAY_MS = 400;
export const DONE_LINGER_MS = 1200;

type Listener = () => void;

// Kept outside React and the editor so progress ticks never touch either.
// A store is plain data; the functions below read and update it.
export type UploadProgressStore = {
  entries: Map<string, UploadProgress>;
  pending: Map<string, UploadProgress>;
  byId: Map<string, Set<Listener>>;
  all: Set<Listener>;
  timer?: ReturnType<typeof setTimeout>;
  lastFlush: number;
  snapshot: UploadProgress[];
  removals: Map<string, ReturnType<typeof setTimeout>>;
};

export const emptyUploadProgress = (): UploadProgressStore => ({
  entries: new Map(),
  pending: new Map(),
  byId: new Map(),
  all: new Set(),
  lastFlush: 0,
  snapshot: [],
  removals: new Map(),
});

export const readUpload = (store: UploadProgressStore, id: string) =>
  store.entries.get(id);

export const listUploads = (store: UploadProgressStore) => store.snapshot;

export const subscribeUpload = (
  store: UploadProgressStore,
  id: string,
  listener: Listener,
) => {
  let set = store.byId.get(id);
  if (!set) store.byId.set(id, (set = new Set()));
  set.add(listener);
  return () => {
    set.delete(listener);
    if (!set.size) store.byId.delete(id);
  };
};

export const subscribeUploads = (
  store: UploadProgressStore,
  listener: Listener,
) => {
  store.all.add(listener);
  return () => store.all.delete(listener);
};

const publish = (store: UploadProgressStore, ids: string[]) => {
  store.snapshot = [...store.entries.values()];
  for (const id of ids)
    for (const listener of store.byId.get(id) ?? []) listener();
  for (const listener of store.all) listener();
};

export const flushUploads = (store: UploadProgressStore) => {
  if (store.timer) clearTimeout(store.timer);
  store.timer = undefined;
  store.lastFlush = Date.now();
  if (!store.pending.size) return;
  const ids = [...store.pending.keys()];
  for (const [id, entry] of store.pending) store.entries.set(id, entry);
  store.pending.clear();
  publish(store, ids);
};

const schedule = (store: UploadProgressStore) => {
  if (store.timer) return;
  const wait = Math.max(
    0,
    PROGRESS_INTERVAL_MS - (Date.now() - store.lastFlush),
  );
  store.timer = setTimeout(() => flushUploads(store), wait);
};

const cancelRemoval = (store: UploadProgressStore, id: string) => {
  const removal = store.removals.get(id);
  if (removal) clearTimeout(removal);
  store.removals.delete(id);
};

export const clearUpload = (store: UploadProgressStore, id: string) => {
  cancelRemoval(store, id);
  store.pending.delete(id);
  if (!store.entries.delete(id)) return;
  publish(store, [id]);
};

export const setUpload = (
  store: UploadProgressStore,
  id: string,
  update: Partial<Omit<UploadProgress, 'id'>> & { status: UploadStatus },
) => {
  const previous = store.pending.get(id) ?? store.entries.get(id);
  const next: UploadProgress = {
    id,
    name: update.name ?? previous?.name ?? '',
    status: update.status,
    sent: update.sent ?? previous?.sent ?? 0,
    size: update.size ?? previous?.size ?? 0,
    startedAt: previous?.startedAt ?? update.startedAt ?? Date.now(),
  };
  cancelRemoval(store, id);
  store.pending.set(id, next);
  // Byte ticks are coalesced; state changes are shown at once.
  if (previous?.status !== next.status) flushUploads(store);
  else schedule(store);
  if (next.status === 'done') {
    store.removals.set(
      id,
      setTimeout(() => clearUpload(store, id), DONE_LINGER_MS),
    );
  }
};

export const uploadProgress = emptyUploadProgress();

export const percent = (progress: { sent: number; size: number }) => {
  if (!progress.size) return 0;
  return Math.min(100, Math.floor((progress.sent / progress.size) * 100));
};

export const formatMegabytes = (bytes: number) => {
  return `${Math.round(bytes / 1_000_000)} MB`;
};
