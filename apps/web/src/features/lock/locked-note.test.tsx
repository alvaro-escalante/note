import type { NoteBody } from '@note/shared';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Note } from '../../data/repository.js';
import { createVerifier, lockBody, unlockBody } from './crypto.js';
import { LockedNote } from './locked-note.js';
import { lockSession } from './session.js';

const at = '2025-01-01T10:00:00.000Z';
// The title stays readable; the second line must not.
const diary = (secret: string): NoteBody => ({
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Diary' }] },
    { type: 'paragraph', content: [{ type: 'text', text: secret }] },
  ],
});

let renders = 0;

const setup = async () => {
  const id = crypto.randomUUID();
  const { verifier, key } = await createVerifier('hunter22', 'pet', 1000);
  const body = await lockBody(key, id, diary('secret-sentinel'));
  const note: Note = {
    id,
    version: 1,
    serverSeq: '1',
    updatedAt: at,
    deletedAt: null,
    folderId: null,
    title: 'Diary',
    bodyHash: 'x',
    pinned: false,
    createdAt: at,
    editedAt: at,
    tagIds: [],
    preview: '',
    body,
    bodyText: 'Diary',
  };
  const updateNote = vi.fn(
    async (_id: string, input: { body?: NoteBody; editedAt?: string }) => ({
      ...note,
      body: input.body!,
      editedAt: input.editedAt!,
    }),
  );
  const saved = vi.fn();
  const view = render(
    <LockedNote
      note={note}
      verifier={verifier}
      repository={{ updateNote }}
      onSaved={saved}
    >
      {(open, drafts) => (
        <div ref={() => void renders++}>
          <p>{JSON.stringify(open.body)}</p>
          <button
            type="button"
            onClick={() => drafts.edit(open.id, diary('new-sentinel'))}
          >
            Type
          </button>
        </div>
      )}
    </LockedNote>,
  );
  return { id, key, updateNote, saved, view };
};

const unlock = async (password: string) => {
  fireEvent.change(screen.getByLabelText('Note password'), {
    target: { value: password },
  });
  fireEvent.submit(screen.getByRole('form', { name: 'Locked note' }));
};

afterEach(() => {
  renders = 0;
  cleanup();
  lockSession.clear();
  localStorage.clear();
});

describe('LockedNote', () => {
  it('asks for the password, shows the hint and rejects a wrong one', async () => {
    await setup();
    expect(screen.getByRole('form', { name: 'Locked note' })).toBeTruthy();
    expect(screen.queryByText(/secret-sentinel/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show hint' }));
    expect(screen.getByText('Hint: pet')).toBeTruthy();
    // View Note appears only once something is typed.
    expect(screen.queryByRole('button', { name: 'View Note' })).toBeNull();
    const field = screen.getByLabelText('Note password');
    fireEvent.change(field, { target: { value: 'x' } });
    expect(screen.getByRole('button', { name: 'View Note' })).toBeTruthy();
    fireEvent.change(field, { target: { value: '' } });
    expect(screen.queryByRole('button', { name: 'View Note' })).toBeNull();
    await unlock('wrong');
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Wrong password/,
    );
    expect(screen.queryByText(/secret-sentinel/)).toBeNull();
    await unlock('hunter22');
    expect(await screen.findByText(/secret-sentinel/)).toBeTruthy();
  });

  it('saves edits encrypted and keeps the key on leaving the note', async () => {
    const { id, key, updateNote, view } = await setup();
    await unlock('hunter22');
    await screen.findByText(/secret-sentinel/);
    fireEvent.click(screen.getByRole('button', { name: 'Type' }));
    view.unmount();
    await waitFor(() => expect(updateNote).toHaveBeenCalled());
    const sent = updateNote.mock.calls[0]![1].body!;
    expect(JSON.stringify(sent)).not.toContain('new-sentinel');
    expect(await unlockBody(key, id, sent)).toEqual(diary('new-sentinel'));
    expect(JSON.stringify({ ...localStorage })).not.toContain('sentinel');
    // The next locked note opens with it; a plain note clears it.
    expect(lockSession.key()).toBeDefined();
  });

  it('never prefills the password field and empties it on re-lock', async () => {
    await setup();
    const field = screen.getByLabelText<HTMLInputElement>('Note password');
    expect(field.value).toBe('');
    expect(field.name).not.toBe('password');
    expect(field.autocomplete).toBe('off');
    expect(field.dataset.lpignore).toBe('true');
    fireEvent.change(field, { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'View Note' }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText<HTMLInputElement>('Note password').value).toBe(
      '',
    );
    await unlock('hunter22');
    await screen.findByText(/secret-sentinel/);
    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    visibility.mockRestore();
    expect(screen.getByLabelText<HTMLInputElement>('Note password').value).toBe(
      '',
    );
  });

  it('locks again when the app is hidden', async () => {
    await setup();
    await unlock('hunter22');
    await screen.findByText(/secret-sentinel/);
    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    visibility.mockRestore();
    expect(screen.queryByText(/secret-sentinel/)).toBeNull();
    expect(screen.getByLabelText('Note password')).toBeTruthy();
    expect(lockSession.key()).toBeUndefined();
  });

  // Regression: decrypting set a new body object, which re-ran the decrypt
  // effect, forever: the app froze after locking or unlocking a note.
  it('decrypts once on unlock, then stays idle', async () => {
    const { updateNote } = await setup();
    await unlock('hunter22');
    await screen.findByText(/secret-sentinel/);
    const settled = renders;
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(renders).toBe(settled);
    expect(updateNote).not.toHaveBeenCalled();
  });
});
