import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app.js';
import { RepositoryProvider } from './data/context.js';
import {
  ApiError,
  ApiRepository,
  type NotesRepository,
} from './data/repository.js';
import { readPanes, usePanes } from './panes.js';
import { Snippet } from './snippet.js';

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

function fake(overrides: Partial<NotesRepository> = {}): NotesRepository {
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
    reorderFolder: unexpected,
    deleteFolder: unexpected,
    notes: async () => [],
    note: unexpected,
    createNote: unexpected,
    updateNote: unexpected,
    deleteNote: unexpected,
    restoreNote: unexpected,
    backlinks: unexpected,
    tags: async () => [],
    createTag: unexpected,
    renameTag: unexpected,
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
}

function mount(repository: NotesRepository) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <RepositoryProvider repository={repository}>
        <MemoryRouter>
          <App />
        </MemoryRouter>
      </RepositoryProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  usePanes.setState({ ...readPanes(), mobile: 'list' });
});

describe('workspace', () => {
  it('signs in and loads notes through a replaceable repository', async () => {
    const login = vi.fn(async () => user);
    const notes = vi.fn(async () => []);
    mount(
      fake({
        me: async () => {
          throw new ApiError(401, 'Sign in required');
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
