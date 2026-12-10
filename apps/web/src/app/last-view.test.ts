import { afterEach, describe, expect, it } from 'vitest';
import { readLastView, writeLastView } from './last-view.js';

const key = 'notex-last-view:test';
afterEach(() => localStorage.removeItem(key));

describe('last view', () => {
  it('reopens the last note shown, in its view: A then B gives B', () => {
    writeLastView(key, { scope: { kind: 'all' }, noteId: 'A' });
    writeLastView(key, { scope: { kind: 'folder', id: 'f1' }, noteId: 'B' });
    expect(readLastView(key)).toEqual({
      scope: { kind: 'folder', id: 'f1' },
      noteId: 'B',
    });
  });

  it('ignores an older saved edited note, and a broken view', () => {
    localStorage.setItem(
      key,
      JSON.stringify({
        scope: { kind: 'all' },
        noteId: 'seen',
        edited: { scope: { kind: 'folder', id: 'f1' }, noteId: 'edited' },
      }),
    );
    expect(readLastView(key)).toEqual({
      scope: { kind: 'all' },
      noteId: 'seen',
    });
    localStorage.setItem(key, JSON.stringify({ scope: { kind: 'folder' } }));
    expect(readLastView(key)).toBeUndefined();
  });
});
