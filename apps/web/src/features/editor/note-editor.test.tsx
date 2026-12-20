import { noteBody } from '@note/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { Profiler, type ProfilerOnRenderCallback } from 'react';
import { bodyJSON } from '../spelling/extension.js';
import { afterEach, expect, it, vi } from 'vitest';
import { styles } from '../../../test/styles.js';
import { RepositoryProvider } from '../../data/context.js';
import { hashBody } from '../../data/localContent.js';
import { ApiRepository, type Note } from '../../data/repository.js';
import { newDrafts, type Drafts } from './drafts.js';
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

const mount = (
  note: Note,
  repo: ApiRepository,
  drafts: Drafts,
  openNote = vi.fn<(id: string) => void>(),
  onRender?: ProfilerOnRenderCallback,
) => {
  const client = new QueryClient();
  const editorTree = (next: Note) => (
    <QueryClientProvider client={client}>
      <RepositoryProvider repository={repo}>
        <NoteEditor
          key={next.id}
          note={next}
          drafts={drafts}
          sortTasks={false}
          openNote={openNote}
        />
      </RepositoryProvider>
    </QueryClientProvider>
  );
  const tree = (next: Note) =>
    onRender ? (
      <Profiler id="note-editor" onRender={onRender}>
        {editorTree(next)}
      </Profiler>
    ) : (
      editorTree(next)
    );
  const view = render(tree(note), {
    wrapper: ({ children }) => (
      <section className="editor-pane">
        <article>{children}</article>
      </section>
    ),
  });
  const element = screen.getByRole('textbox', { name: 'Note body' });
  const editor = (element as HTMLElement & { editor: Editor }).editor;
  return {
    element,
    editor,
    show: (next: Note) => view.rerender(tree(next)),
  };
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('does not commit editor React renders for ordinary inline typing', () => {
  const repo = new ApiRepository();
  const drafts = newDrafts(repo, vi.fn());
  const commits = vi.fn<ProfilerOnRenderCallback>();
  const { editor } = mount(original, repo, drafts, vi.fn(), commits);
  act(() => {
    editor.commands.setTextSelection(12);
  });
  expect(commits).toHaveBeenCalled();
  commits.mockClear();

  for (const character of 'ordinary typing') {
    act(() => {
      const { state, view } = editor;
      view.dispatch(state.tr.insertText(character));
    });
  }

  expect(editor.state.doc.textContent).toContain('ordinary typing');
  expect(commits).not.toHaveBeenCalled();
});

const mountLinks = () => {
  const nativeDialog = HTMLDialogElement.prototype;
  if (!nativeDialog.showModal) {
    Object.defineProperties(nativeDialog, {
      showModal: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = true;
        },
      },
      close: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = false;
        },
      },
    });
  }
  const repo = new ApiRepository();
  const destination = {
    ...original,
    id: '4726a3ac-1b87-46a1-9e83-38ab404d787a',
    title: 'Meeting notes',
    snippet: '',
    rank: 0,
  };
  const search = vi.spyOn(repo, 'search').mockResolvedValue(
    [original, destination].map((note) => ({
      ...note,
      snippet: '',
      rank: 0,
    })),
  );
  const openNote = vi.fn<(id: string) => void>();
  const drafts = newDrafts(repo, vi.fn());
  const workspace = mount(original, repo, drafts, openNote);
  const dialog = (label = 'Add Link') =>
    within(screen.getByRole('dialog', { name: label }));
  const open = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Add Link' }));
  const select = (from: number, to = from) =>
    act(() => {
      workspace.editor.commands.setTextSelection({ from, to });
    });
  // jsdom cannot resolve screen coordinates to a ProseMirror position.
  vi.spyOn(workspace.editor.view, 'posAtCoords').mockImplementation(() => ({
    pos: workspace.editor.state.selection.from,
    inside: -1,
  }));
  return {
    ...workspace,
    dialog,
    open,
    select,
    search,
    openNote,
    destination,
    drafts,
  };
};

