import { describe, expect, it } from 'vitest';
import { newNoteTag, provisionalNote, scopeForNewNote } from './new-note.js';

const tag = { kind: 'tag', id: 'tag-1' } as const;

describe('new note in a tag', () => {
  it('starts with the tag being browsed', () => {
    expect(newNoteTag(tag)).toBe('tag-1');
    expect(newNoteTag({ kind: 'all' })).toBeUndefined();
  });

  it('stays in the tag view instead of jumping to All Notes', () => {
    expect(scopeForNewNote(tag, '', null)).toBe(tag);
  });

  it('shows the tag on the note while it is being saved', () => {
    const note = provisionalNote(
      {
        id: 'n1',
        body: { type: 'doc', content: [{ type: 'paragraph' }] },
        editedAt: '2026-12-18T00:00:00.000Z',
        pinned: false,
      },
      ['tag-1'],
    );
    expect(note.tagIds).toEqual(['tag-1']);
  });
});
