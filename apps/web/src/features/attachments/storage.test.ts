// @vitest-environment node
import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { openLocalDatabase } from '../../data/localDatabase.js';
import { AttachmentService } from './service.js';
import { cacheAttachment, readCachedAttachment } from './storage.js';

it('bounds the persistent cache, rejects purged entries, and downloads cached files offline', async () => {
  let db = openLocalDatabase(`attachments-${crypto.randomUUID()}`);
  const service = () =>
    new AttachmentService({
      db,
      noteOnServer: async () => true,
      onUnauthorized: vi.fn(),
      onUploaded: vi.fn(),
    });
  try {
    const image = new Blob([new Uint8Array(2 * 1024 * 1024)], {
      type: 'image/png',
    });
    const item = {
      id: crypto.randomUUID(),
      noteId: crypto.randomUUID(),
      originalName: 'image.png',
      mime: image.type,
      size: image.size,
      deletedAt: null,
      version: 1,
      serverSeq: '1',
      sha256: '0'.repeat(64),
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    await cacheAttachment(db, item, image);
    expect(await db.attachmentImages.count()).toBe(0);
    for (let i = 0; i < 12; i++) {
      const next = { ...item, id: crypto.randomUUID() };
      await db.attachments.put(next);
      await cacheAttachment(db, next, image);
    }
    expect(await db.attachmentImages.count()).toBe(10);
    const [retained] = await db.attachmentImages.toArray();
    const cached = { ...item, id: retained!.id };
    expect((await readCachedAttachment(db, cached))?.size).toBe(image.size);
    await db.attachments.delete(cached.id);
    expect(await readCachedAttachment(db, cached)).toBeUndefined();

    const download = {
      ...item,
      id: crypto.randomUUID(),
      mime: 'text/plain',
      originalName: 'notes.txt',
      size: 7,
    };
    await db.attachments.put(download);
    const fetchAttachment = vi.fn(async () => new Response('offline'));
    vi.stubGlobal('fetch', fetchAttachment);
    vi.stubGlobal('location', new URL('https://notex.test'));
    const signal = new AbortController().signal;
    expect(
      await (await service().openSmallAttachment(download, signal))?.text(),
    ).toBe('offline');
    await vi.waitFor(async () =>
      expect(await readCachedAttachment(db, download)).toBeDefined(),
    );
    db.close();
    db = openLocalDatabase(db.name);
    fetchAttachment.mockRejectedValue(new Error('Network unavailable'));
    expect(
      await (await service().openSmallAttachment(download, signal))?.text(),
    ).toBe('offline');
    expect(fetchAttachment).toHaveBeenCalledOnce();
  } finally {
    await db.delete();
    vi.unstubAllGlobals();
  }
});

// Safari deletes the file behind an IndexedDB blob when its row is saved
// again, so a shown image must never share a blob with the cache.
it('hands out copies of cached images and rarely rewrites their row', async () => {
  const db = openLocalDatabase(`attachments-${crypto.randomUUID()}`);
  try {
    const image = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    const item = {
      id: crypto.randomUUID(),
      noteId: crypto.randomUUID(),
      originalName: 'image.png',
      mime: image.type,
      size: image.size,
      deletedAt: null,
      version: 1,
      serverSeq: '1',
      sha256: '0'.repeat(64),
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    await db.attachments.put(item);
    await cacheAttachment(db, item, image);
    const stored = await db.attachmentImages.get(item.id);
    expect(stored?.blob).not.toBe(image);
    const update = vi.spyOn(db.attachmentImages, 'update');
    const first = await readCachedAttachment(db, item);
    const second = await readCachedAttachment(db, item);
    expect(first).not.toBe(second);
    expect(first?.type).toBe('image/png');
    expect(new Uint8Array(await second!.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    expect(update).not.toHaveBeenCalled();
  } finally {
    await db.delete();
  }
});