it('creates and follows a web link while preserving selected text and formatting', () => {
  const { element, editor, dialog, open, select, drafts } = mountLinks();
  const external = vi.spyOn(window, 'open').mockImplementation(() => null);
  select(1, 7);
  act(() => {
    editor.commands.setBold();
  });
  open();
  const target = dialog().getByRole('textbox', { name: 'Link To' });
  expect(document.activeElement).toBe(target);
  expect(
    dialog().getByRole<HTMLInputElement>('textbox', { name: 'Name' }).value,
  ).toBe('A long');
  fireEvent.change(target, { target: { value: 'example.com/notes' } });
  fireEvent.click(dialog().getByRole('button', { name: 'OK' }));
  const link = within(element).getByRole('link', { name: 'A long' });
  expect(link.getAttribute('href')).toBe('https://example.com/notes');
  expect(element.querySelector('strong a, a strong')).not.toBeNull();
  const read = drafts.get(id).pending?.body;
  expect(typeof read === 'function' && read()).toEqual(
    bodyJSON(editor.state.doc),
  );
  fireEvent.click(link, { ctrlKey: true });
  expect(external).toHaveBeenCalledWith(
    'https://example.com/notes',
    '_blank',
    'noopener,noreferrer',
  );

  select(3);
  open();
  const edit = dialog('Edit Link');
  fireEvent.change(edit.getByRole('textbox', { name: 'Link To' }), {
    target: { value: 'https://example.org/' },
  });
  fireEvent.click(edit.getByRole('button', { name: 'OK' }));
  expect(within(element).getByRole('link').getAttribute('href')).toBe(
    'https://example.org/',
  );
  select(3);
  open();
  fireEvent.click(
    dialog('Edit Link').getByRole('button', { name: 'Remove Link' }),
  );
  expect(within(element).queryByRole('link')).toBeNull();
  expect(element.textContent).toBe(text);
});

it('finds a note by title, inserts a named link, and opens that note', async () => {
  const { element, dialog, open, select, search, openNote, destination } =
    mountLinks();
  select(1, 7);
  open();
  fireEvent.change(dialog().getByRole('textbox', { name: 'Link To' }), {
    target: { value: 'Meeting' },
  });
  fireEvent.click(
    await dialog().findByRole('button', { name: destination.title }),
  );
  expect(search).toHaveBeenCalledWith('Meeting');
  fireEvent.change(dialog().getByRole('textbox', { name: 'Name' }), {
    target: { value: 'Agenda' },
  });
  fireEvent.click(dialog().getByRole('button', { name: 'OK' }));
  const link = within(element).getByRole('link', { name: 'Agenda' });
  expect(link.getAttribute('data-note-id')).toBe(destination.id);
  fireEvent.click(link);
  expect(openNote).toHaveBeenCalledWith(destination.id);
});

it('rejects invalid URLs and preserves the document and selection on cancel', () => {
  const { editor, dialog, open, select, drafts } = mountLinks();
  const before = editor.state.doc;
  select(1, 7);
  open();
  fireEvent.change(dialog().getByRole('textbox', { name: 'Link To' }), {
    target: { value: 'javascript:alert(1)' },
  });
  fireEvent.click(dialog().getByRole('button', { name: 'OK' }));
  expect(dialog().getByRole('alert').textContent).toContain('valid URL');
  fireEvent.click(dialog().getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(editor.state.doc).toBe(before);
  expect(editor.state.selection).toMatchObject({ from: 1, to: 7 });
  expect(drafts.get(id).pending).toBeUndefined();
});

it('replaces the >> shortcut with a note link using its title', async () => {
  const { element, editor, dialog, select, destination } = mountLinks();
  select(1);
  act(() => {
    editor.commands.insertContent('>>');
  });
  fireEvent.change(dialog().getByRole('textbox', { name: 'Link To' }), {
    target: { value: destination.title },
  });
  await dialog().findByRole('button', { name: destination.title });
  fireEvent.click(dialog().getByRole('button', { name: 'OK' }));
  expect(
    within(element).getByRole('link', { name: destination.title }),
  ).toBeTruthy();
  expect(element.textContent).not.toContain('>>');
});

it('pastes Markdown as editable note content and keeps it in the draft', () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  const repo = new ApiRepository();
  const drafts = newDrafts(repo, vi.fn());
  const { element, editor } = mount(
    { ...original, body: { type: 'doc', content: [{ type: 'paragraph' }] } },
    repo,
    drafts,
  );
  const markdown = [
    '# Project',
    '**Bold** and [Docs](https://example.com/).',
    '- [x] Done\n- [ ] Next',
    '| Name | Value |\n| --- | --- |\n| A | B |',
    '```js\nconst x = 1;\n```',
    '<strong>literal</strong>',
  ].join('\n\n');
  fireEvent.paste(element, {
    clipboardData: {
      getData: (type: string) => (type === 'text/plain' ? markdown : ''),
    },
  });
  expect(element.querySelector('h1')?.textContent).toBe('Project');
  expect(element.querySelector('strong')?.textContent).toBe('Bold');
  expect(element.querySelector('a')?.getAttribute('href')).toBe(
    'https://example.com/',
  );
  expect(element.querySelectorAll('li[data-type="taskItem"]')).toHaveLength(2);
  expect(
    element.querySelector('li[data-checked="true"] > div')?.textContent,
  ).toBe('Done');
  expect(element.querySelector('table')?.textContent).toContain('Value');
  expect(editor.getJSON().content).toContainEqual({
    type: 'codeBlock',
    attrs: { language: 'js' },
    content: [{ type: 'text', text: 'const x = 1;' }],
  });
  expect(element.textContent).toContain('<strong>literal</strong>');
  const read = drafts.get(id).pending?.body;
  expect(typeof read === 'function' && read()).toEqual(
    bodyJSON(editor.state.doc),
  );
});

