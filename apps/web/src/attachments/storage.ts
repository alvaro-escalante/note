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

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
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
    if (!row || metadata?.noteId !== row.noteId || metadata.deletedAt) {
      await cache.delete(request);
    }
  }
}

export async function readCachedImage(
  db: AttachmentDatabase,
  item: AttachmentItem,
) {
  const cache = await imageCache(db);
  if (!cache) return;
  const usable = async () => {
    const metadata = await db.attachments.get(item.id);
    return (
      metadata?.noteId === item.noteId &&
      !metadata.deletedAt &&
      (await db.attachmentImages.get(item.id))?.noteId === item.noteId
    );
  };
  if (!(await usable())) return;
  const result = await cache.match(imageKey(item.id));
  if (!result) return;
  const blob = await result.blob();
  if (!(await usable())) return;
  await db.attachmentImages
    .update(item.id, { accessedAt: Date.now() })
    .catch(() => undefined);
  return blob;
}

export async function cacheImage(
  db: AttachmentDatabase,
  item: AttachmentItem,
  blob: Blob,
) {
  if (
    blob.size > MAX_IMAGE_BYTES ||
    !isPreviewable({ ...item, mime: blob.type })
  )
    return;
  const cache = await imageCache(db);
  if (!cache) return;
  const reserved = await db.transaction(
    'rw',
    [db.attachments, db.attachmentImages],
    async () => {
      // The metadata may have been purged while the image was downloading.
      const confirmed = await db.attachments.get(item.id);
      if (confirmed?.noteId !== item.noteId || confirmed.deletedAt)
        return false;
      await db.attachmentImages.put({
        id: item.id,
        noteId: item.noteId,
        size: blob.size,
        accessedAt: Date.now(),
      });
      const newest = await db.attachmentImages
        .orderBy('accessedAt')
        .reverse()
        .toArray();
      let bytes = 0;
      await db.attachmentImages.bulkDelete(
        newest
          .filter((row, index) => {
            bytes += row.size ?? row.blob?.size ?? 0;
            return index >= CACHE_COUNT || bytes > CACHE_BYTES;
          })
          .map((row) => row.id),
      );
      return true;
    },
  );
  if (reserved) {
    await cache.put(
      imageKey(item.id),
      new Response(blob, {
        headers: { 'Content-Type': blob.type },
      }),
    );
    await reconcileImageCache(db);
  }
}
