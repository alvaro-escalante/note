import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Note } from '../../../data/repository.js';
import { NoteFooter, type SaveStatus } from './note-footer.js';

const editedAt = '2026-11-20T01:49:00.000Z';
const note: Note = {
  id: 'a0cb9ca6-9791-4934-9555-36b169e8cad8',
  body: { type: 'doc' },
  editedAt,
  createdAt: editedAt,
  updatedAt: editedAt,
  bodyHash: '',
  bodyText: '',
  title: '',
  preview: '',
  pinned: false,
  folderId: null,
  tagIds: [],
  version: 1,
  serverSeq: '1',
  deletedAt: null,
};

it('renders each save state and retries a stalled sync', () => {
  const retry = vi.fn();
  const openNote = vi.fn();
  const tree = (status: SaveStatus) => (
    <NoteFooter
      note={note}
      draft={{ status: 'saved' }}
      status={status}
      retry={retry}
      openNote={openNote}
    />
  );
  const { rerender } = render(tree('local'));
  expect(screen.getByRole('status').getAttribute('aria-label')).toBe(
    'Sync pending',
  );
  for (const [status, label] of [
    ['saving', 'Syncing'],
    ['offline', 'Offline'],
    ['saved', null],
  ] as const) {
    rerender(tree(status));
    expect(screen.getByRole('status').getAttribute('aria-label')).toBe(label);
    expect(screen.getByRole('status').textContent).toBe('');
  }
  // A stalled sync is a small cloud button that retries.
  rerender(tree('error'));
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Sync paused/ }));
  expect(retry).toHaveBeenCalledOnce();
  expect(screen.getByRole('time').getAttribute('datetime')).toBe(editedAt);
  expect(screen.queryByText('Backlinks 0')).toBeNull();
});
