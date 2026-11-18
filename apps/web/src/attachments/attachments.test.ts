import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AttachmentPicker, attachmentExtension } from './editor.js';
import { AttachmentService } from './service.js';
import {
  cacheImage,
  readCachedImage,
  reconcileImageCache,
  type AttachmentDatabase,
  type AttachmentItem,
} from './storage.js';
import { AttachmentHttpError } from './transport.js';
import { AttachmentsView } from './view.js';

const noteId = 'c29b79b2-ecde-44e1-af8f-22ce262f1a82';
const file = () =>
  new File(['some data'], 'pasted.txt', { type: 'text/plain' });
let db: AttachmentDatabase;

function open(name = `attachments-${crypto.randomUUID()}`) {
  const instance = new Dexie(name) as AttachmentDatabase;
  instance.version(1).stores({
    pendingAttachments: 'id,noteId,state',
    attachments: 'id,noteId',
    attachmentImages: 'id,noteId,accessedAt',
  });
  return instance;
}

function setup(
  options: Partial<ConstructorParameters<typeof AttachmentService>[0]> = {},
) {
  const service = new AttachmentService({
    db,
    noteOnServer: async () => true,
    onUnauthorized: vi.fn(),
    onUploaded: vi.fn(),
    ...options,
  });
  return service;
}

afterEach(async () => {
  if (db) await db.delete();
  vi.unstubAllGlobals();
});

function config(status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify({ maxUploadBytes: 1024 }), { status }),
    ),
  );
}

describe('persistent attachment queue', () => {
  it('only the enabled runner starts uploads after the parent is confirmed, keeping the ID across reload', async () => {
    config();
    db = open();
    const upload = vi.fn(() => ({
      result: Promise.resolve(),
      stop: async () => undefined,
    }));
    const first = setup({ upload });
    const [item] = await first.enqueue(noteId, [file()]);
    expect(upload).not.toHaveBeenCalled();
    const id = item!.id;
    const name = db.name;
    db.close();
    db = open(name);
    const noteOnServer = vi.fn(async () => false);
    const onUploaded = vi.fn();
    const second = setup({ upload, noteOnServer, onUploaded });
    await second.drain(new AbortController().signal);
    expect(noteOnServer).toHaveBeenCalledWith(noteId);
    expect(upload).not.toHaveBeenCalled();
    noteOnServer.mockResolvedValue(true);
    await second.drain(new AbortController().signal);
    expect(onUploaded).toHaveBeenCalledOnce();
    expect(upload).toHaveBeenCalledWith(
      expect.objectContaining({ id, noteId, blob: expect.anything() }),
      expect.anything(),
    );
    expect(await db.pendingAttachments.get(id)).toMatchObject({
      state: 'uploaded',
      acceptedBytes: 9,
    });
    expect((await db.pendingAttachments.get(id))?.blob).toBeUndefined();
  });

  it('persists accepted bytes, stops on pause, retries failures, and clears blobs on cancellation', async () => {
    config();
    db = open();
    const stop = vi.fn(async () => {});
    const upload =
      vi.fn<
        NonNullable<
          ConstructorParameters<typeof AttachmentService>[0]['upload']
        >
      >();
    upload
      .mockImplementationOnce((_row, callbacks) => {
        callbacks.progress(7);
        callbacks.accepted(4);
        let reject: (error: Error) => void = () => {};
        return {
          result: new Promise<void>((_resolve, fail) => {
            reject = fail;
          }),
          stop: async () => {
            await stop();
            reject(new Error('paused'));
          },
        };
      })
      .mockImplementationOnce(() => ({
        result: Promise.reject(new Error('network error')),
        stop,
      }));
    const terminate = vi.fn(async () => {});
    const service = setup({ upload, terminate });
    const [item] = await service.enqueue(noteId, [file()]);
    const id = item!.id;
    const first = service.drain(new AbortController().signal);
    await vi.waitFor(async () =>
      expect((await db.pendingAttachments.get(id))?.acceptedBytes).toBe(4),
    );
    expect(service.progress()).toEqual({ id, sent: 7 });
    await service.pause(id);
    await first;
    expect(stop).toHaveBeenCalledOnce();
    expect((await db.pendingAttachments.get(id))?.state).toBe('paused');
    await service.resume(id);
    await service.drain(new AbortController().signal);
    expect((await db.pendingAttachments.get(id))?.state).toBe('failed');
    expect(upload).toHaveBeenLastCalledWith(
      expect.objectContaining({ acceptedBytes: 4 }),
      expect.anything(),
    );
    await service.cancel(id);
    await service.drain(new AbortController().signal);
    expect(terminate).toHaveBeenCalledWith(id, expect.any(AbortSignal));
    const cancelled = await db.pendingAttachments.get(id);
    expect(cancelled?.state).toBe('cancelled');
    expect(cancelled?.blob).toBeUndefined();
  });

  it('halts at 401 without dropping queued data and resumes after reauthentication', async () => {
    config();
    db = open();
    const onUnauthorized = vi.fn();
    const onUploaded = vi.fn();
    const upload = vi
      .fn()
      .mockImplementationOnce(() => ({
        result: Promise.reject(new AttachmentHttpError(401)),
        stop: async () => {},
      }))
      .mockImplementationOnce(() => ({
        result: Promise.resolve(),
        stop: async () => {},
      }));
    const service = setup({ onUnauthorized, onUploaded, upload });
    const [item] = await service.enqueue(noteId, [file()]);
    await expect(
      service.drain(new AbortController().signal),
    ).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledOnce();
    expect(await db.pendingAttachments.get(item!.id)).toMatchObject({
      state: 'queued',
      blob: expect.anything(),
    });
    expect(upload).toHaveBeenCalledOnce();
    await service.drain(new AbortController().signal);
    expect(onUploaded).toHaveBeenCalledOnce();
  });

  it('holds the drain until an aborted upload has stopped; later queued files are not started', async () => {
    config();
    db = open();
    let finish = () => {};
    let reject = () => {};
    const stopped = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const stop = vi.fn(() => {
      reject();
      return stopped;
    });
    const upload = vi.fn(() => ({
      result: new Promise<void>((_resolve, fail) => {
        reject = () => fail(new Error('aborted'));
      }),
      stop,
    }));
    const service = setup({ upload });
    await service.enqueue(noteId, [file()]);
    const abort = new AbortController();
    const finished = vi.fn();
    const work = service.drain(abort.signal).then(finished);
    await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce());
    await service.enqueue(noteId, [file()]);
    abort.abort();
    await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
    expect(finished).not.toHaveBeenCalled();
    finish();
    await work;
    expect(upload).toHaveBeenCalledOnce();
    expect(
      await db.pendingAttachments.where('state').equals('queued').count(),
    ).toBe(2);
  });

  it('does not reinsert a purged image and bounds the per-profile cache', async () => {
    db = open();
    const responses = new Map<string, Response>();
    vi.stubGlobal('caches', {
      open: vi.fn(async () => ({
        keys: async () => [...responses.keys()].map((url) => new Request(url)),
        put: async (url: string, value: Response) => {
          responses.set(url, value);
        },
        match: async (url: string) => responses.get(url)?.clone(),
        delete: async (request: Request) => responses.delete(request.url),
      })),
    });
    const image = await new Response(new Uint8Array(2 * 1024 * 1024), {
      headers: { 'Content-Type': 'image/png' },
    }).blob();
    const item: AttachmentItem = {
      id: 'purged',
      noteId,
      originalName: 'png',
      mime: image.type,
      size: image.size,
    };
    await cacheImage(db, item, image);
    expect(await db.attachmentImages.count()).toBe(0);
    expect(responses.size).toBe(0);
    for (let i = 0; i < 12; i++) {
      const next = { ...item, id: String(i) };
      await db.attachments.put(next);
      await cacheImage(db, next, image);
    }
    expect(await db.attachmentImages.count()).toBe(10);
    expect(responses.size).toBe(10);
    const retained = (await db.attachmentImages.toArray())[0]!;
    const cached = { ...item, id: retained.id };
    expect(await readCachedImage(db, cached)).toBeDefined();
    await db.attachments.delete(cached.id);
    await db.attachmentImages.delete(cached.id);
    expect(await readCachedImage(db, cached)).toBeUndefined();
    await reconcileImageCache(db);
    expect(responses.size).toBe(9);
  });
});

