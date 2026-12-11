import { liveQuery } from 'dexie';
import { apiFetch } from '../../data/api.js';
import {
  cacheAttachment,
  detachBlob,
  isPreviewable,
  MAX_CACHED_ATTACHMENT_BYTES,
  MAX_IMAGE_PREVIEW_BYTES,
  MAX_UPLOAD_BYTES,
  oversizedFilesMessage,
  readCachedAttachment,
  reconcileImageCache,
  type AttachmentDatabase,
  type AttachmentItem,
  type PendingAttachment,
} from './storage.js';
import { downscaleImage } from './preview/preview-image.js';
import { uploadProgress, type UploadProgressStore } from './upload/progress.js';
import {
  attachmentHref,
  attachmentHttpError,
  httpStatus,
  startUpload,
  terminateUpload,
  type UploadAttempt,
} from './transport.js';
import { t } from '../../shared/i18n/i18n.js';
import { apiError } from '../../data/repository.js';
import { clearUpload, setUpload } from './upload/progress.js';

// Saving goes through memory; uploads are capped at the same size.
const MAX_SAVED_DOWNLOAD_BYTES = MAX_UPLOAD_BYTES;

interface AttachmentOptions {
  db: AttachmentDatabase;
  noteOnServer(id: string): Promise<boolean>;
  onUnauthorized?(): void;
  onUploaded(): void;
  onQueueChanged?(): void;
  onError?(error: unknown): void;
  upload?: typeof startUpload;
  terminate?: typeof terminateUpload;
  progress?: UploadProgressStore;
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
  readonly progress: UploadProgressStore;

