import type Dexie from 'dexie';
import type { Table } from 'dexie';

export type AttachmentState =
  'queued' | 'paused' | 'failed' | 'cancelled' | 'uploaded';

export interface AttachmentItem {
  id: string;
  noteId: string;
  originalName: string;
  mime: string;
  size: number;
  deletedAt?: string | null;
}

export interface PendingAttachment extends AttachmentItem {
  blob?: Blob;
  createdAt: number;
  state: AttachmentState;
  acceptedBytes: number;
  error?: string;
  terminate?: boolean;
}

export interface CachedAttachmentImage {
  id: string;
  noteId: string;
  size?: number;
  blob?: Blob;
  /** The blob is a downscaled preview, not the original file. */
  preview?: boolean;
  accessedAt: number;
}

export type AttachmentDatabase = Dexie & {
  pendingAttachments: Table<PendingAttachment, string>;
  attachmentImages: Table<CachedAttachmentImage, string>;
  attachments: Table<AttachmentItem, string>;
};

export const MAX_CACHED_ATTACHMENT_BYTES = 2 * 1024 * 1024;
/** Larger images are shown from a downscaled preview, up to this size. */
export const MAX_IMAGE_PREVIEW_BYTES = 50 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

export const oversizedFilesMessage = (files: readonly File[]) => {
  const over = files.filter((file) => file.size > MAX_UPLOAD_BYTES);
  if (over.length === 0) return undefined;
  if (over.length === 1) {
    return `"${over[0]!.name || 'Attachment'}" is over the 500 MB limit and was not uploaded.`;
  }
  return `${over.length} files are over the 500 MB limit and were not uploaded.`;
};
const CACHE_BYTES = 20 * 1024 * 1024;
const CACHE_COUNT = 32;
/** A cached image's last-used time is rewritten at most this often. */
const ACCESS_BUMP_MS = 10 * 60 * 1000;

/**
 * An in-memory copy of a blob. Safari backs a blob read from IndexedDB (or
 * just written to it) by a file it deletes when that record is saved again,
 * so an <img> showing it breaks ("?"). Blobs shown in the UI and blobs stored
 * are therefore never the same object.
 */
export const detachBlob = async (blob: Blob) => {
  return new Blob([await blob.arrayBuffer()], { type: blob.type });
};

export const isPreviewable = (item: AttachmentItem) => {
  return /^image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon)$/i.test(item.mime);
};

const imageCache = (db: AttachmentDatabase) => {
  return globalThis.caches?.open(`notex-attachment-images:${db.name}`);
};

const imageKey = (id: string) =>
  new URL(`/attachments/${encodeURIComponent(id)}`, location.origin).href;

export const reconcileImageCache = async (db: AttachmentDatabase) => {
  const cache = await imageCache(db);
  if (!cache) return;
  for (const request of await cache.keys()) {
    const id = decodeURIComponent(
      new URL(request.url).pathname.split('/').pop() ?? '',
    );
    const [row, metadata] = await Promise.all([
      db.attachmentImages.get(id),
      db.attachments.get(id),
    ]);
    if (
      !row ||
      row.blob ||
      metadata?.noteId !== row.noteId ||
      metadata.deletedAt
    ) {
      await cache.delete(request);
    }
  }
};

/**
 * Whether the attachment still belongs to the note: its synced metadata, or,
 * right after this device uploaded it, the finished pending upload.
 */
const confirmed = async (db: AttachmentDatabase, item: AttachmentItem) => {
  const metadata = await db.attachments.get(item.id);
  if (metadata) return metadata.noteId === item.noteId && !metadata.deletedAt;
  const pending = await db.pendingAttachments.get(item.id);
  return pending?.noteId === item.noteId && pending.state === 'uploaded';
};

export const readCachedAttachment = async (
  db: AttachmentDatabase,
  item: AttachmentItem,
  allowPreview = false,
) => {
  const lookup = () =>
    db.transaction(
      'rw',
      [db.attachments, db.pendingAttachments, db.attachmentImages],
      async () => {
        if (!(await confirmed(db, item))) return;
        const row = await db.attachmentImages.get(item.id);
        if (row?.noteId !== item.noteId) return;
        if (row.preview && !allowPreview) return;
        // Saving the row again re-stores its blob, which in Safari breaks
        // every copy of it already on screen; keep such writes rare.
        const now = Date.now();
        if (now - row.accessedAt > ACCESS_BUMP_MS)
          await db.attachmentImages.update(item.id, { accessedAt: now });
        return row;
      },
    );
  const row = await lookup();
  if (!row) return;
  if (row.blob) return detachBlob(row.blob);
  const result = await (await imageCache(db))?.match(imageKey(item.id));
  const blob = await result?.blob();
  if (!blob || !(await lookup())) return;
  return blob;
};

export const cacheAttachment = async (
  db: AttachmentDatabase,
  item: AttachmentItem,
  blob: Blob,
  preview = false,
) => {
  if (blob.size > MAX_CACHED_ATTACHMENT_BYTES) return;
  // Store a copy: the caller may be showing this blob.
  const stored = await detachBlob(blob);
  // Cache Storage cannot write responses keyed by Electron's app:// URLs.
  await db.transaction(
    'rw',
    [db.attachments, db.pendingAttachments, db.attachmentImages],
    async () => {
      // Metadata may have been purged while the attachment was downloading.
      if (!(await confirmed(db, item))) return;
      await db.attachmentImages.put({
        id: item.id,
        noteId: item.noteId,
        size: stored.size,
        blob: stored,
        ...(preview && { preview }),
        accessedAt: Date.now(),
      });
      const newest = await db.attachmentImages
        .orderBy('accessedAt')
        .reverse()
        .toArray();
      let retainedBytes = 0;
      await db.attachmentImages.bulkDelete(
        newest
          .filter((row, index) => {
            retainedBytes += row.size ?? row.blob?.size ?? 0;
            return index >= CACHE_COUNT || retainedBytes > CACHE_BYTES;
          })
          .map((row) => row.id),
      );
    },
  );
};