it('round-trips an attachment without serializing URLs or Blob data', () => {
  const editor = new Editor({
    extensions: [StarterKit, attachmentExtension()],
  });
  try {
    expect(
      editor.commands.insertContent({
        type: 'attachment',
        attrs: {
          attachmentId: noteId,
          originalName: '你好 <image>.png',
          mime: 'image/png',
          size: 12,
        },
      }),
    ).toBe(true);
    const html = editor.getHTML();
    expect(html).toContain('data-attachment-id=');
    expect(html).toContain('&lt;image&gt;');
    expect(html).not.toContain('src=');
    const original = editor.getJSON();
    editor.commands.setContent(html);
    expect(editor.getJSON()).toEqual(original);
  } finally {
    editor.destroy();
  }
});

describe('attachment controls', () => {
  it('queues picker files and inserts their persistent attachment IDs', async () => {
    db = open();
    const service = setup();
    const onError = vi.fn();
    const editor = new Editor({
      extensions: [
        StarterKit,
        attachmentExtension({ service, noteId, onError }),
      ],
    });
    try {
      render(createElement(AttachmentPicker, { editor }));
      fireEvent.change(screen.getByLabelText('Attach files'), {
        target: { files: [file()] },
      });
      await vi.waitFor(() =>
        expect(editor.getHTML()).toContain('data-attachment-id='),
      );
      const [row] = await db.pendingAttachments.toArray();
      expect(row).toMatchObject({
        noteId,
        state: 'queued',
        originalName: 'pasted.txt',
      });
      expect(editor.getHTML()).toContain(String(row!.id));
      expect(onError).not.toHaveBeenCalled();
    } finally {
      editor.destroy();
    }
  });

  it('hides attachments outside the projected active notes and uses the original URL for large images', async () => {
    db = open();
    const id = crypto.randomUUID();
    await db.attachments.put({
      id,
      noteId,
      mime: 'image/png',
      originalName: 'large.png',
      size: 3 * 1024 * 1024,
    });
    const service = setup();
    const preview = vi.spyOn(service, 'preview');
    const screenView = render(
      createElement(AttachmentsView, {
        service,
        allowedNoteIds: new Set<string>(),
      }),
    );
    expect(screen.queryByText('large.png')).toBeNull();
    screenView.rerender(
      createElement(AttachmentsView, {
        service,
        allowedNoteIds: new Set([noteId]),
      }),
    );
    expect((await screen.findByAltText('')).getAttribute('src')).toBe(
      `/attachments/${id}`,
    );
    expect(preview).not.toHaveBeenCalled();
  });
});
