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
  accessedAt: number;
}

export type AttachmentDatabase = Dexie & {
  pendingAttachments: Table<PendingAttachment, string>;
  attachmentImages: Table<CachedAttachmentImage, string>;
  attachments: Table<AttachmentItem, string>;
};

export const MAX_CACHED_ATTACHMENT_BYTES = 2 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

export function oversizedFilesMessage(files: readonly File[]) {
  const over = files.filter((file) => file.size > MAX_UPLOAD_BYTES);
  if (over.length === 0) return undefined;
  if (over.length === 1) {
    return `"${over[0]!.name || 'Attachment'}" is over the 500 MB limit and was not uploaded.`;
  }
  return `${over.length} files are over the 500 MB limit and were not uploaded.`;
}
const CACHE_BYTES = 20 * 1024 * 1024;
const CACHE_COUNT = 32;

export function isPreviewable(item: AttachmentItem) {
  return /^image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon)$/i.test(item.mime);
}

function imageCache(db: AttachmentDatabase) {
  return globalThis.caches?.open(`notex-attachment-images:${db.name}`);
}

const imageKey = (id: string) =>
  new URL(`/attachments/${encodeURIComponent(id)}`, location.origin).href;

export async function reconcileImageCache(db: AttachmentDatabase) {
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
}

export async function readCachedAttachment(
  db: AttachmentDatabase,
  item: AttachmentItem,
) {
  const lookup = () =>
    db.transaction('rw', [db.attachments, db.attachmentImages], async () => {
      const metadata = await db.attachments.get(item.id);
      if (metadata?.noteId !== item.noteId || metadata.deletedAt) return;
      const row = await db.attachmentImages.get(item.id);
      if (row?.noteId !== item.noteId) return;
      await db.attachmentImages.update(item.id, { accessedAt: Date.now() });
      return row;
    });
  const row = await lookup();
  if (!row) return;
  if (row.blob) return row.blob;
  const result = await (await imageCache(db))?.match(imageKey(item.id));
  const blob = await result?.blob();
  if (!blob || !(await lookup())) return;
  return blob;
}

export async function cacheAttachment(
  db: AttachmentDatabase,
  item: AttachmentItem,
  blob: Blob,
) {
  if (blob.size > MAX_CACHED_ATTACHMENT_BYTES) return;
  // Cache Storage cannot write responses keyed by Electron's app:// URLs.
  await db.transaction(
    'rw',
    [db.attachments, db.attachmentImages],
    async () => {
      // Metadata may have been purged while the attachment was downloading.
      const confirmed = await db.attachments.get(item.id);
      if (confirmed?.noteId !== item.noteId || confirmed.deletedAt) return;
      await db.attachmentImages.put({
        id: item.id,
        noteId: item.noteId,
        size: blob.size,
        blob,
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
}
