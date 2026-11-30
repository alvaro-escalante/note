import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDeleteDialog, deleteDialogText } from './confirm-delete.js';

describe('delete confirmation', () => {
  it('names one note, counts several and warns on permanent deletes', () => {
    expect(deleteDialogText({ titles: ['Groceries'] })).toEqual({
      title: 'Delete "Groceries"?',
      text: 'It will move to Recently Deleted for 30 days.',
    });
    expect(deleteDialogText({ titles: [''] }).title).toBe(
      'Delete "Untitled note"?',
    );
    expect(deleteDialogText({ titles: ['a', 'b', 'c'] }).title).toBe(
      'Delete 3 notes?',
    );
    expect(
      deleteDialogText({ titles: ['Groceries'], permanent: true }).text,
    ).toBe("This can't be undone.");
  });

  it('starts on Cancel; Enter confirms and Escape cancels', () => {
    const confirm = vi.fn();
    const close = vi.fn();
    const view = render(
      <ConfirmDeleteDialog
        request={{ titles: ['Groceries'], confirm }}
        close={close}
      />,
    );
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(document.activeElement).toBe(cancel);
    expect(screen.getByRole('button', { name: 'Delete' }).className).toContain(
      'destructive',
    );
    fireEvent.keyDown(cancel, { key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.keyDown(cancel, { key: 'Enter' });
    expect(confirm).toHaveBeenCalledTimes(1);
    view.unmount();
  });
});
