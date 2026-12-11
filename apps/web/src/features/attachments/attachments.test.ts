import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AttachmentPicker, attachmentExtension } from './editor.js';
import { AttachmentService } from './service.js';
import { type AttachmentDatabase } from './storage.js';
import { AttachmentsView } from './view.js';
import { attachmentHttpError } from './transport.js';
import { flushUploads, readUpload } from './upload/progress.js';

const noteId = 'c29b79b2-ecde-44e1-af8f-22ce262f1a82';
const file = () =>
  new File(['some data'], 'pasted.txt', { type: 'text/plain' });
let db: AttachmentDatabase;

const open = (name = `attachments-${crypto.randomUUID()}`) => {
  const instance = new Dexie(name) as AttachmentDatabase;
  instance.version(1).stores({
    pendingAttachments: 'id,noteId,state',
    attachments: 'id,noteId',
    attachmentImages: 'id,noteId,accessedAt',
  });
  return instance;
};

const setup = (
  options: Partial<ConstructorParameters<typeof AttachmentService>[0]> = {},
) => {
  const service = new AttachmentService({
    db,
    noteOnServer: async () => true,
    onUnauthorized: vi.fn(),
    onUploaded: vi.fn(),
    ...options,
  });
  return service;
};

afterEach(async () => {
  if (db) await db.delete();
  vi.unstubAllGlobals();
});

const config = (status = 200) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify({ maxUploadBytes: 1024 }), { status }),
    ),
  );
};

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

  it('rejects files over 500 MB before anything is queued', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    db = open();
    const big = new File([], 'big.bin');
    Object.defineProperty(big, 'size', { value: 501 * 1024 * 1024 });
    const service = setup();
    await expect(service.enqueue(noteId, [file(), big])).rejects.toThrow(
      '"big.bin" is over the 500 MB limit and was not uploaded.',
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(await db.pendingAttachments.count()).toBe(0);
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
    flushUploads(service.progress);
    expect(readUpload(service.progress, id)).toMatchObject({ sent: 7 });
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
        result: Promise.reject(attachmentHttpError(401)),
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

  it('hides attachments outside the projected active notes and previews images over 2 MB', async () => {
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
        notes: new Map<string, string>(),
      }),
    );
    expect(screen.queryByText('large.png')).toBeNull();
    screenView.rerender(
      createElement(AttachmentsView, {
        service,
        notes: new Map([[noteId, 'Trip']]),
      }),
    );
    expect(
      await screen.findByRole('button', { name: 'Download large.png' }),
    ).toBeTruthy();
    expect(screen.getByText(/^Trip · /)).toBeTruthy();
    await vi.waitFor(() =>
      expect(preview).toHaveBeenCalledWith(
        expect.objectContaining({ id, size: 3 * 1024 * 1024 }),
        expect.any(AbortSignal),
      ),
    );
    // The thumbnail opens the image right here, not the note.
    fireEvent.click(screen.getByRole('button', { name: 'Preview large.png' }));
    expect(screen.getByRole('dialog', { name: 'large.png' })).toBeTruthy();
  });

  it('lists only files a note still shows, and goes back', async () => {
    db = open();
    const kept = crypto.randomUUID();
    const removed = crypto.randomUUID();
    for (const [id, originalName] of [
      [kept, 'kept.pdf'],
      [removed, 'removed.pdf'],
    ] as const)
      await db.attachments.put({
        id,
        noteId,
        mime: 'application/pdf',
        originalName,
        size: 1024,
      });
    const back = vi.fn();
    const openNote = vi.fn();
    render(
      createElement(AttachmentsView, {
        service: setup(),
        notes: new Map([[noteId, 'Trip']]),
        noteBody: async () => ({
          type: 'doc',
          content: [{ type: 'attachment', attrs: { attachmentId: kept } }],
        }),
        openNote,
        back,
      }),
    );
    expect(await screen.findByText('kept.pdf')).toBeTruthy();
    expect(screen.queryByText('removed.pdf')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open note' }));
    expect(openNote).toHaveBeenCalledWith(noteId);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(back).toHaveBeenCalled();
  });
});
