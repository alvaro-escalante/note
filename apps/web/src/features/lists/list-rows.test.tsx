import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ListSummary } from '../../data/repository.js';
import { ListRows } from './list-rows.js';

const row = (title: string): ListSummary => ({
  id: crypto.randomUUID(),
  title,
  folderId: null,
  pinned: false,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
  deletedAt: null,
  version: 1,
  serverSeq: '1',
  total: 2,
  done: 1,
});

describe('ListRows', () => {
  it('picks several lists with Cmd and Shift and deletes them together', () => {
    const rows = [row('A'), row('B'), row('C')];
    const remove = vi.fn();
    const openList = vi.fn();
    render(<ListRows rows={rows} openList={openList} remove={remove} />);
    fireEvent.click(screen.getByText('A'), { metaKey: true });
    fireEvent.click(screen.getByText('C'), { shiftKey: true });
    expect(screen.getByText('3 lists selected')).toBeTruthy();
    fireEvent.click(screen.getByText('B'), { metaKey: true });
    expect(screen.getByText('2 lists selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(remove).toHaveBeenCalledWith([rows[0], rows[2]]);
    expect(openList).not.toHaveBeenCalled();
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('offers Restore and Delete Immediately in Recently Deleted', () => {
    const rows = [row('Old')];
    const purge = vi.fn();
    const restore = vi.fn();
    render(
      <ListRows
        rows={rows}
        openList={vi.fn()}
        restore={restore}
        purge={purge}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Old' }));
    expect(screen.queryByText('Delete')).toBeNull();
    fireEvent.click(screen.getByText('Delete Immediately'));
    expect(purge).toHaveBeenCalledWith(rows);
  });
});