it('cleans rich clipboard HTML without losing note structure or semantic marks', () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  const { element, editor } = mountLinks();
  const html =
    '<h2 class="apple">Topic</h2><p><font color="red"><span style="font-weight: 700;font-style: italic">Marked</span></font><span></span> <a href="https://example.com/">Link</a></p>' +
    '<ul><li>List</li></ul><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>Done</p></li></ul>' +
    '<table><tbody><tr><td>Cell</td></tr></tbody></table><pre><code>code</code></pre>';
  fireEvent.paste(element, {
    clipboardData: {
      files: [],
      getData: (type: string) => (type === 'text/html' ? html : ''),
    },
  });
  expect(element.querySelector('h2')?.textContent).toBe('Topic');
  expect(element.querySelector('strong em, em strong')?.textContent).toBe(
    'Marked',
  );
  expect(element.querySelector('a')?.getAttribute('href')).toBe(
    'https://example.com/',
  );
  expect(element.querySelector('[data-checked=true]')?.textContent).toContain(
    'Done',
  );
  expect(element.querySelector('td')?.textContent).toBe('Cell');
  expect(
    editor
      .getJSON()
      .content?.some((node: { type: string }) => node.type === 'codeBlock'),
  ).toBe(true);
  expect(
    element.querySelector('.apple, font, span[style*="font-weight"]'),
  ).toBeNull();
});

it('unwraps a large rich paste at the selection as a single undoable edit', () => {
  const { element, editor, select } = mountLinks();
  const original = editor.getJSON();
  select(1, 7);
  const html =
    '<p><font>' +
    '<span class="apple">word </span><em>marked</em> '.repeat(2500) +
    '</font><strong>end sentinel</strong></p>';
  fireEvent.paste(element, {
    clipboardData: {
      files: [],
      getData: (type: string) => (type === 'text/html' ? html : ''),
    },
  });
  expect(element.textContent).toContain('word marked');
  expect(element.querySelectorAll('em')).toHaveLength(2500);
  expect(element.querySelector('strong')?.textContent).toBe('end sentinel');
  expect(element.querySelector('font, .apple')).toBeNull();
  act(() => {
    expect(editor.commands.undo()).toBe(true);
  });
  expect(editor.getJSON()).toEqual(original);
});

