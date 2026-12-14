import { noteBody } from '@note/shared';
import 'fake-indexeddb/auto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  configure,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { MemoryRouter } from 'react-router-dom';
import { bodyJSON } from '../features/spelling/extension.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app.js';
import { RepositoryProvider } from '../data/context.js';
import { LocalRepository } from '../data/localRepository.js';
import {
  apiError,
  ApiRepository,
  type Folder,
  type Note,
  type NotesRepository,
} from '../data/repository.js';
import { readPanes, usePanes } from './panes.js';
import { Snippet } from '../features/notes/list/snippet.js';
import { createVerifier } from '../features/lock/crypto.js';

const user = {
  id: '98cb9ca6-9791-4934-9555-36b169e8cad8',
  email: 'notes@example.test',
};
const section = {
  id: '88cb9ca6-9791-4934-9555-36b169e8cad8',
  name: 'Work',
  position: 0,
  version: 1,
  updatedAt: '2026-01-03T00:00:00.000Z',
  deletedAt: null,
  serverSeq: '1',
};

const fake = (overrides: Partial<NotesRepository> = {}): NotesRepository => {
  const unexpected = () =>
    Promise.reject(new Error('Unexpected repository call'));
  return {
    me: async () => user,
    login: unexpected,
    logout: unexpected,
    sections: async () => [section],
    createSection: unexpected,
    renameSection: unexpected,
    reorderSection: unexpected,
    deleteSection: unexpected,
    folders: async () => [],
    createFolder: unexpected,
    moveFolder: unexpected,
    renameFolder: unexpected,
    setFolderImage: unexpected,
    reorderFolder: unexpected,
    deleteFolder: unexpected,
    notes: async () => [],
    note: unexpected,
    createNote: unexpected,
    updateNote: unexpected,
    deleteNote: unexpected,
    restoreNote: unexpected,
    purgeNote: unexpected,
    backlinks: unexpected,
    tags: async () => [],
    createTag: unexpected,
    renameTag: unexpected,
    deleteTag: unexpected,
    tagNote: unexpected,
    smartFolders: async () => [],
    createSmartFolder: unexpected,
    updateSmartFolder: unexpected,
    deleteSmartFolder: unexpected,
    smartNotes: unexpected,
    search: unexpected,
    settings: async () => ({ userId: user.id, data: {}, version: 1 }),
    updateSettings: unexpected,
    ...overrides,
  };
};

const makeNote = (title: string, minutes = 0): Note => {
  const at = new Date(Date.UTC(2026, 0, 3, 0, minutes)).toISOString();
  return {
    ...section,
    id: crypto.randomUUID(),
    title,
    preview: '',
    bodyText: title,
    body: {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: title }] },
      ],
    },
    bodyHash: '',
    folderId: null,
    pinned: false,
    tagIds: [],
    createdAt: at,
    editedAt: at,
  };
};

const mount = (
  repository: NotesRepository,
  path = '/app',
  local?: LocalRepository,
) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <RepositoryProvider repository={repository}>
        <MemoryRouter initialEntries={[path]}>
          <App local={local} />
        </MemoryRouter>
      </RepositoryProvider>
    </QueryClientProvider>,
  );
};

// Load the lazy editor and attachments chunks once, up front, so a test's
// wait covers rendering only and never a cold module load on a busy machine.
beforeAll(async () => {
  await Promise.all([
    import('../features/editor/note-editor.js'),
    import('../features/attachments/view.js'),
  ]);
}, 60_000);

beforeEach(() => {
  localStorage.clear();
  usePanes.setState({ ...readPanes(), mobile: 'list' });
});

