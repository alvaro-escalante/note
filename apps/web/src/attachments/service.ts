import { liveQuery } from 'dexie';
import { ApiError } from '../data/repository.js';
import {
  cacheAttachment,
  isPreviewable,
  MAX_CACHED_ATTACHMENT_BYTES,
  readCachedAttachment,
  reconcileImageCache,
  type AttachmentDatabase,
  type AttachmentItem,
  type PendingAttachment,
} from './storage.js';
import {
  attachmentHref,
  AttachmentHttpError,
  httpStatus,
  startUpload,
  terminateUpload,
  type UploadAttempt,
} from './transport.js';
import { clearUploadProgress, setUploadProgress } from './progress-store.js';

interface AttachmentOptions {
  db: AttachmentDatabase;
  noteOnServer(id: string): Promise<boolean>;
  onUnauthorized?(): void;
  onUploaded(): void;
  onQueueChanged?(): void;
  onError?(error: unknown): void;
  upload?: typeof startUpload;
  terminate?: typeof terminateUpload;
}

export interface AttachmentEntry {
  item: AttachmentItem;
  pending?: PendingAttachment;
  available: boolean;
}

export class AttachmentService {
  readonly db: AttachmentDatabase;
  private work?: Promise<void>;
  private active?: { id: string; abort: () => void };
  private maxUploadBytes?: number;
  private configRequested = false;
  private listeners = new Set<() => void>();
  private current?: { id: string; sent: number };

