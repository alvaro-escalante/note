import { describe, expect, it } from 'vitest';
import { syncChange } from '@note/shared';
import { withoutPosition } from '../src/sync/sync.js';

const at = '2026-12-07T00:00:00.000Z';
const synced = { version: 1, serverSeq: '1', updatedAt: at, deletedAt: null };

describe('sync rows for apps from before manual order', () => {
  it('leave out the position of notes and lists', () => {
    const list = {
      kind: 'list' as const,
      row: {
        ...synced,
        id: '00000000-0000-4000-8000-000000000001',
        folderId: null,
        title: 'Groceries',
        pinned: false,
        position: 1024,
        createdAt: at,
      },
    };
    const plain = withoutPosition(list);
    expect('position' in plain.row).toBe(false);
    // An old app's strict row schema had no position at all.
    expect(syncChange.parse(plain)).toEqual(plain);
    expect(list.row.position).toBe(1024);
  });

  it('pass other rows through unchanged', () => {
    const tag = {
      kind: 'tag' as const,
      row: { ...synced, id: '00000000-0000-4000-8000-000000000002', name: 'a' },
    };
    expect(withoutPosition(tag)).toBe(tag);
  });
});
