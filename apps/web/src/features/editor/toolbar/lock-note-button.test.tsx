import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lockSession } from '../../lock/session.js';
import { LockNoteButton } from './toolbar-buttons.js';

afterEach(() => {
  cleanup();
  lockSession.show(undefined);
});

describe('LockNoteButton', () => {
  it('locks the note when clicked', () => {
    const lock = vi.fn();
    render(<LockNoteButton noteId="a" lock={lock} />);
    fireEvent.click(screen.getByRole('button', { name: 'Lock Note' }));
    expect(lock).toHaveBeenCalledOnce();
  });

  it('gives way to Lock again while the note text shows', () => {
    render(<LockNoteButton noteId="a" lock={() => {}} />);
    act(() => lockSession.show('a'));
    expect(screen.queryByRole('button', { name: 'Lock Note' })).toBeNull();
  });
});
