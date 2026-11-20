import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { afterEach, expect, it, vi } from 'vitest';
import styles from '../styles.css?raw';
import { RepositoryProvider } from '../data/context.js';
import { hashBody } from '../data/localContent.js';
import { ApiRepository, type Note } from '../data/repository.js';
import { Drafts } from './drafts.js';
import { NoteEditor } from './note-editor.js';

const id = 'a0cb9ca6-9791-4934-9555-36b169e8cad8';
const time = '2026-01-03T00:00:00.000Z';
const text = 'A long note with room to type in the middle. '.repeat(60);
const original: Note = {
  id,
  body: {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  },
  bodyText: text,
  title: 'Long note',
  preview: text,
  bodyHash: '',
  tagIds: [],
  pinned: false,
  folderId: null,
  version: 1,
  serverSeq: '1',
  deletedAt: null,
  editedAt: time,
  createdAt: time,
  updatedAt: time,
};

function mount(note: Note, repo: ApiRepository, drafts: Drafts) {
  const client = new QueryClient();
  const tree = (next: Note) => (
    <QueryClientProvider client={client}>
      <RepositoryProvider repository={repo}>
        <NoteEditor
          key={next.id}
          note={next}
          drafts={drafts}
          sortTasks={false}
          openNote={() => {}}
        />
      </RepositoryProvider>
    </QueryClientProvider>
  );
  const view = render(tree(note), {
    wrapper: ({ children }) => (
      <section className="editor-pane">
        <div className="editor-toolbar" />
        <article>
          <div className="note-tools" />
          {children}
        </article>
      </section>
    ),
  });
  const element = screen.getByRole('textbox', { name: 'Note body' });
  const editor = (element as HTMLElement & { editor: Editor }).editor;
  return { element, editor, show: (next: Note) => view.rerender(tree(next)) };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('does not constrain the width of the note, editor or toolbars', () => {
  const stylesheet = document.createElement('style');
  stylesheet.textContent = styles.replace("@import 'tailwindcss';", '');
  document.head.append(stylesheet);
  const repo = new ApiRepository();
  try {
    const { element } = mount(original, repo, new Drafts(repo, vi.fn()));
    const pane = element.closest('.editor-pane')!;
    for (const target of [
      pane,
      element,
      ...Array.from(
        pane.querySelectorAll(
          'article, .document-frame, .editor-content, .note-tools, .editor-toolbar',
        ),
      ),
    ]) {
      expect(['', 'none']).toContain(getComputedStyle(target).maxWidth);
    }
  } finally {
    stylesheet.remove();
  }
});

it('keeps unsuperseded local text and selection while waiting for save echoes', async () => {
  vi.useFakeTimers();
  const repo = new ApiRepository();
  const update = vi.spyOn(repo, 'updateNote');
  const drafts = new Drafts(repo, vi.fn());
  const { element, editor, show } = mount(original, repo, drafts);
  const transaction = vi.fn();
  editor.on('transaction', transaction);

  act(() => {
    editor.commands.setTextSelection(850);
    editor.commands.insertContent('typed here');
  });
  const { head } = editor.state.selection;
  const body = editor.getJSON() as Note['body'];
  const saved = {
    ...original,
    body,
    bodyHash: await hashBody(body),
    updatedAt: new Date(Date.parse(time) + 1500).toISOString(),
  };
  update.mockResolvedValue(saved);
  transaction.mockClear();

  await act(() => vi.advanceTimersByTimeAsync(1500));
  expect(update).toHaveBeenCalledTimes(1);
  expect(editor.getJSON()).toEqual(body);
  expect(editor.state.selection.head).toBe(head);
  show(saved);
  act(() => editor.commands.setTextSelection({ from: head - 6, to: head }));
  transaction.mockClear();
  show({ ...saved, body: structuredClone(body), serverSeq: '2' });
  expect(screen.getByRole('textbox', { name: 'Note body' })).toBe(element);
  expect(editor.state.selection).toMatchObject({ anchor: head - 6, head });
  expect(transaction).not.toHaveBeenCalled();
});

it('defers an external body while typing, then preserves the selected text', async () => {
  vi.useFakeTimers();
  const repo = new ApiRepository();
  const update = vi.spyOn(repo, 'updateNote');
  const drafts = new Drafts(repo, vi.fn());
  const { element, editor, show } = mount(original, repo, drafts);
  act(() => {
    element.focus();
    editor.commands.setTextSelection(850);
    editor.commands.insertContent('typed here');
    editor.commands.setTextSelection({ from: 855, to: 860 });
  });
  expect(editor.isFocused).toBe(true);
  const body = editor.getJSON() as Note['body'];
  const saved = { ...original, body };
  update.mockResolvedValue(saved);
  const remote: Note = {
    ...saved,
    body: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: `${editor.getText()} External edit.` },
          ],
        },
      ],
    },
    serverSeq: '2',
  };
  show(remote);
  const checkSelection = () => {
    expect(editor.state.selection).toMatchObject({ anchor: 855, head: 860 });
    expect(editor.state.doc.textBetween(855, 860)).toBe(' here');
  };
  await act(() => vi.advanceTimersByTimeAsync(1999));
  expect(editor.getJSON()).toEqual(body);
  checkSelection();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(editor.getText()).toContain('External edit.');
  checkSelection();
  expect(update).toHaveBeenCalledTimes(1);

  const prefix = 'Remote prefix. ';
  show({
    ...remote,
    serverSeq: '3',
    body: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: prefix + editor.getText() }],
        },
      ],
    },
  });
  expect(editor.state.selection).toMatchObject({
    anchor: 855 + prefix.length,
    head: 860 + prefix.length,
  });
  expect(
    editor.state.doc.textBetween(
      editor.state.selection.from,
      editor.state.selection.to,
    ),
  ).toBe(' here');
  expect(screen.getByRole('textbox', { name: 'Note body' })).toBe(element);
});

it('applies a confirmed conflict even when the winning body matches the loaded body', async () => {
  vi.useFakeTimers();
  const repo = new ApiRepository();
  vi.spyOn(repo, 'updateNote').mockResolvedValue(original);
  const drafts = new Drafts(repo, vi.fn());
  const { editor } = mount(original, repo, drafts);
  act(() => {
    editor.commands.setTextSelection(850);
    editor.commands.insertContent('losing edit');
    editor.commands.setTextSelection(950);
  });
  await act(() => vi.advanceTimersByTimeAsync(1500));
  expect(editor.getText()).toBe(text);
  expect(editor.state.selection.head).toBe(950 - 'losing edit'.length);
});