  constructor(private readonly options: AttachmentOptions) {
    this.db = options.db;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  progress = () => this.current;

  private report(current?: { id: string; sent: number }) {
    this.current = current;
    for (const listener of this.listeners) listener();
  }

  // The caller must hold the sync leadership lease until this promise settles.
  drain = (signal: AbortSignal): Promise<void> => {
    if (this.work) return this.work;
    const abort = () => this.active?.abort();
    signal.addEventListener('abort', abort, { once: true });
    this.work = this.run(signal).finally(() => {
      signal.removeEventListener('abort', abort);
      this.work = undefined;
    });
    return this.work;
  };

  observe(noteId?: string) {
    return liveQuery(async (): Promise<AttachmentEntry[]> => {
      const { attachments, pendingAttachments } = this.db;
      const [confirmed, pending] = await Promise.all([
        noteId
          ? attachments.where({ noteId }).toArray()
          : attachments.toArray(),
        noteId
          ? pendingAttachments.where({ noteId }).toArray()
          : pendingAttachments.toArray(),
      ]);
      const items = new Map<string, AttachmentEntry>();
      for (const row of pending) {
        items.set(row.id, {
          item: row,
          pending: row,
          available: row.state === 'uploaded',
        });
      }
      for (const row of confirmed) {
        if (row.deletedAt) items.delete(row.id);
        else items.set(row.id, { item: row, available: true });
      }
      return [...items.values()].sort((a, b) =>
        a.item.originalName.localeCompare(b.item.originalName),
      );
    });
  }

  async enqueue(
    noteId: string,
    files: readonly File[],
  ): Promise<AttachmentItem[]> {
    const now = Date.now();
    const pending = files.map((file): PendingAttachment => {
      if (
        this.maxUploadBytes !== undefined &&
        file.size > this.maxUploadBytes
      ) {
        throw new Error(
          `${file.name} exceeds the server's ${formatBytes(this.maxUploadBytes)} limit.`,
        );
      }
      return {
        id: crypto.randomUUID(),
        noteId,
        originalName: file.name || 'Attachment',
        mime: file.type || 'application/octet-stream',
        size: file.size,
        blob: file,
        createdAt: now,
        state: 'queued',
        acceptedBytes: 0,
      };
    });
    await this.db.transaction('rw', this.db.pendingAttachments, () =>
      this.db.pendingAttachments.bulkAdd(pending),
    );
    this.options.onQueueChanged?.();
    return pending.map(({ id, originalName, mime, size }) => ({
      id,
      noteId,
      originalName,
      mime,
      size,
    }));
  }

  async pause(id: string) {
    await this.mutate(id, (row) =>
      row.state === 'queued' ? { state: 'paused' } : undefined,
    );
    if (this.active?.id === id) this.active.abort();
  }

  async resume(id: string) {
    await this.mutate(id, (row) =>
      row.blob && (row.state === 'paused' || row.state === 'failed')
        ? { state: 'queued', error: undefined }
        : undefined,
    );
    this.options.onQueueChanged?.();
  }

  async cancel(id: string) {
    await this.mutate(id, (row) =>
      row.blob
        ? {
            state: 'cancelled',
            blob: undefined,
            terminate: true,
            error: undefined,
          }
        : undefined,
    );
    if (this.active?.id === id) this.active.abort();
    clearUploadProgress(id);
    this.options.onQueueChanged?.();
  }

  private async mutate(
    id: string,
    update: (row: PendingAttachment) => Partial<PendingAttachment> | undefined,
  ) {
    const table = this.db.pendingAttachments;
    await this.db.transaction('rw', table, async () => {
      const row = await table.get(id);
      const changes = row && update(row);
      if (changes) await table.update(id, changes);
    });
  }

  private unauthorized() {
    this.options.onUnauthorized?.();
    return new ApiError(401, 'Sign in again to sync attachments.');
  }

  private async readConfig(signal: AbortSignal) {
    const response = await fetch('/attachments/config', {
      credentials: 'same-origin',
      signal,
    });
    if (!response.ok) throw new AttachmentHttpError(response.status);
    const { maxUploadBytes } = (await response.json()) as {
      maxUploadBytes?: unknown;
    };
    if (
      typeof maxUploadBytes === 'number' &&
      Number.isSafeInteger(maxUploadBytes) &&
      maxUploadBytes >= 0
    ) {
      this.maxUploadBytes = maxUploadBytes;
    }
  }

  private async run(signal: AbortSignal) {
    if (signal.aborted) return;
    await reconcileImageCache(this.db).catch(() => undefined);
    const rows = (await this.db.pendingAttachments.toArray()).sort(
      (a, b) => a.createdAt - b.createdAt,
    );
    for (const row of rows) {
      if (signal.aborted) break;
      if (
        row.state === 'uploaded' ||
        (row.state === 'cancelled' && !row.terminate)
      ) {
        if (await this.db.attachments.get(row.id))
          await this.db.pendingAttachments.delete(row.id);
        continue;
      }
      if (row.terminate) {
        await this.terminate(row.id);
        continue;
      }
      if (
        row.state !== 'queued' ||
        !row.blob ||
        !(await this.options.noteOnServer(row.noteId))
      )
        continue;
      if (signal.aborted) break;
      const fresh = await this.db.pendingAttachments.get(row.id);
      if (!signal.aborted && fresh?.state === 'queued' && fresh.blob) {
        await this.upload(fresh, fresh.blob);
      }
    }
  }

  private async terminate(id: string) {
    const abort = new AbortController();
    this.active = { id, abort: () => abort.abort() };
    try {
      await (this.options.terminate ?? terminateUpload)(id, abort.signal);
      await this.mutate(id, () => ({ terminate: false }));
    } catch (error) {
      if (httpStatus(error) === 401) throw this.unauthorized();
      else if (!abort.signal.aborted) this.options.onError?.(error);
    } finally {
      this.active = undefined;
    }
  }

  private async upload(row: PendingAttachment, blob: Blob) {
    let attempt: UploadAttempt | undefined;
    let stopping: Promise<void> | undefined;
    let cancelled = false;
    const configAbort = new AbortController();
    const stop = () => {
      cancelled = true;
      configAbort.abort();
      if (attempt)
        stopping ??= attempt
          .stop()
          .catch((error: unknown) => this.options.onError?.(error));
    };
    this.active = { id: row.id, abort: stop };
    // Observe other tabs' pause, cancel and tombstone updates during the transfer.
    const watcher = liveQuery(() =>
      this.db.pendingAttachments.get(row.id),
    ).subscribe({
      next: (current) => {
        if (current?.state !== 'queued') stop();
      },
      error: stop,
    });
    let accepted = row.acceptedBytes;
    let progressWrites = Promise.resolve();
    try {
      if (!this.configRequested) {
        this.configRequested = true;
        const timer = setTimeout(() => configAbort.abort(), 5000);
        try {
          await this.readConfig(configAbort.signal);
        } catch (error) {
          if (httpStatus(error) === 401) throw error;
          this.configRequested = false;
        } finally {
          clearTimeout(timer);
        }
      }
      if (cancelled) return;
      if (this.maxUploadBytes !== undefined && row.size > this.maxUploadBytes) {
        throw new AttachmentHttpError(413);
      }
      this.report({ id: row.id, sent: accepted });
      setUploadProgress({
        id: row.id,
        name: row.originalName,
        state: 'uploading',
        loaded: accepted,
        total: row.size,
        startedAt: Date.now(),
      });
      attempt = (this.options.upload ?? startUpload)(
        { ...row, blob },
        {
          progress: (sent) => {
            if (cancelled) return;
            this.report({ id: row.id, sent });
            setUploadProgress({
              id: row.id,
              name: row.originalName,
              state: 'uploading',
              loaded: sent,
              total: row.size,
              startedAt: Date.now(),
            });
          },
          accepted: (bytes) => {
            if (
              cancelled ||
              bytes === accepted ||
              bytes < 0 ||
              bytes > row.size
            )
              return;
            accepted = bytes;
            progressWrites = progressWrites
              .then(() =>
                this.mutate(row.id, (current) =>
                  current.state === 'queued'
                    ? { acceptedBytes: bytes }
                    : undefined,
                ),
              )
              .catch((error: unknown) => this.options.onError?.(error));
          },
          retrying: () => {
            if (cancelled) return;
            setUploadProgress({
              id: row.id,
              name: row.originalName,
              state: 'retrying',
              loaded: accepted,
              total: row.size,
              startedAt: Date.now(),
            });
          },
        },
      );
      await attempt.result;
      await this.mutate(row.id, (current) =>
        current.state !== 'cancelled'
          ? { state: 'uploaded', blob: undefined, acceptedBytes: row.size }
          : undefined,
      );
      setUploadProgress({
        id: row.id,
        name: row.originalName,
        state: 'done',
        loaded: row.size,
        total: row.size,
        startedAt: Date.now(),
      });
      setTimeout(() => clearUploadProgress(row.id), 1200);
      this.options.onUploaded();
    } catch (error) {
      const status = httpStatus(error);
      if (status === 401) throw this.unauthorized();
      else if (!cancelled) {
        const message =
          status === 413
            ? 'This file exceeds the server upload limit.'
            : `Upload failed${status ? ` (HTTP ${status})` : ''}.`;
        await this.mutate(row.id, (current) =>
          current.state === 'queued'
            ? { state: 'failed', error: message }
            : undefined,
        );
        setUploadProgress({
          id: row.id,
          name: row.originalName,
          state: 'error',
          loaded: accepted,
          total: row.size,
          startedAt: Date.now(),
        });
      }
    } finally {
      watcher.unsubscribe();
      await stopping;
      await progressWrites;
      this.active = undefined;
      this.report();
    }
  }

  async preview(
    item: AttachmentItem,
    signal: AbortSignal,
  ): Promise<Blob | undefined> {
    if (!isPreviewable(item)) return;
    return this.openSmallAttachment(item, signal, true);
  }

  async openSmallAttachment(
    item: AttachmentItem,
    signal: AbortSignal,
    preview = false,
  ): Promise<Blob | undefined> {
    if (item.size > MAX_CACHED_ATTACHMENT_BYTES) return;
    const accepts = (mime: string) =>
      !preview || isPreviewable({ ...item, mime });
    const cached = await readCachedAttachment(this.db, item).catch(
      () => undefined,
    );
    signal.throwIfAborted();
    if (cached && accepts(cached.type)) return cached;
    const url = attachmentHref(item.id);
    if (!url) return;
    const response = await fetch(url, { credentials: 'same-origin', signal });
    if (response.status === 401) this.unauthorized();
    if (!response.ok || !response.body)
      throw new Error(
        `Could not download ${item.originalName} (${response.status}).`,
      );
    const mime = response.headers.get('Content-Type')?.split(';')[0] ?? '';
    const reader = response.body.getReader();
    try {
      if (!accepts(mime)) return;
      const parts: BlobPart[] = [];
      let total = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_CACHED_ATTACHMENT_BYTES)
          throw new Error(
            `${item.originalName} exceeds the local attachment size limit.`,
          );
        parts.push(new Uint8Array(value));
      }
      const blob = new Blob(parts, { type: mime });
      void cacheAttachment(this.db, item, blob).catch(() => undefined);
      return blob;
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}