it('switches to editable Markdown source and back without changing an untouched note', () => {
  vi.useFakeTimers();
  const repo = new ApiRepository();
  const drafts = newDrafts(repo, vi.fn());
  const { element, editor } = mount(
    { ...original, body: { type: 'doc', content: [{ type: 'paragraph' }] } },
    repo,
    drafts,
  );
  fireEvent.paste(element, {
    clipboardData: {
      getData: (type: string) =>
        type === 'text/plain' ? '# Plan\n\n- one\n- two' : '',
    },
  });
  const pasted = editor.getJSON();
  const before = drafts.get(id).pending;
  fireEvent.click(screen.getByRole('button', { name: 'Edit Markdown' }));
  const source = screen.getByRole<HTMLTextAreaElement>('textbox', {
    name: 'Markdown source',
  });
  expect(source.value).toBe('# Plan\n\n- one\n- two');
  expect(screen.queryByRole('button', { name: 'Add Link' })).toBeNull();
  // The Markdown header sits in the toolbar row, so the text does not move.
  const header = screen.getByRole('group', { name: 'Markdown editor' });
  expect(header.closest('.editor-toolbar')).not.toBeNull();
  expect(header.querySelector('.markdown-header-title')?.textContent).toBe(
    'Markdown editor',
  );
  expect(styles).toMatch(/\.editor-toolbar \{[^}]*min-block-size: calc\(/);
  fireEvent.click(screen.getByRole('button', { name: 'Back to note' }));
  expect(screen.queryByRole('group', { name: 'Markdown editor' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Edit Markdown' })).toBeTruthy();
  expect(editor.getJSON()).toEqual(pasted);
  expect(drafts.get(id).pending).toBe(before);

  fireEvent.click(screen.getByRole('button', { name: 'Edit Markdown' }));
  const edited = screen.getByRole<HTMLTextAreaElement>('textbox', {
    name: 'Markdown source',
  });
  fireEvent.input(edited, {
    target: { value: '# Plan\n\n- one\n- two\n- **three**' },
  });
  act(() => {
    vi.runOnlyPendingTimers();
  });
  expect(element.querySelectorAll('li')).toHaveLength(3);
  expect(element.querySelector('li strong')?.textContent).toBe('three');
  fireEvent.input(edited, { target: { value: '# Plan\n\nDone' } });
  // Leaving the source view applies an edit still waiting for a pause.
  fireEvent.click(screen.getByRole('button', { name: 'Back to note' }));
  expect(element.querySelector('li')).toBeNull();
  expect(element.textContent).toContain('Done');
  const read = drafts.get(id).pending?.body;
  expect(typeof read === 'function' && read()).toEqual(
    bodyJSON(editor.state.doc),
  );
});

it('does not constrain the width of the note, editor or toolbars', () => {
  const stylesheet = document.createElement('style');
  stylesheet.textContent = styles.replace("@import 'tailwindcss';", '');
  document.head.append(stylesheet);
  const repo = new ApiRepository();
  try {
    const { element } = mount(original, repo, newDrafts(repo, vi.fn()));
    const pane = element.closest('.editor-pane')!;
    for (const target of [
      pane,
      element,
      ...Array.from(
        pane.querySelectorAll(
          'article, .document-frame, .editor-content, .editor-toolbar',
        ),
      ),
    ]) {
      expect(['', 'none']).toContain(getComputedStyle(target).maxWidth);
    }
  } finally {
    stylesheet.remove();
  }
});

it('renders Monostyled paragraphs in SF Mono without spellcheck', () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  const stylesheet = document.createElement('style');
  // jsdom cannot parse the whole stylesheet, so apply just the Monostyled rule.
  const rule = /\.tiptap p\[data-mono\] \{[^}]*\}/.exec(styles)?.[0];
  if (!rule) throw new Error('Expected a Monostyled rule');
  stylesheet.textContent = rule;
  document.head.append(stylesheet);
  const repo = new ApiRepository();
  try {
    const { element } = mount(
      {
        ...original,
        body: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Title' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'Body' }] },
            {
              type: 'paragraph',
              attrs: { monostyled: true },
              content: [{ type: 'text', text: 'const mono = true;' }],
            },
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Run ' },
                { type: 'text', marks: [{ type: 'code' }], text: 'pnpm test' },
                { type: 'text', text: ' now' },
              ],
            },
            {
              type: 'codeBlock',
              attrs: { language: null },
              content: [{ type: 'text', text: 'let x = 1;' }],
            },
          ],
        },
      },
      repo,
      newDrafts(repo, vi.fn()),
    );
    const [, body, mono] = Array.from(element.querySelectorAll('p'));
    if (!body || !mono) throw new Error('Expected body paragraphs');
    expect(getComputedStyle(mono).fontFamily).toMatch(
      /^["']SF Mono["'], ["']Notex SF Mono["'], SFMono-Regular, ui-monospace, Menlo, Monaco, Consolas, monospace$/,
    );
    const code = element.querySelector('p code')!;

    // The app's own checker replaces the browser's in the whole editor.
    expect(element.getAttribute('spellcheck')).toBe('false');
    expect(body.getAttribute('spellcheck')).toBeNull();
    expect(mono.getAttribute('spellcheck')).toBe('false');
    expect(code.getAttribute('spellcheck')).toBe('false');
    expect(
      element.querySelector('.code-block')?.getAttribute('spellcheck'),
    ).toBe('false');
  } finally {
    stylesheet.remove();
  }
});

