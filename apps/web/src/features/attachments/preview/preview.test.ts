// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import {
  openLocalDatabase,
  type LocalDatabase,
} from '../../../data/localDatabase.js';
import { AttachmentService } from '../service.js';
import { readCachedAttachment } from '../storage.js';

const small = new Blob([new Uint8Array(300 * 1024)], { type: 'image/webp' });
vi.mock('./preview-image.js', () => ({
  downscaleImage: vi.fn(async () => small),
}));

const photo = new Blob([new Uint8Array(6 * 1024 * 1024)], {
  type: 'image/jpeg',
});
let db: LocalDatabase;
const service = () =>
  new AttachmentService({
    db,
    noteOnServer: async () => true,
    onUnauthorized: vi.fn(),
    onUploaded: vi.fn(),
    upload: () => ({
      result: Promise.resolve(),
      stop: async () => undefined,
    }),
  });

afterEach(async () => {
  await db?.delete();
  vi.unstubAllGlobals();
});

it('shows images over the cache limit from a cached, downscaled preview', async () => {
  db = openLocalDatabase(`attachments-${crypto.randomUUID()}`);
  const item = {
    id: crypto.randomUUID(),
    noteId: crypto.randomUUID(),
    originalName: 'photo.jpg',
    mime: photo.type,
    size: photo.size,
  };
  await db.attachments.put(item as never);
  const fetchAttachment = vi.fn(
    async () =>
      new Response(photo, { headers: { 'Content-Type': 'image/jpeg' } }),
  );
  vi.stubGlobal('fetch', fetchAttachment);
  vi.stubGlobal('location', new URL('https://notex.test'));
  const signal = new AbortController().signal;
  expect(await service().preview(item, signal)).toBe(small);
  await vi.waitFor(async () =>
    expect(await readCachedAttachment(db, item, true)).toBeDefined(),
  );
  // A later view works offline, and downloads never get the preview.
  fetchAttachment.mockRejectedValue(new Error('Network unavailable'));
  expect((await service().preview(item, signal))?.size).toBe(small.size);
  expect(fetchAttachment).toHaveBeenCalledOnce();
  expect(await readCachedAttachment(db, item)).toBeUndefined();
});

it('keeps a preview of an uploaded photo so it shows without a download', async () => {
  db = openLocalDatabase(`attachments-${crypto.randomUUID()}`);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })),
  );
  const uploader = service();
  const noteId = crypto.randomUUID();
  const [item] = await uploader.enqueue(noteId, [
    new File([photo], 'photo.jpg', { type: 'image/jpeg' }),
  ]);
  await uploader.drain(new AbortController().signal);
  expect((await db.pendingAttachments.get(item!.id))?.blob).toBeUndefined();
  const fetchAttachment = vi.fn();
  vi.stubGlobal('fetch', fetchAttachment);
  const shown = await uploader.preview(item!, new AbortController().signal);
  expect(shown?.size).toBe(small.size);
  expect(fetchAttachment).not.toHaveBeenCalled();
});
