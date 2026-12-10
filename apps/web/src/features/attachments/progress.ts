import { useEffect, useState, useSyncExternalStore } from 'react';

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
export class UploadProgressStore {
  private entries = new Map<string, UploadProgress>();
  private pending = new Map<string, UploadProgress>();
  private byId = new Map<string, Set<Listener>>();
  private all = new Set<Listener>();
  private timer?: ReturnType<typeof setTimeout>;
  private lastFlush = 0;
  private snapshot: UploadProgress[] = [];
  private removals = new Map<string, ReturnType<typeof setTimeout>>();

  get = (id: string) => this.entries.get(id);
  list = () => this.snapshot;

  subscribe = (id: string, listener: Listener) => {
    let set = this.byId.get(id);
    if (!set) this.byId.set(id, (set = new Set()));
    set.add(listener);
    return () => {
      set.delete(listener);
      if (!set.size) this.byId.delete(id);
    };
  };

  subscribeAll = (listener: Listener) => {
    this.all.add(listener);
    return () => this.all.delete(listener);
  };

  set(
    id: string,
    update: Partial<Omit<UploadProgress, 'id'>> & { status: UploadStatus },
  ) {
    const previous = this.pending.get(id) ?? this.entries.get(id);
    const next: UploadProgress = {
      id,
      name: update.name ?? previous?.name ?? '',
      status: update.status,
      sent: update.sent ?? previous?.sent ?? 0,
      size: update.size ?? previous?.size ?? 0,
      startedAt: previous?.startedAt ?? update.startedAt ?? Date.now(),
    };
    const removal = this.removals.get(id);
    if (removal) clearTimeout(removal);
    this.removals.delete(id);
    this.pending.set(id, next);
    // Byte ticks are coalesced; state changes are shown at once.
    if (previous?.status !== next.status) this.flush();
    else this.schedule();
    if (next.status === 'done') {
      this.removals.set(
        id,
        setTimeout(() => this.clear(id), DONE_LINGER_MS),
      );
    }
  }

  clear(id: string) {
    const removal = this.removals.get(id);
    if (removal) clearTimeout(removal);
    this.removals.delete(id);
    this.pending.delete(id);
    if (!this.entries.delete(id)) return;
    this.publish([id]);
  }

  private schedule() {
    if (this.timer) return;
    const wait = Math.max(
      0,
      PROGRESS_INTERVAL_MS - (Date.now() - this.lastFlush),
    );
    this.timer = setTimeout(() => this.flush(), wait);
  }

  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.lastFlush = Date.now();
    if (!this.pending.size) return;
    const ids = [...this.pending.keys()];
    for (const [id, entry] of this.pending) this.entries.set(id, entry);
    this.pending.clear();
    this.publish(ids);
  }

  private publish(ids: string[]) {
    this.snapshot = [...this.entries.values()];
    for (const id of ids)
      for (const listener of this.byId.get(id) ?? []) listener();
    for (const listener of this.all) listener();
  }
}

export const uploadProgress = new UploadProgressStore();

export function useUploadProgress(
  id: string,
  store: UploadProgressStore = uploadProgress,
) {
  return useSyncExternalStore(
    (listener) => store.subscribe(id, listener),
    () => store.get(id),
  );
}

export function useUploadList(store: UploadProgressStore = uploadProgress) {
  return useSyncExternalStore(store.subscribeAll, store.list);
}

// The ring is only worth showing for uploads that are not instant.
export function useRingVisible(progress?: UploadProgress) {
  const startedAt = progress?.startedAt;
  const elapsed = () =>
    startedAt !== undefined && Date.now() - startedAt > RING_DELAY_MS;
  const [visible, setVisible] = useState(elapsed);
  useEffect(() => {
    if (startedAt === undefined) return setVisible(false);
    const remaining = RING_DELAY_MS - (Date.now() - startedAt);
    if (remaining < 0) return setVisible(true);
    setVisible(false);
    const timer = setTimeout(() => setVisible(true), remaining + 1);
    return () => clearTimeout(timer);
  }, [startedAt]);
  return visible;
}

export function percent(progress: { sent: number; size: number }) {
  if (!progress.size) return 0;
  return Math.min(100, Math.floor((progress.sent / progress.size) * 100));
}

export function formatMegabytes(bytes: number) {
  return `${Math.round(bytes / 1_000_000)} MB`;
}