  constructor(private readonly options: AttachmentOptions) {
    this.db = options.db;
    this.progress = options.progress ?? uploadProgress;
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
    const oversized = oversizedFilesMessage(files);
    if (oversized) throw new Error(oversized);
    const now = Date.now();
    const pending = files.map((file): PendingAttachment => {
      if (
        this.maxUploadBytes !== undefined &&
        file.size > this.maxUploadBytes
      ) {
        throw new Error(
          t('{name} exceeds the server limit of {limit}.', {
            name: file.name,
            limit: formatBytes(this.maxUploadBytes),
          }),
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
    clearUpload(this.progress, id);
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
    clearUpload(this.progress, id);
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
    return apiError(401, t('Sign in again to sync attachments.'));
  }

  private async readConfig(signal: AbortSignal) {
    const response = await apiFetch('/attachments/config', {
      credentials: 'same-origin',
      signal,
    });
    if (!response.ok) throw attachmentHttpError(response.status);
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
      if (row.state !== 'queued' || !row.blob) continue;
      if (!(await this.options.noteOnServer(row.noteId))) {
        setUpload(this.progress, row.id, {
          status: 'wait',
          name: row.originalName,
          sent: row.acceptedBytes,
          size: row.size,
          startedAt: row.createdAt,
        });
        continue;
      }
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
        throw attachmentHttpError(413);
      }
      const report = (status: 'uploading' | 'retry', sent?: number) =>
        setUpload(this.progress, row.id, {
          status,
          name: row.originalName,
          sent,
          size: row.size,
          startedAt: row.createdAt,
        });
      report('uploading', accepted);
      attempt = (this.options.upload ?? startUpload)(
        { ...row, blob },
        {
          progress: (sent) => {
            if (!cancelled) report('uploading', sent);
          },
          retrying: () => {
            if (!cancelled) report('retry');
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
        },
      );
      await attempt.result;
      await this.mutate(row.id, (current) =>
        current.state !== 'cancelled'
          ? { state: 'uploaded', blob: undefined, acceptedBytes: row.size }
          : undefined,
      );
      if (!cancelled) {
        setUpload(this.progress, row.id, { status: 'done', sent: row.size });
        await this.keepPreview(row, blob);
      }
      this.options.onUploaded();
    } catch (error) {
      const status = httpStatus(error);
      if (status === 401) throw this.unauthorized();
      else if (!cancelled) {
        const code = status ? ` (HTTP ${status})` : '';
        const message =
          status === 413
            ? t('This file exceeds the server upload limit.')
            : `${t('Upload failed')}${code}.`;
        await this.mutate(row.id, (current) =>
          current.state === 'queued'
            ? { state: 'failed', error: message }
            : undefined,
        );
        setUpload(this.progress, row.id, { status: 'err' });
      }
    } finally {
      watcher.unsubscribe();
      await stopping;
      await progressWrites;
      this.active = undefined;
      if (cancelled) clearUpload(this.progress, row.id);
    }
  }

  async preview(
    item: AttachmentItem,
    signal: AbortSignal,
  ): Promise<Blob | undefined> {
    if (!isPreviewable(item) || item.size > MAX_IMAGE_PREVIEW_BYTES) return;
    // An image not uploaded yet (or never, without a server) only exists as
    // its pending local blob; use it before the cache or the network.
    const pending = await this.db.pendingAttachments
      .get(item.id)
      .catch(() => undefined);
    signal.throwIfAborted();
    // The pending row is saved again as the upload progresses, which in
    // Safari breaks a blob read from it; show an in-memory copy.
    if (pending?.blob) return detachBlob(pending.blob);
    if (item.size <= MAX_CACHED_ATTACHMENT_BYTES)
      return this.openSmallAttachment(item, signal, true);
    // Photos are usually larger than the cache allows: show and keep a
    // downscaled copy, so they load once and then work offline.
    const cached = await readCachedAttachment(this.db, item, true).catch(
      () => undefined,
    );
    signal.throwIfAborted();
    if (cached && isPreviewable({ ...item, mime: cached.type })) return cached;
    const blob = await this.download(
      item,
      signal,
      MAX_IMAGE_PREVIEW_BYTES,
      (mime) => isPreviewable({ ...item, mime }),
    );
    if (!blob) return;
    const small = await downscaleImage(blob).catch(() => undefined);
    signal.throwIfAborted();
    if (!small) return blob;
    void cacheAttachment(this.db, item, small, true).catch(() => undefined);
    return small;
  }

  /** Keeps a just-uploaded image locally so it shows without a download. */
  private async keepPreview(item: AttachmentItem, blob: Blob) {
    if (!isPreviewable(item) || item.size > MAX_IMAGE_PREVIEW_BYTES) return;
    try {
      if (blob.size <= MAX_CACHED_ATTACHMENT_BYTES)
        await cacheAttachment(this.db, item, blob);
      else {
        const small = await downscaleImage(blob);
        if (small) await cacheAttachment(this.db, item, small, true);
      }
    } catch {
      /* The image is downloaded when shown instead. */
    }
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
    const blob = await this.download(
      item,
      signal,
      MAX_CACHED_ATTACHMENT_BYTES,
      accepts,
    );
    if (blob) void cacheAttachment(this.db, item, blob).catch(() => undefined);
    return blob;
  }

  /**
   * The whole file for saving, any size: the local copy when there is one,
   * otherwise streamed from the server with progress.
   */
  async downloadFile(
    item: AttachmentItem,
    signal: AbortSignal,
    onProgress?: (fraction: number) => void,
  ): Promise<Blob | undefined> {
    if (item.size <= MAX_CACHED_ATTACHMENT_BYTES) {
      const cached = await readCachedAttachment(this.db, item).catch(
        () => undefined,
      );
      signal.throwIfAborted();
      if (cached) return cached;
    }
    const pending = await this.db.pendingAttachments
      .get(item.id)
      .catch(() => undefined);
    signal.throwIfAborted();
    if (pending?.blob) return pending.blob;
    const blob = await this.download(
      item,
      signal,
      MAX_SAVED_DOWNLOAD_BYTES,
      () => true,
      onProgress,
    );
    if (blob && blob.size <= MAX_CACHED_ATTACHMENT_BYTES)
      void cacheAttachment(this.db, item, blob).catch(() => undefined);
    return blob;
  }

  private async download(
    item: AttachmentItem,
    signal: AbortSignal,
    limit: number,
    accepts: (mime: string) => boolean,
    onProgress?: (fraction: number) => void,
  ): Promise<Blob | undefined> {
    const url = attachmentHref(item.id);
    if (!url) return;
    const response = await apiFetch(url, {
      credentials: 'same-origin',
      signal,
    });
    if (response.status === 401) this.unauthorized();
    if (!response.ok || !response.body)
      throw new Error(
        t('Could not download {name} ({status}).', {
          name: item.originalName,
          status: response.status,
        }),
      );
    const mime = response.headers.get('Content-Type')?.split(';')[0] ?? '';
    const length =
      Number(response.headers.get('Content-Length')) || item.size || 0;
    const reader = response.body.getReader();
    try {
      if (!accepts(mime)) return;
      const parts: BlobPart[] = [];
      let total = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > limit)
          throw new Error(
            `${item.originalName} exceeds the local attachment size limit.`,
          );
        parts.push(new Uint8Array(value));
        if (onProgress && length > 0) onProgress(total / length);
      }
      return new Blob(parts, { type: mime });
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
}

export const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
};