const shimPopover = () => {
  const proto = HTMLElement.prototype;
  if (typeof proto.showPopover === 'function') return () => {};
  const open = new WeakSet<HTMLElement>();
  const set = (element: HTMLElement, next: boolean) => {
    if (open.has(element) === next) return;
    if (next) open.add(element);
    else open.delete(element);
    element.dispatchEvent(
      Object.assign(new Event('toggle'), {
        newState: next ? 'open' : 'closed',
      }),
    );
  };
  Object.assign(proto, {
    showPopover(this: HTMLElement) {
      set(this, true);
    },
    hidePopover(this: HTMLElement) {
      set(this, false);
    },
  });
  const invoke = (event: MouseEvent) => {
    const id = (event.target as Element)
      .closest?.('[popovertarget]')
      ?.getAttribute('popovertarget');
    const target = id && document.getElementById(id);
    if (target) set(target, !open.has(target));
  };
  document.addEventListener('click', invoke);
  return {
    isOpen: (element: HTMLElement) => open.has(element),
    restore: () => {
      document.removeEventListener('click', invoke);
      delete (proto as Partial<HTMLElement>).showPopover;
      delete (proto as Partial<HTMLElement>).hidePopover;
    },
  };
};

it('keeps the format popover open while choosing items, then closes on leave, outside click and Escape', () => {
  vi.useFakeTimers();
  // jsdom has no layout; focusing the editor scrolls the selection into view.
  const rects = {
    getClientRects: () => [],
    getBoundingClientRect: () => new DOMRect(),
  };
  Object.assign(Range.prototype, rects);
  if (!Element.prototype.getClientRects)
    Object.assign(Element.prototype, rects);
  const popover = shimPopover();
  if (typeof popover === 'function') throw new Error('Expected a shim');
  const repo = new ApiRepository();
  try {
    const { editor, element } = mount(original, repo, newDrafts(repo, vi.fn()));
    const trigger = screen.getByRole('button', { name: 'Text formatting' });
    const panel = document.getElementById(
      trigger.getAttribute('popovertarget')!,
    )!;
    const item = (name: string) =>
      within(panel).getByRole('button', { name, hidden: true });
    const choose = (name: string) => {
      const target = item(name);
      expect(fireEvent.mouseDown(target)).toBe(false);
      fireEvent.click(target);
    };
    const openPopover = () => {
      fireEvent.click(trigger);
      expect(popover.isOpen(panel)).toBe(true);
    };
    act(() => {
      element.focus();
      editor.commands.setTextSelection({ from: 3, to: 9 });
    });
    openPopover();

    choose('Bold');
    choose('Italic');
    choose('Heading');
    expect(popover.isOpen(panel)).toBe(true);
    expect(item('Bold').getAttribute('aria-pressed')).toBe('true');
    expect(item('Italic').getAttribute('aria-pressed')).toBe('true');
    expect(item('Heading').getAttribute('aria-pressed')).toBe('true');
    expect(editor.isActive('heading', { level: 2 })).toBe(true);
    expect(editor.state.selection).toMatchObject({ from: 3, to: 9 });
    expect(document.activeElement).toBe(element);

    fireEvent.pointerLeave(panel);
    act(() => vi.advanceTimersByTime(200));
    fireEvent.pointerEnter(trigger);
    act(() => vi.advanceTimersByTime(200));
    expect(popover.isOpen(panel)).toBe(true);
    fireEvent.pointerLeave(trigger);
    act(() => vi.advanceTimersByTime(250));
    expect(popover.isOpen(panel)).toBe(false);

    openPopover();
    fireEvent.pointerDown(element);
    expect(popover.isOpen(panel)).toBe(false);

    openPopover();
    act(() => item('Bold').focus());
    fireEvent.keyDown(item('Bold'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(item('Italic'));
    fireEvent.click(item('Italic'));
    expect(item('Italic').getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(item('Italic'));
    fireEvent.keyDown(item('Italic'), { key: 'Escape' });
    expect(popover.isOpen(panel)).toBe(false);
    expect(document.activeElement).toBe(element);
    expect(editor.state.selection).toMatchObject({ from: 3, to: 9 });
  } finally {
    popover.restore();
  }
});

it('shows the edited date and time after the note body', () => {
  const repo = new ApiRepository();
  const { element } = mount(original, repo, newDrafts(repo, vi.fn()));
  const timestamp = screen.getByRole('time');
  expect(timestamp.getAttribute('datetime')).toBe(original.editedAt);
  expect(timestamp.closest('footer')).toBe(
    element.closest('.editor-scroll')?.nextElementSibling,
  );
});

it('runs rule and code commands from their own toolbar buttons', () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  const repo = new ApiRepository();
  const drafts = newDrafts(repo, vi.fn());
  const { editor, element } = mount(original, repo, drafts);
  const toolbar = within(
    screen.getByRole('group', { name: 'Note editing tools' }),
  );
  const button = (name: string) => {
    const control = toolbar.getByRole('button', { name });
    expect(control.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    return control;
  };
  expect(
    toolbar.queryByRole('button', { name: 'More editing options' }),
  ).toBeNull();
  // A table is made from the list switcher, not a button of its own.
  expect(
    within(toolbar.getByRole('group', { name: 'Lists and tables' })).getByRole(
      'button',
      { name: 'Table', hidden: true },
    ),
  ).toBeTruthy();
  expect(
    toolbar.queryByRole('button', { name: 'Table operations' }),
  ).toBeNull();

  act(() => editor.commands.setTextSelection({ from: 1, to: 5 }));
  fireEvent.click(button('Inline code'));
  expect(element.querySelector('p code')?.textContent).toBe(text.slice(0, 4));
  fireEvent.click(button('Inline code'));
  expect(element.querySelector('code')).toBeNull();

  act(() => editor.commands.setTextSelection({ from: 1, to: 2 }));
  fireEvent.click(button('Monostyled paragraph'));
  expect(element.querySelector('p[data-mono]')?.textContent).toBe(text);
  expect(element.querySelector('code')).toBeNull();
  fireEvent.click(button('Monostyled paragraph'));
  expect(element.querySelector('p[data-mono]')).toBeNull();
  fireEvent.click(button('Code block'));
  expect(editor.state.doc.firstChild?.type.name).toBe('codeBlock');
  fireEvent.click(button('Code block'));
  expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
  expect(toolbar.queryByRole('button', { name: 'Rule' })).toBeNull();
  const styles = within(screen.getByLabelText('Text style'));
  expect(
    styles.queryByRole('button', { name: 'Monostyled', hidden: true }),
  ).toBeNull();
  fireEvent.click(styles.getByRole('button', { name: 'Rule', hidden: true }));
  expect(element.querySelector('hr')).not.toBeNull();
});

it.each(['cell cursor', 'whole table selection'] as const)(
  'removes and saves only the active table with a %s',
  async (selection) => {
    const repo = new ApiRepository();
    const update = vi
      .spyOn(repo, 'updateNote')
      .mockImplementation(async (_, input) => ({
        ...original,
        body: noteBody.parse(input.body),
        version: 2,
      }));
    const drafts = newDrafts(repo, vi.fn());
    const { editor, element } = mount(original, repo, drafts);
    // A new table comes from the text format popover; a table's own
    // controls from its right-click menu.
    const tables = () =>
      within(screen.getByRole('group', { name: 'Table', hidden: true }));

    act(() =>
      editor.commands.setTextSelection(editor.state.doc.content.size - 1),
    );
    fireEvent.click(
      tables().getByRole('button', { name: 'Table', hidden: true }),
    );
    fireEvent.click(
      tables().getByRole('button', {
        name: 'Insert table, 3 columns by 3 rows',
        hidden: true,
      }),
    );
    act(() =>
      editor.commands.insertContentAt(
        editor.state.doc.content.size,
        '<table><tr><td>Keep this table</td></tr></table>',
      ),
    );
    expect(element.querySelectorAll('table')).toHaveLength(2);

    const pos = editor.state.doc.firstChild!.nodeSize;
    act(() => {
      if (selection === 'whole table selection')
        editor.view.dispatch(
          editor.state.tr.setSelection(
            NodeSelection.create(editor.state.doc, pos),
          ),
        );
      else editor.commands.setTextSelection(pos + 4);
    });
    expect(screen.queryByRole('group', { name: 'Table' })).toBeNull();
    // jsdom has no layout: the click lands in the first table's first cell.
    vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({
      pos: pos + 4,
      inside: -1,
    });
    fireEvent.contextMenu(element.querySelector('td, th')!, {
      clientX: 0,
      clientY: 0,
    });
    // Menu actions run once the menu has closed.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Remove table' }));
      await Promise.resolve();
    });
    expect(element.querySelectorAll('table')).toHaveLength(1);
    expect(element.querySelector('table')?.textContent).toBe('Keep this table');
    expect(element.querySelector('p')?.textContent).toBe(text);
    await act(() => drafts.flush(original.id));
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0]?.[1].body?.content).toEqual(
      editor.getJSON().content,
    );
  },
);

