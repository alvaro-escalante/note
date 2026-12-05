import { afterEach, describe, expect, it } from 'vitest';
import { readLastView, startView, writeLastView } from './last-view.js';

const key = 'notex-last-view:test';
afterEach(() => localStorage.removeItem(key));

describe('last view', () => {
  it('starts at the last edited note, in the view it was edited in', () => {
    writeLastView(key, {
      scope: { kind: 'tag', id: 't1' },
      noteId: 'seen',
      edited: { scope: { kind: 'folder', id: 'f1' }, noteId: 'edited' },
    });
    expect(startView(readLastView(key))).toEqual({
      scope: { kind: 'folder', id: 'f1' },
      noteId: 'edited',
    });
  });

  it('falls back to the last view without an edit, or a broken one', () => {
    localStorage.setItem(
      key,
      JSON.stringify({
        scope: { kind: 'all' },
        noteId: 'seen',
        edited: { scope: { kind: 'folder' }, noteId: 'x' },
      }),
    );
    expect(startView(readLastView(key))).toEqual({
      scope: { kind: 'all' },
      noteId: 'seen',
      edited: undefined,
    });
  });
});
