import { describe, expect, it, vi } from 'vitest';
import type { NotesRepository } from '../../data/repository.js';
import type { AttachmentService } from '../attachments/service.js';
import { importMarkdownNotes } from './apple-notes.js';

const file = (path: string, content: string, type = '') => {
  const value = new File([content], path.split('/').pop()!, {
    type,
    lastModified: Date.UTC(2026, 0, 2),
  });
  if (path.includes('/'))
    Object.defineProperty(value, 'webkitRelativePath', { value: path });
  return value;
};

const setup = () => {
  const createNote = vi.fn(async (input: unknown) => input);
  const enqueue = vi.fn(async (_id: string, files: readonly File[]) =>
    files.map((f) => ({
      id: `att-${f.name}`,
      originalName: f.name,
      mime: f.type || 'application/octet-stream',
      size: f.size,
    })),
  );
  return {
    createNote,
    enqueue,
    options: {
      repo: { createNote } as unknown as NotesRepository,
      attachments: { enqueue, cancel: vi.fn() } as unknown as AttachmentService,
    },
  };
};

const text = (node: unknown): string => JSON.stringify(node);

describe('importMarkdownNotes', () => {
  it('imports a folder of exports with linked and unlinked media', async () => {
    const { createNote, enqueue, options } = setup();
    const result = await importMarkdownNotes(
      [
        file(
          'Export/Trip/Trip.md',
          '# Trip\n\nBeach ![](Attachments/sea%20view.png)\n\n- [x] Pack',
        ),
        file('Export/Trip/Attachments/sea view.png', 'png', 'image/png'),
        file('Export/Trip/ticket.pdf', 'pdf', 'application/pdf'),
        file('Export/Plain.md', 'Just text\n\n```js\nlet a = 1;\n```'),
        file('Export/.DS_Store', 'x'),
      ],
      options,
    );
    expect(result).toEqual({ notes: 2, attachments: 2, skipped: [] });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue.mock.calls[0]![1].map((f) => f.name)).toEqual([
      'sea view.png',
      'ticket.pdf',
    ]);
    const [trip, plain] = createNote.mock.calls.map(
      ([input]) => input as { body: unknown; editedAt: string; id: string },
    );
    expect(enqueue.mock.calls[0]![0]).toBe(trip!.id);
    expect(trip!.editedAt).toBe('2026-01-02T00:00:00.000Z');
    const body = text(trip!.body);
    expect(body).toContain('"attachmentId":"att-sea view.png"');
    expect(body).toContain('"attachmentId":"att-ticket.pdf"');
    expect(body).toContain('taskItem');
    expect(body.match(/"text":"Trip"/g)).toHaveLength(1);
    // A note whose first line is not its name gets the name as its title.
    const plainBody = text(plain!.body);
    expect(plainBody).toMatch(
      /^.*"heading".*"text":"Plain".*"text":"Just text"/,
    );
    expect(plainBody).toContain('codeBlock');
  });

  it('matches loose picked files by name and keeps missing links as text', async () => {
    const { createNote, options } = setup();
    const result = await importMarkdownNotes(
      [
        file(
          'Note.md',
          'Note\n\n![photo](photo.jpg) ![gone](gone.png) [site](https://example.com)',
        ),
        file('photo.jpg', 'jpg', 'image/jpeg'),
      ],
      options,
    );
    expect(result.notes).toBe(1);
    const body = text((createNote.mock.calls[0]![0] as { body: unknown }).body);
    expect(body).toContain('"attachmentId":"att-photo.jpg"');
    expect(body).toContain('gone');
    expect(body).toContain('https://example.com');
  });
});