it('checks the text style under the cursor or across the selection', () => {
  const repo = new ApiRepository();
  const { editor } = mount(
    {
      ...original,
      body: {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 1 },
            content: [{ type: 'text', text: 'Title text' }],
          },
          {
            type: 'paragraph',
            attrs: { monostyled: true },
            content: [{ type: 'text', text: 'Mono text' }],
          },
        ],
      },
    },
    repo,
    newDrafts(repo, vi.fn()),
  );
  act(() => editor.commands.setTextSelection({ from: 2, to: 5 }));
  const styles = within(screen.getByLabelText('Text style'));
  const checked = () =>
    styles.queryAllByRole('button', { pressed: true, hidden: true });
  const title = styles.getByText('Title').closest('button')!;
  expect(checked()).toEqual([title]);
  expect(title.querySelector('svg')).not.toBeNull();

  act(() => editor.commands.setTextSelection(14));
  expect(checked()).toHaveLength(0);
  expect(screen.getByText('Mono text').matches('p[data-mono]')).toBe(true);

  act(() => editor.commands.setTextSelection({ from: 2, to: 16 }));
  expect(checked()).toHaveLength(0);
  expect(title.querySelector('svg')).toBeNull();
});

it('shows a collapse toggle on every heading without opting in or saving', async () => {
  const repo = new ApiRepository();
  const note: Note = {
    ...original,
    body: {
      type: 'doc',
      content: [
        ...[1, 2, 3].map((level) => ({
          type: 'heading',
          attrs: { level },
          content: [{ type: 'text', text: `Level ${level}` }],
        })),
        { type: 'paragraph', content: [{ type: 'text', text: 'Body' }] },
        {
          type: 'heading',
          attrs: { level: 3, collapsible: true },
          content: [{ type: 'text', text: 'Legacy opt-in' }],
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'More' }] },
      ],
    },
  };
  const update = vi.spyOn(repo, 'updateNote');
  const drafts = newDrafts(repo, vi.fn());
  const { editor, element } = mount(note, repo, drafts);
  const chevrons = () =>
    Array.from(
      element.querySelectorAll('.heading-toggle'),
      (button) => button.parentElement?.textContent,
    );
  expect(chevrons()).toEqual(['Level 2', 'Level 3', 'Legacy opt-in']);
  expect(screen.queryByLabelText('Collapsible')).toBeNull();

  act(() =>
    element.querySelector<HTMLButtonElement>('h3 .heading-toggle')!.click(),
  );
  expect(element.querySelector('.heading-hidden')?.textContent).toBe('Body');
  expect(
    element.querySelector('h3 .heading-toggle')?.getAttribute('aria-expanded'),
  ).toBe('false');

  act(() =>
    editor.commands.setTextSelection(editor.state.doc.content.size - 1),
  );
  act(() => editor.commands.setHeading({ level: 2 }));
  expect(chevrons()).toEqual(['Level 2', 'Level 3', 'Legacy opt-in', 'More']);
  await act(() => drafts.flush(note.id));
  expect(update).toHaveBeenCalledTimes(1);
  const saved = noteBody.parse(update.mock.calls[0]?.[1].body).content;
  expect(saved?.[4]?.attrs?.collapsible).toBe(true);
  expect(saved?.[5]?.attrs).toEqual({ level: 2, collapsible: false });
});

it('keeps unsuperseded local text and selection while waiting for save echoes', async () => {
  vi.useFakeTimers();
  const repo = new ApiRepository();
  const update = vi.spyOn(repo, 'updateNote');
  const drafts = newDrafts(repo, vi.fn());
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
  const drafts = newDrafts(repo, vi.fn());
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
  const drafts = newDrafts(repo, vi.fn());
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