// These tests drive the whole app, and every step re-renders it and mounts the
// editor: real CPU work that a busy machine slows down. A step waits up to
// `settle`, find queries included; the test as a whole has its own timeout.
const settle = { timeout: 15_000 };
configure({ asyncUtilTimeout: settle.timeout });
describe('workspace', { timeout: 30_000 }, () => {
  it('opens a new local note before its write completes', async () => {
    const repository = new LocalRepository(
      fake({ login: async () => user }),
      crypto.randomUUID(),
    );
    await repository.login({ email: user.email, password: 'test-password' });
    const create = repository.createNote;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = vi
      .spyOn(repository, 'createNote')
      .mockImplementation(async (input) => {
        await gate;
        return create(input);
      });
    const view = mount(repository, '/app', repository);
    try {
      fireEvent.click(await screen.findByRole('button', { name: 'New note' }));
      const editor = await screen.findByRole('textbox', { name: 'Note body' });
      expect(editor.isConnected).toBe(true);
      expect(document.activeElement).toBe(editor);
      expect(started).toHaveBeenCalledOnce();
      expect(await repository.notes()).toHaveLength(0);
      expect((await screen.findByText('Untitled note')).isConnected).toBe(true);
      const tiptap = (editor as HTMLElement & { editor: Editor }).editor;
      act(() => {
        tiptap.commands.insertContent('Edited before creation');
        window.dispatchEvent(new Event('blur'));
      });
      expect(await repository.notes()).toHaveLength(0);
      await act(async () => {
        release();
        await started.mock.results[0]?.value;
      });
      await vi.waitFor(async () =>
        expect(await repository.notes()).toMatchObject([
          { title: 'Edited before creation' },
        ]),
      );
      expect(screen.getByRole('textbox', { name: 'Note body' })).toBe(editor);
    } finally {
      release();
      view.unmount();
      repository.close();
    }
  });
  it('deletes a new note left blank for good, and keeps one with text', async () => {
    const repository = new LocalRepository(
      fake({ login: async () => user }),
      crypto.randomUUID(),
    );
    await repository.login({ email: user.email, password: 'test-password' });
    const view = mount(repository, '/app', repository);
    const ids = async () => (await repository.notes()).map(({ id }) => id);
    const newNote = async (count: number) => {
      fireEvent.click(await screen.findByRole('button', { name: 'New note' }));
      await vi.waitFor(async () =>
        expect(await repository.notes()).toHaveLength(count),
      );
    };
    try {
      await newNote(1);
      const kept = (await ids())[0]!;
      const editor = await screen.findByRole('textbox', { name: 'Note body' });
      act(() => {
        (
          editor as HTMLElement & { editor: Editor }
        ).editor.commands.insertContent('Keep me');
      });
      await newNote(2);
      const blank = (await ids()).find((id) => id !== kept)!;
      fireEvent.click(screen.getByRole('button', { name: 'New note' }));
      await vi.waitFor(async () =>
        expect((await ids()).some((id) => id !== kept && id !== blank)).toBe(
          true,
        ),
      );
      // Leaving the blank note removes it, without a trip to Recently Deleted.
      await vi.waitFor(
        async () => expect(await ids()).not.toContain(blank),
        settle,
      );
      await expect(repository.note(blank)).rejects.toThrow();
      expect(await ids()).toContain(kept);
      expect((await repository.note(kept)).title).toBe('Keep me');
    } finally {
      view.unmount();
      repository.close();
    }
  });

  it('creates folders at the sidebar root from the toolbar', async () => {
    const folders: Folder[] = [];
    const createFolder = vi.fn<NotesRepository['createFolder']>(
      async (input) => {
        folders.push({
          ...section,
          id: input.id,
          name: input.name,
          position: input.position ?? 0,
          sectionId: input.sectionId ?? null,
          parentId: input.parentId ?? null,
          children: [],
        });
      },
    );
    mount(fake({ folders: async () => [...folders], createFolder }));
    const sidebar = await screen.findByRole('navigation', {
      name: 'Notes sidebar',
    });
    fireEvent.click(
      within(sidebar).getByRole('button', { name: /^new folder$/i }),
    );
    const form = within(sidebar).getByRole('form', { name: /new folder/i });
    fireEvent.change(within(form).getByLabelText('Name'), {
      target: { value: 'Projects' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    const folder = await within(sidebar).findByRole('button', {
      name: 'Projects',
    });
    expect(createFolder).toHaveBeenCalledWith(
      expect.objectContaining({ sectionId: null, parentId: null }),
    );
    expect(folder.closest('.sidebar-children')).toBeNull();
    expect(folder.closest('[data-depth]')?.getAttribute('data-depth')).toBe(
      '0',
    );
  });

  it('signs in and loads notes through a replaceable repository', async () => {
    const login = vi.fn(async () => user);
    const notes = vi.fn(async () => []);
    mount(
      fake({
        me: async () => {
          throw apiError(401, 'Sign in required');
        },
        login,
        notes,
      }),
    );
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: user.email },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'testing only' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('No notes here.')).toBeTruthy();
    expect(login).toHaveBeenCalledWith({
      email: user.email,
      password: 'testing only',
    });
    expect(notes).toHaveBeenCalledWith({ sort: 'edited' });
    expect(screen.queryByRole('combobox', { name: 'Sort' })).toBeNull();
  });

  it('toggles panes independently and reloads device-local preferences', async () => {
    mount(fake());
    const sidebar = await screen.findByRole('button', { name: 'Sidebar' });
    const list = screen.getByRole('button', { name: 'Note list' });
    fireEvent.click(sidebar);
    expect(sidebar.getAttribute('aria-pressed')).toBe('false');
    expect(list.getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(window, { code: 'KeyL', ctrlKey: true, shiftKey: true });
    expect(readPanes()).toEqual({ sidebar: false, list: false, collapsed: [] });
    act(() => usePanes.getState().toggleSection(section.id));
    expect(readPanes().collapsed).toEqual([section.id]);
  });

  it('leaves focus mode for the panels that were showing before it', () => {
    act(() => usePanes.getState().toggle('sidebar'));
    act(() => usePanes.getState().focus());
    expect(readPanes()).toMatchObject({ sidebar: false, list: false });
    // A reload in focus mode still remembers the layout to go back to.
    usePanes.setState(readPanes());
    act(() => usePanes.getState().focus());
    expect(readPanes()).toEqual({ sidebar: false, list: true, collapsed: [] });
    // With no layout saved, leaving focus shows both panels.
    act(() => usePanes.getState().toggle('list'));
    act(() => usePanes.getState().focus());
    expect(readPanes()).toEqual({ sidebar: true, list: true, collapsed: [] });
  });

  it.each([
    ['the first pinned note', true],
    ['the most recent note', false],
  ])('opens %s on startup', async (_label, withPin) => {
    const make = (
      id: string,
      text: string,
      editedAt: string,
      pinned: boolean,
    ) =>
      ({
        ...section,
        id,
        title: text,
        preview: '',
        bodyText: text,
        body: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
        },
        bodyHash: '',
        folderId: null,
        pinned,
        tagIds: [],
        createdAt: editedAt,
        editedAt,
      }) satisfies Note;
    const older = make(
      '18cb9ca6-9791-4934-9555-36b169e8cad8',
      'Older pinned',
      '2026-01-01T00:00:00.000Z',
      withPin,
    );
    const newer = make(
      '28cb9ca6-9791-4934-9555-36b169e8cad8',
      'Newer note',
      '2026-01-05T00:00:00.000Z',
      false,
    );
    const note = vi.fn(async (id: string) => (id === older.id ? older : newer));
    mount(
      fake({
        notes: async () => [newer, older],
        note,
        backlinks: async () => [],
      }),
    );
    const expected = withPin ? older : newer;
    await screen.findByRole('button', { name: 'Text formatting' });
    expect(
      within(screen.getByRole('article')).getByText(expected.title),
    ).toBeTruthy();
    expect(note).toHaveBeenCalledWith(expected.id);
    expect(note).toHaveBeenCalledTimes(1);
  });

  it('opens the note menu from the list and persists an edit lock across reloads', async () => {
    const text = 'Meeting notes';
    const note: Note = {
      ...section,
      title: text,
      preview: '',
      bodyText: text,
      body: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      },
      bodyHash: '',
      folderId: null,
      pinned: false,
      tagIds: [],
      createdAt: section.updatedAt,
      editedAt: section.updatedAt,
    };
    const backlinks = vi.fn(async () => []);
    const repo = fake({
      note: async () => note,
      notes: async () => [note],
      backlinks,
    });
    const path = `/app/note/${note.id}`;
    const app = mount(repo, path);

    await screen.findByRole('button', { name: 'Text formatting' });
    const article = within(screen.getByRole('article'));
    expect(
      article.getByRole('button', { name: 'Text formatting' }),
    ).toBeTruthy();
    expect(
      screen.getAllByRole('button', { name: 'Text formatting' }),
    ).toHaveLength(1);
    expect(article.queryByText(/Backlinks|No incoming links/)).toBeNull();
    expect(backlinks).toHaveBeenCalledWith(note.id);

    const list = within(screen.getByRole('region', { name: 'Notes' }));
    const row = await list.findByRole('button', {
      name: new RegExp(`^${text}`),
    });
    fireEvent.contextMenu(row, { clientX: 100, clientY: 120 });
    const menu = within(
      screen.getByRole('dialog', { name: `Actions for ${text}` }),
    );
    for (const name of ['Pin Note', 'Delete', 'Add tag']) {
      expect(article.queryByRole('button', { name })).toBeNull();
      expect(menu.getByRole('button', { name })).toBeTruthy();
    }
    expect(article.queryByRole('button', { name: 'Move to' })).toBeNull();
    const moveTo = menu.getByRole('button', { name: 'Move to' });
    expect(moveTo.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(moveTo);
    const destinations = within(
      menu.getByRole('group', { name: 'Move note to folder' }),
    );
    expect(
      destinations
        .getByRole('button', { name: 'No folder' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(moveTo);
    expect(
      menu.queryByRole('group', { name: 'Move note to folder' }),
    ).toBeNull();
    const readOnly = menu.getByRole('switch', { name: 'Read only' });
    expect(readOnly.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(readOnly);
    expect(
      article
        .getByRole('textbox', { name: 'Note body' })
        .getAttribute('contenteditable'),
    ).toBe('false');
    expect(
      article.queryByRole('button', { name: 'Text formatting' }),
    ).toBeNull();
    app.unmount();
    mount(repo, path);
    const editor = await screen.findByRole('textbox', { name: 'Note body' });
    expect(editor.getAttribute('contenteditable')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Note actions' }));
    const unlock = screen.getByRole('switch', { name: 'Read only' });
    expect(unlock.getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(unlock, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Note actions' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Note actions' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Read only' }));
    expect(editor.getAttribute('contenteditable')).toBe('true');
  });

  it('asks before deleting from every path and deletes only on confirm', async () => {
    const text = 'Groceries';
    const note: Note = {
      ...section,
      title: text,
      preview: '',
      bodyText: text,
      body: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      },
      bodyHash: '',
      folderId: null,
      pinned: false,
      tagIds: [],
      createdAt: section.updatedAt,
      editedAt: section.updatedAt,
    };
    const deleteNote = vi.fn(async () => {});
    mount(
      fake({
        note: async () => note,
        notes: async () => [note],
        backlinks: async () => [],
        deleteNote,
      }),
      `/app/note/${note.id}`,
    );
    await screen.findByRole('textbox', { name: 'Note body' });
    const list = within(screen.getByRole('region', { name: 'Notes' }));
    const row = await list.findByRole('button', {
      name: new RegExp(`^${text}`),
    });
    const dialog = () =>
      screen.getByRole('alertdialog', { name: `Delete "${text}"?` });
    const cancelDialog = () => {
      expect(
        within(dialog()).getByText(
          'It will move to Recently Deleted for 30 days.',
        ),
      ).toBeTruthy();
      expect(document.activeElement).toBe(
        within(dialog()).getByRole('button', { name: 'Cancel' }),
      );
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(screen.queryByRole('alertdialog')).toBeNull();
    };
    // Row "..." menu.
    fireEvent.click(list.getByRole('button', { name: `Actions for ${text}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    cancelDialog();
    // Right-click.
    fireEvent.contextMenu(row, { clientX: 100, clientY: 120 });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    cancelDialog();
    // Keyboard shortcut on the focused row.
    row.focus();
    fireEvent.keyDown(row, { key: 'Backspace', metaKey: true });
    cancelDialog();
    // Note header "..." menu, confirmed with Enter.
    fireEvent.click(screen.getByRole('button', { name: 'Note actions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(deleteNote).not.toHaveBeenCalled();
    fireEvent.keyDown(
      within(dialog()).getByRole('button', { name: 'Cancel' }),
      { key: 'Enter' },
    );
    await vi.waitFor(() => expect(deleteNote).toHaveBeenCalledWith(note.id));
    expect(deleteNote).toHaveBeenCalledTimes(1);
  });

  it('deletes a note for good straight away with Delete Immediately', async () => {
    const note = makeNote('Scratch');
    const calls: string[] = [];
    mount(
      fake({
        note: async () => note,
        notes: async () => [note],
        backlinks: async () => [],
        deleteNote: async (id: string) => void calls.push(`delete ${id}`),
        purgeNote: async (id: string) => void calls.push(`purge ${id}`),
      }),
      `/app/note/${note.id}`,
    );
    await screen.findByRole('textbox', { name: 'Note body' });
    fireEvent.click(screen.getByRole('button', { name: 'Note actions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('alertdialog', {
      name: 'Delete "Scratch"?',
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Delete Immediately' }),
    );
    // Into Recently Deleted and out again, so the server purges it too.
    await vi.waitFor(() =>
      expect(calls).toEqual([`delete ${note.id}`, `purge ${note.id}`]),
    );
  });

  it('asks for the lock password to delete a locked note, from the menu and the keyboard', async () => {
    const { verifier } = await createVerifier('hunter22', undefined, 1000);
    const locked = { ...makeNote('Diary'), locked: true as const };
    const deleteNote = vi.fn(async () => {});
    mount(
      fake({
        notes: async () => [locked],
        deleteNote,
        settings: async () => ({
          userId: user.id,
          data: { noteLock: verifier },
          version: 1,
        }),
      }),
    );
    const list = within(await screen.findByRole('region', { name: 'Notes' }));
    const row = await list.findByRole('button', { name: /^Locked ?Diary/ });
    fireEvent.click(list.getByRole('button', { name: 'Actions for Diary' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    let dialog = within(screen.getByRole('alertdialog'));
    const field = () =>
      dialog.getByLabelText<HTMLInputElement>('Lock password');
    expect(field().value).toBe('');
    fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));
    expect((await dialog.findByRole('alert')).textContent).toMatch(/Enter/);
    fireEvent.change(field(), { target: { value: 'wrong' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));
    await vi.waitFor(() =>
      expect(dialog.getByRole('alert').textContent).toMatch(/Wrong/),
    );
    expect(deleteNote).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // Keyboard: Cmd+Backspace on the row asks too.
    row.focus();
    fireEvent.keyDown(row, { key: 'Backspace', metaKey: true });
    dialog = within(screen.getByRole('alertdialog'));
    fireEvent.change(field(), { target: { value: 'hunter22' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));
    await vi.waitFor(() => expect(deleteNote).toHaveBeenCalledWith(locked.id));
  });

  it('selects notes with Cmd and Shift, then moves and deletes them together', async () => {
    const { verifier } = await createVerifier('hunter22', undefined, 1000);
    const notes = [
      makeNote('Alpha', 3),
      makeNote('Beta', 2),
      { ...makeNote('Gamma', 1), locked: true as const },
    ];
    const folder: Folder = {
      ...section,
      id: crypto.randomUUID(),
      name: 'Archive',
      sectionId: null,
      parentId: null,
      children: [],
    };
    const updateNote = vi.fn(async (id: string) =>
      notes.find((n) => n.id === id)!,
    );
    const deleteNote = vi.fn(async () => {});
    mount(
      fake({
        notes: async () => notes,
        folders: async () => [folder],
        updateNote,
        deleteNote,
        settings: async () => ({
          userId: user.id,
          data: { noteLock: verifier },
          version: 1,
        }),
      }),
    );
    const list = within(await screen.findByRole('region', { name: 'Notes' }));
    const row = (title: string) =>
      list.getByRole('button', { name: new RegExp(`^(Locked ?)?${title}`) });
    await list.findByRole('button', { name: /^Alpha/ });
    fireEvent.click(row('Alpha'), { metaKey: true });
    fireEvent.click(row('Beta'), { metaKey: true });
    const panel = () =>
      within(screen.getByRole('region', { name: 'Selected notes' }));
    expect(panel().getByText('2 notes selected')).toBeTruthy();
    fireEvent.click(row('Gamma'), { shiftKey: true });
    expect(panel().getByText('3 notes selected')).toBeTruthy();
    fireEvent.change(panel().getByLabelText('Move to folder'), {
      target: { value: folder.id },
    });
    await vi.waitFor(() => expect(updateNote).toHaveBeenCalledTimes(3));
    expect(updateNote).toHaveBeenCalledWith(notes[0]!.id, {
      folderId: folder.id,
    });
    expect(screen.queryByRole('region', { name: 'Selected notes' })).toBeNull();
    // Select all with Cmd+A in the list, Esc clears, select again and delete.
    row('Alpha').focus();
    fireEvent.keyDown(row('Alpha'), { key: 'a', metaKey: true });
    expect(panel().getByText('3 notes selected')).toBeTruthy();
    fireEvent.keyDown(row('Alpha'), { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Selected notes' })).toBeNull();
    fireEvent.keyDown(row('Alpha'), { key: 'a', metaKey: true });
    fireEvent.click(panel().getByRole('button', { name: 'Delete' }));
    const dialog = within(screen.getByRole('alertdialog'));
    expect(dialog.getByText(/1 of these notes is locked/)).toBeTruthy();
    fireEvent.change(dialog.getByLabelText('Lock password'), {
      target: { value: 'hunter22' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));
    await vi.waitFor(() => expect(deleteNote).toHaveBeenCalledTimes(3));
  });

  it('keeps a note card where it was dragged', async () => {
    const notes = [
      makeNote('Alpha', 3),
      makeNote('Beta', 2),
      makeNote('Gamma', 1),
    ];
    const updateNote = vi.fn(
      async (id: string, input: { position?: number | null }) => {
        const index = notes.findIndex((n) => n.id === id);
        notes[index] = { ...notes[index]!, ...input };
        return notes[index]!;
      },
    );
    mount(
      fake({
        notes: async () => notes.map((n) => ({ ...n })),
        note: async (id) => notes.find((n) => n.id === id)!,
        updateNote,
      }),
    );
    await screen.findByText('Gamma');
    const titles = () =>
      Array.from(
        document.querySelectorAll('.note-rows li[data-note-id] strong'),
        (node) => node.textContent,
      );
    expect(titles()).toEqual(['Alpha', 'Beta', 'Gamma']);
    const order = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>('.note-rows li[data-note-id]'),
        (node) => node.dataset.noteId,
      );
    const spy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const index = order().indexOf(this.dataset.noteId);
        if (index < 0) return { top: 0, height: 600, bottom: 600 } as DOMRect;
        return {
          top: index * 64,
          height: 64,
          bottom: index * 64 + 64,
        } as DOMRect;
      });
    try {
      const alpha = screen.getByText('Alpha').closest('button')!;
      fireEvent.pointerDown(alpha, {
        button: 0,
        pointerId: 7,
        pointerType: 'mouse',
        clientY: 10,
      });
      fireEvent.pointerMove(window, { pointerId: 7, clientY: 30 });
      fireEvent.pointerMove(window, { pointerId: 7, clientY: 150 });
      fireEvent.pointerUp(window, { pointerId: 7, clientY: 150 });
      fireEvent.click(alpha);
    } finally {
      spy.mockRestore();
    }
    await vi.waitFor(() => expect(updateNote).toHaveBeenCalled());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(titles()).toEqual(['Beta', 'Gamma', 'Alpha']);
  });

  it('restores or deletes immediately from Recently Deleted, one or many', async () => {
    const trashed = [
      { ...makeNote('Old one', 2), deletedAt: section.updatedAt },
      { ...makeNote('Old two', 1), deletedAt: section.updatedAt },
    ];
    const restoreNote = vi.fn(async (id: string) =>
      trashed.find((n) => n.id === id)!,
    );
    const purgeNote = vi.fn(async () => {});
    mount(
      fake({
        notes: async (filters) => (filters?.deleted ? trashed : []),
        restoreNote,
        purgeNote,
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: /Recently Deleted/ }),
    );
    const list = within(screen.getByRole('region', { name: 'Notes' }));
    await list.findByRole('button', { name: /^Old one/ });
    // The menu offers Delete Immediately right under Restore.
    fireEvent.click(list.getByRole('button', { name: 'Actions for Old one' }));
    const items = screen
      .getAllByRole('button')
      .map((button) => button.textContent);
    expect(items.indexOf('Delete Immediately')).toBe(
      items.indexOf('Restore') + 1,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete Immediately' }));
    const dialog = within(screen.getByRole('alertdialog'));
    expect(dialog.getByText('Delete "Old one" permanently?')).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));
    await vi.waitFor(() =>
      expect(purgeNote).toHaveBeenCalledWith(trashed[0]!.id),
    );
    // Bulk: Restore and Delete Immediately.
    const row = (title: string) =>
      list.getByRole('button', { name: new RegExp(`^${title}`) });
    fireEvent.click(row('Old one'), { metaKey: true });
    fireEvent.click(row('Old two'), { metaKey: true });
    const panel = within(
      screen.getByRole('region', { name: 'Selected notes' }),
    );
    fireEvent.click(panel.getByRole('button', { name: 'Restore' }));
    await vi.waitFor(() => expect(restoreNote).toHaveBeenCalledTimes(2));
    fireEvent.click(row('Old one'), { metaKey: true });
    fireEvent.click(row('Old two'), { metaKey: true });
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Selected notes' })).getByRole(
        'button',
        { name: 'Delete Immediately' },
      ),
    );
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Delete',
      }),
    );
    await vi.waitFor(() => expect(purgeNote).toHaveBeenCalledTimes(3));
  });

  it('shows list and editor skeletons until their queries resolve', async () => {
    const pending = () => new Promise<never>(() => {});
    mount(fake({ notes: pending, note: pending }), `/app/note/${section.id}`);
    expect(
      (await screen.findByLabelText('Loading notes')).getAttribute('aria-busy'),
    ).toBe('true');
    expect(
      screen.getByLabelText('Loading note').getAttribute('aria-busy'),
    ).toBe('true');
  });

  const noteNamed = (
    title: string,
    index: number,
    folderId?: string,
  ): Note => ({
    ...section,
    id: `00000000-0000-4000-8000-00000000000${index}`,
    title,
    preview: '',
    bodyText: title,
    body: {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: title }] },
      ],
    },
    bodyHash: '',
    folderId: folderId ?? null,
    pinned: false,
    tagIds: [],
    createdAt: section.updatedAt,
    editedAt: `2026-01-0${9 - index}T00:00:00.000Z`,
  });
  const shown = (text: string) =>
    vi.waitFor(
      () =>
        expect(
          screen.getByRole('textbox', { name: 'Note body' }).textContent,
        ).toBe(text),
      settle,
    );

  it('opens the next note after deleting, the previous for the last one, then none', async () => {
    let all = [noteNamed('One', 1), noteNamed('Two', 2), noteNamed('Three', 3)];
    mount(
      fake({
        note: async (id) => all.find((note) => note.id === id)!,
        notes: async () => all,
        backlinks: async () => [],
        deleteNote: async (id) => {
          all = all.filter((note) => note.id !== id);
        },
      }),
      `/app/note/${all[1]!.id}`,
    );
    const remove = async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Note actions' }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    };
    await shown('Two');
    await screen.findByRole('button', { name: /^Three/ });
    await remove();
    await shown('Three');
    await remove();
    await shown('One');
    await remove();
    expect(await screen.findByText('Select or create a note.')).toBeTruthy();
  });

  it('opens the first note of a folder on the first click', async () => {
    const folder = {
      ...section,
      id: user.id,
      name: 'Plans',
      sectionId: null,
      parentId: null,
      image: null,
      children: [],
    } as unknown as Folder;
    const all = [noteNamed('One', 1), noteNamed('Planned', 2, folder.id)];
    mount(
      fake({
        folders: async () => [folder],
        note: async (id) => all.find((note) => note.id === id)!,
        notes: async (filter) =>
          all.filter(
            (note) => !filter?.folderId || note.folderId === filter.folderId,
          ),
        backlinks: async () => [],
      }),
    );
    await shown('One');
    fireEvent.click(await screen.findByRole('button', { name: /^Plans/ }));
    await shown('Planned');
    // Again with both lists cached.
    fireEvent.click(screen.getByRole('button', { name: /^All Notes/ }));
    await shown('One');
    fireEvent.click(screen.getByRole('button', { name: /^Plans/ }));
    await shown('Planned');
  });

  // A section holding Plans, which holds Sub; one note in Sub, one unfiled.
  const sectionTree = () => {
    const calls: string[] = [];
    const sub = {
      ...section,
      id: '00000000-0000-4000-8000-0000000000f2',
      name: 'Sub',
      sectionId: section.id,
      parentId: '00000000-0000-4000-8000-0000000000f1',
      image: null,
      children: [],
    } as unknown as Folder;
    const top = {
      ...sub,
      id: '00000000-0000-4000-8000-0000000000f1',
      name: 'Plans',
      parentId: null,
      children: [sub],
    } as unknown as Folder;
    const inside = noteNamed('Inside', 2, sub.id);
    const all = [noteNamed('One', 1), inside];
    mount(
      fake({
        folders: async () => [top],
        note: async (id) => all.find((note) => note.id === id)!,
        notes: async (filter) =>
          all.filter(
            (note) => !filter?.folderId || note.folderId === filter.folderId,
          ),
        backlinks: async () => [],
        deleteNote: async (id) => void calls.push(`note ${id}`),
        deleteFolder: async (id) => void calls.push(`folder ${id}`),
        deleteSection: async (id) => void calls.push(`section ${id}`),
      }),
    );
    const ask = async (name: string) => {
      fireEvent.click(
        await screen.findByRole('button', { name: `Actions for ${name}` }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      return within(
        await screen.findByRole('alertdialog', { name: `Delete "${name}"?` }),
      );
    };
    return { calls, ask, sub, top, inside };
  };

  it('deletes a section keeping its folders, or with the notes inside', async () => {
    const tree = sectionTree();
    await shown('One');
    let dialog = await tree.ask('Work');
    fireEvent.click(dialog.getByRole('button', { name: 'Keep folders' }));
    await vi.waitFor(() =>
      expect(tree.calls).toEqual([`section ${section.id}`]),
    );
    tree.calls.length = 0;
    dialog = await tree.ask('Work');
    expect(
      dialog.getByRole('button', { name: 'Delete notes inside' }).className,
    ).toContain('confirm-dialog-immediate');
    fireEvent.click(
      dialog.getByRole('button', { name: 'Delete notes inside' }),
    );
    // Notes to Recently Deleted first, then folders from the deepest up.
    await vi.waitFor(() =>
      expect(tree.calls).toEqual([
        `note ${tree.inside.id}`,
        `folder ${tree.sub.id}`,
        `folder ${tree.top.id}`,
        `section ${section.id}`,
      ]),
    );
  });

  it('deletes an empty section or folder without asking', async () => {
    const calls: string[] = [];
    const empty = { ...plans(), name: 'Empty' };
    mount(
      fake({
        folders: async () => [empty],
        notes: async (filter) =>
          filter?.folderId ? [] : [noteNamed('One', 1)],
        note: async () => noteNamed('One', 1),
        backlinks: async () => [],
        deleteFolder: async (id) => void calls.push(`folder ${id}`),
        deleteSection: async (id) => void calls.push(`section ${id}`),
      }),
    );
    await shown('One');
    for (const [index, name] of ['Work', 'Empty'].entries()) {
      fireEvent.click(
        await screen.findByRole('button', { name: `Actions for ${name}` }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      await vi.waitFor(() => expect(calls).toHaveLength(index + 1));
    }
    await vi.waitFor(() =>
      expect(calls).toEqual([`section ${section.id}`, `folder ${empty.id}`]),
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('deletes a folder keeping its notes, or with all its notes', async () => {
    const tree = sectionTree();
    await shown('One');
    let dialog = await tree.ask('Plans');
    fireEvent.click(dialog.getByRole('button', { name: 'Keep notes' }));
    await vi.waitFor(() =>
      expect(tree.calls).toEqual([`folder ${tree.top.id}`]),
    );
    tree.calls.length = 0;
    dialog = await tree.ask('Plans');
    fireEvent.click(dialog.getByRole('button', { name: 'Delete all notes' }));
    await vi.waitFor(() =>
      expect(tree.calls).toEqual([
        `note ${tree.inside.id}`,
        `folder ${tree.sub.id}`,
        `folder ${tree.top.id}`,
      ]),
    );
  });

  const plans = () =>
    ({
      ...section,
      id: user.id,
      name: 'Plans',
      sectionId: null,
      parentId: null,
      image: null,
      children: [],
    }) as unknown as Folder;

  it('restores the last folder and note on this device, or falls back to All Notes', async () => {
    const folder = plans();
    const all = [
      noteNamed('One', 1),
      noteNamed('Planned', 3, folder.id),
      noteNamed('Older plan', 2, folder.id),
    ];
    const repository = (folders: Folder[]) =>
      fake({
        folders: async () => folders,
        note: async (id) => all.find((note) => note.id === id)!,
        notes: async (filter) =>
          all.filter(
            (note) => !filter?.folderId || note.folderId === filter.folderId,
          ),
        backlinks: async () => [],
      });
    const key = `notex-last-view:${user.id}`;
    localStorage.setItem(
      key,
      JSON.stringify({
        scope: { kind: 'folder', id: folder.id },
        noteId: all[2]!.id,
      }),
    );
    const view = mount(repository([folder]));
    expect(await screen.findByRole('heading', { name: 'Plans' })).toBeTruthy();
    await shown('Older plan');
    view.unmount();
    // The folder was deleted elsewhere since the last launch.
    mount(repository([]));
    expect(
      await screen.findByRole('heading', { name: 'All Notes' }),
    ).toBeTruthy();
    // The remembered note is still listed there, so it stays open.
    await shown('Older plan');
    expect(JSON.parse(localStorage.getItem(key)!).scope).toEqual({
      kind: 'all',
    });
  });

  it('reopens the last note shown, not the last one edited', async () => {
    const all = [
      noteNamed('One', 1),
      noteNamed('Two', 2),
      noteNamed('Three', 3),
    ];
    const repository = () =>
      fake({
        note: async (id) => all.find((note) => note.id === id)!,
        notes: async () => all,
        backlinks: async () => [],
      });
    // An older save remembered "One" as the last edited note.
    localStorage.setItem(
      `notex-last-view:${user.id}`,
      JSON.stringify({
        scope: { kind: 'all' },
        noteId: all[0]!.id,
        edited: { scope: { kind: 'all' }, noteId: all[0]!.id },
      }),
    );
    const view = mount(repository());
    await shown('One');
    const list = within(await screen.findByRole('region', { name: 'Notes' }));
    fireEvent.click(await list.findByRole('button', { name: /^Two/ }));
    await shown('Two');
    fireEvent.click(await list.findByRole('button', { name: /^Three/ }));
    await shown('Three');
    view.unmount();
    mount(repository());
    await shown('Three');
  });

  it('goes back and forward through the notes shown', async () => {
    const all = [
      noteNamed('One', 1),
      noteNamed('Two', 2),
      noteNamed('Three', 3),
    ];
    localStorage.setItem(
      `notex-last-view:${user.id}`,
      JSON.stringify({ scope: { kind: 'all' }, noteId: all[0]!.id }),
    );
    mount(
      fake({
        note: async (id) => all.find((note) => note.id === id)!,
        notes: async () => all,
        backlinks: async () => [],
      }),
    );
    await shown('One');
    const list = within(await screen.findByRole('region', { name: 'Notes' }));
    const back = screen.getByRole('button', { name: 'Back' });
    const forward = screen.getByRole('button', { name: 'Forward' });
    expect(back).toHaveProperty('disabled', true);
    fireEvent.click(await list.findByRole('button', { name: /^Two/ }));
    await shown('Two');
    fireEvent.click(await list.findByRole('button', { name: /^Three/ }));
    await shown('Three');
    fireEvent.click(back);
    await shown('Two');
    fireEvent.keyDown(window, { key: '[', metaKey: true });
    await shown('One');
    expect(back).toHaveProperty('disabled', true);
    fireEvent.click(forward);
    await shown('Two');
    fireEvent.keyDown(window, { key: ']', metaKey: true });
    await shown('Three');
    expect(forward).toHaveProperty('disabled', true);
  });

  it("leaves a folder's first note out of Back and Forward until it is clicked", async () => {
    const folder = plans();
    const all = [
      noteNamed('Alpha', 1),
      noteNamed('Bravo', 2, folder.id),
      noteNamed('Charlie', 3, folder.id),
    ];
    localStorage.setItem(
      `notex-last-view:${user.id}`,
      JSON.stringify({ scope: { kind: 'all' }, noteId: all[0]!.id }),
    );
    mount(
      fake({
        folders: async () => [folder],
        note: async (id) => all.find((note) => note.id === id)!,
        notes: async (query) =>
          query?.folderId ? all.filter((note) => note.folderId) : all,
        backlinks: async () => [],
      }),
    );
    await shown('Alpha');
    fireEvent.click(await screen.findByRole('button', { name: /^Plans/ }));
    await shown('Bravo');
    const back = screen.getByRole('button', { name: 'Back' });
    // Back from the note that opened by itself returns to Alpha.
    expect(back).toHaveProperty('disabled', false);
    const list = within(await screen.findByRole('region', { name: 'Notes' }));
    fireEvent.click(await list.findByRole('button', { name: /^Charlie/ }));
    await shown('Charlie');
    fireEvent.click(back);
    await shown('Alpha');
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    await shown('Charlie');
  });

  it('starts the first note when an empty folder is opened', async () => {
    const folder = plans();
    const all = [noteNamed('One', 1)];
    const createNote = vi.fn(
      async (input: Parameters<NotesRepository['createNote']>[0]) => {
        const note = {
          ...noteNamed('', 2, folder.id),
          id: input.id,
        };
        all.push(note);
        return note;
      },
    );
    mount(
      fake({
        folders: async () => [folder],
        note: async (id) => all.find((note) => note.id === id)!,
        notes: async (filter) =>
          all.filter(
            (note) => !filter?.folderId || note.folderId === filter.folderId,
          ),
        backlinks: async () => [],
        createNote,
      }),
    );
    await shown('One');
    fireEvent.click(await screen.findByRole('button', { name: /^Plans/ }));
    await vi.waitFor(() => expect(createNote).toHaveBeenCalledTimes(1));
    expect(createNote.mock.calls[0]![0].folderId).toBe(folder.id);
  });

  it('opens the most recent list when switching to Lists', async () => {
    const folder = plans();
    const all = [noteNamed('One', 1, folder.id)];
    const list = {
      ...section,
      id: '00000000-0000-4000-8000-0000000000aa',
      folderId: folder.id,
      title: 'Compra',
      pinned: false,
      createdAt: section.updatedAt,
    };
    mount(
      fake({
        folders: async () => [folder],
        note: async (id) => all.find((note) => note.id === id)!,
        notes: async () => all,
        backlinks: async () => [],
        lists: async () => [{ ...list, total: 0, done: 0 }],
        list: async () => ({ list, items: [] }),
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /^Plans/ }));
    await shown('One');
    fireEvent.click(screen.getByRole('tab', { name: 'Lists' }));
    expect(
      (
        (await screen.findByRole('textbox', {
          name: 'List name',
        })) as HTMLInputElement
      ).value,
    ).toBe('Compra');
    expect(screen.queryByRole('textbox', { name: 'Note body' })).toBeNull();
  });

  it('goes back to Notes and opens the first note when a folder is picked on Lists', async () => {
    const folder = plans();
    const work = {
      ...folder,
      id: '00000000-0000-4000-8000-0000000000bb',
      name: 'Work',
    } as Folder;
    const all = [noteNamed('One', 1, folder.id), noteNamed('Two', 2, work.id)];
    const list = {
      ...section,
      id: '00000000-0000-4000-8000-0000000000aa',
      folderId: folder.id,
      title: 'Compra',
      pinned: false,
      createdAt: section.updatedAt,
    };
    mount(
      fake({
        folders: async () => [folder, work],
        note: async (id) => all.find((note) => note.id === id)!,
        notes: async (filter) =>
          all.filter(
            (note) => !filter?.folderId || note.folderId === filter.folderId,
          ),
        backlinks: async () => [],
        lists: async () => [{ ...list, total: 0, done: 0 }],
        list: async () => ({ list, items: [] }),
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /^Plans/ }));
    await shown('One');
    fireEvent.click(screen.getByRole('tab', { name: 'Lists' }));
    await screen.findByRole('textbox', { name: 'List name' });
    const pickWork = () =>
      fireEvent.click(
        within(
          screen.getByRole('complementary', { name: 'Folders and views' }),
        ).getAllByRole('button', { name: /^Work/ })[0]!,
      );
    pickWork();
    await shown('Two');
    expect(
      screen.getByRole('tab', { name: 'Notes' }).getAttribute('aria-selected'),
    ).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Lists' }));
    await screen.findByRole('textbox', { name: 'List name' });
    pickWork();
    await shown('Two');
  });

  it('goes back from a list to the note before it, with Notes selected in the column', async () => {
    const folder = plans();
    const all = [noteNamed('One', 1, folder.id)];
    const list = {
      ...section,
      id: '00000000-0000-4000-8000-0000000000aa',
      folderId: folder.id,
      title: 'Compra',
      pinned: false,
      createdAt: section.updatedAt,
    };
    mount(
      fake({
        folders: async () => [folder],
        note: async (id) => all.find((note) => note.id === id)!,
        notes: async () => all,
        backlinks: async () => [],
        lists: async () => [{ ...list, total: 0, done: 0 }],
        list: async () => ({ list, items: [] }),
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /^Plans/ }));
    await shown('One');
    // Opened by itself with the folder; a click makes it a visit.
    const column = within(await screen.findByRole('region', { name: 'Notes' }));
    fireEvent.click(await column.findByRole('button', { name: /^One/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'Lists' }));
    await screen.findByRole('textbox', { name: 'List name' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await shown('One');
    await vi.waitFor(() =>
      expect(
        screen
          .getByRole('tab', { name: 'Notes' })
          .getAttribute('aria-selected'),
      ).toBe('true'),
    );
    expect(screen.queryByRole('textbox', { name: 'List name' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    await screen.findByRole('textbox', { name: 'List name' });
    expect(
      screen.getByRole('tab', { name: 'Lists' }).getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('flushes pending edits on window blur and note switch before the draft timer', async () => {
    const note: Note = {
      ...section,
      title: 'First',
      preview: '',
      bodyText: '',
      body: { type: 'doc', content: [{ type: 'paragraph' }] },
      bodyHash: '',
      folderId: null,
      pinned: false,
      tagIds: [],
      createdAt: section.updatedAt,
      editedAt: section.updatedAt,
    };
    const other = { ...note, id: user.id, title: 'Second' };
    const updateNote = vi.fn<NotesRepository['updateNote']>(
      async (_, edit) => ({
        ...note,
        body: noteBody.parse(edit.body),
        editedAt: edit.editedAt!,
      }),
    );
    mount(
      fake({
        note: async (id) => (id === note.id ? note : other),
        notes: async () => [note, other],
        updateNote,
        backlinks: async () => [other],
      }),
      `/app/note/${note.id}`,
    );
    const element = await screen.findByRole('textbox', { name: 'Note body' });
    const editor = (
      element as HTMLElement & { editor: import('@tiptap/core').Editor }
    ).editor;
    const backlinks = await screen.findByRole('button', {
      name: 'Backlinks 1',
    });
    expect(
      document
        .getElementById(backlinks.getAttribute('popovertarget')!)
        ?.getAttribute('popover'),
    ).toBe('auto');
    const second = await within(
      screen.getByRole('region', { name: 'Notes' }),
    ).findByRole('button', { name: /^Second/ });
    vi.useFakeTimers();
    try {
      act(() => {
        editor.commands.insertContent('one');
      });
      expect(updateNote).not.toHaveBeenCalled();
      await act(async () => {
        fireEvent(window, new Event('blur'));
      });
      expect(updateNote).toHaveBeenCalledTimes(1);
      act(() => {
        editor.commands.insertContent('two');
      });
      await act(async () => {
        fireEvent.click(second);
      });
      expect(updateNote).toHaveBeenCalledTimes(2);
      expect(updateNote.mock.calls[1]?.[1].body).toEqual(
        bodyJSON(editor.state.doc),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('resizes the note list within the available space and remembers its width', async () => {
    const { unmount } = mount(fake());
    const divider = await screen.findByRole('separator', {
      name: 'Resize note list',
    });
    const list = screen.getByRole('region', { name: 'Notes' });
    const editor = screen.getByRole('main', { name: 'Editor' });
    editor.style.minWidth = '320px';
    const width = () =>
      Number.parseInt(list.style.getPropertyValue('--note-list-width'), 10) ||
      240;
    vi.spyOn(list, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, 0, width(), 500),
    );
    vi.spyOn(editor, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(width(), 0, 570 - width(), 500),
    );
    Object.defineProperty(divider, 'setPointerCapture', { value: vi.fn() });
    fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: 240 });
    fireEvent.pointerMove(divider, { pointerId: 1, clientX: 400 });
    expect(width()).toBe(250);
    expect(readPanes().listWidth).toBeUndefined();
    fireEvent.pointerUp(divider, { pointerId: 1, clientX: 400 });
    expect(readPanes().listWidth).toBe(250);

    fireEvent.pointerDown(divider, { button: 0, pointerId: 2, clientX: 250 });
    fireEvent.pointerMove(divider, { pointerId: 2, clientX: 100 });
    expect(width()).toBe(200);
    fireEvent.pointerCancel(divider, { pointerId: 2 });
    expect(width()).toBe(250);

    fireEvent.keyDown(divider, { key: 'Home' });
    expect(width()).toBe(200);
    fireEvent.keyDown(divider, { key: 'ArrowRight' });
    expect(width()).toBe(216);
    const listToggle = screen.getByRole('button', { name: 'Note list' });
    fireEvent.click(listToggle);
    expect(
      screen.queryByRole('separator', { name: 'Resize note list' }),
    ).toBeNull();
    fireEvent.click(listToggle);
    act(() => usePanes.getState().toggleSection(section.id));
    expect(readPanes().listWidth).toBe(216);

    unmount();
    usePanes.setState(readPanes());
    mount(fake());
    const restoredList = await screen.findByRole('region', { name: 'Notes' });
    expect(restoredList.style.getPropertyValue('--note-list-width')).toBe(
      '216px',
    );
  });

  it('renders highlighted snippets as text, not markup', () => {
    const { container } = render(
      <div data-testid="snippet">
        <Snippet
          text={'before [[<img src=x onerror=alert(1)>]] and [[second]] after'}
        />
      </div>,
    );
    expect(
      within(screen.getByTestId('snippet')).getByText(
        '<img src=x onerror=alert(1)>',
      ).tagName,
    ).toBe('MARK');
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe(
      'before <img src=x onerror=alert(1)> and second after',
    );
  });

  it('encodes nullable list filters and sends cookies', async () => {
    const transport = vi.fn(async () => new Response('[]'));
    await new ApiRepository(transport).notes({
      sectionId: null,
      deleted: true,
    });
    expect(transport).toHaveBeenCalledWith(
      '/notes?sectionId=null&deleted=true&limit=100&offset=0',
      expect.objectContaining({ credentials: 'include' }),
    );
  });
});
