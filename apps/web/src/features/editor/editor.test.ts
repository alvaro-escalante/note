import { formatCommands } from './toolbar/format-commands.js';
import { language } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { getByRole } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { Editor } from '@tiptap/core';
import type { Content } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { extensions } from './extensions.js';

const mounted: { editor: Editor; element: HTMLElement }[] = [];

beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
});

afterEach(() => {
  for (const { editor, element } of mounted.splice(0)) {
    editor.destroy();
    element.remove();
  }
  vi.unstubAllGlobals();
});

const mount = (content?: Content, sortTasks = false) => {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: extensions(() => sortTasks),
    content,
    // jsdom does not implement layout.
    editorProps: { handleScrollToSelection: () => true },
  });
  mounted.push({ editor, element });
  return editor;
};

const type = (editor: Editor, text: string) => {
  for (const char of text) {
    const { view } = editor;
    const { from, to } = view.state.selection;
    if (
      !view.someProp('handleTextInput', (handle) =>
        handle(view, from, to, char, () =>
          view.state.tr.insertText(char, from, to),
        ),
      )
    ) {
      view.dispatch(view.state.tr.insertText(char, from, to));
    }
  }
};

const key = (
  element: HTMLElement,
  value: string,
  modifiers: KeyboardEventInit = {},
) =>
  !element.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: value,
      bubbles: true,
      cancelable: true,
      ...modifiers,
    }),
  );

const codeView = (editor: Editor) => {
  const element = editor.view.dom.querySelector<HTMLElement>('.cm-editor');
  const cm = element && EditorView.findFromDOM(element);
  if (!cm) throw new Error('Expected a mounted CodeMirror view');
  return cm;
};

it('keeps Enter and blank lines in one paragraph, plain or Monostyled', () => {
  const editor = mount('<p data-mono>Title</p>');
  const { view } = editor;
  editor.commands.setTextSelection(6);
  for (const line of ['First line', '', 'Last line']) {
    expect(key(view.dom, 'Enter')).toBe(true);
    if (line) view.dispatch(view.state.tr.insertText(line));
  }
  expect(view.state.doc.childCount).toBe(1);
  expect(view.state.doc.firstChild?.attrs.monostyled).toBe(true);
  expect(editor.getHTML()).toBe(
    '<p data-mono="" spellcheck="false">Title<br>First line<br><br>Last line</p>',
  );

  const mod = /Mac/.test(navigator.platform)
    ? { metaKey: true }
    : { ctrlKey: true };
  expect(key(view.dom, 'Enter', mod)).toBe(true);
  expect(view.state.doc.childCount).toBe(2);
  expect(view.state.doc.firstChild?.attrs.monostyled).toBe(true);
  expect(view.state.doc.lastChild?.attrs.monostyled).toBe(false);

  // A plain paragraph also breaks the line in place.
  view.dispatch(view.state.tr.insertText('Plain'));
  expect(key(view.dom, 'Enter')).toBe(true);
  expect(view.state.doc.childCount).toBe(2);
  expect(view.state.doc.lastChild?.childCount).toBe(2);
  expect(view.state.doc.lastChild?.lastChild?.type.name).toBe('hardBreak');
  expect(key(view.dom, 'Enter', mod)).toBe(true);
  expect(view.state.doc.childCount).toBe(3);
});

it('turns text typed between backticks into inline code', () => {
  const editor = mount('<p>Title</p><p></p>');
  editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  type(editor, 'Run `pnpm test` now');
  expect(editor.getHTML()).toBe(
    '<p>Title</p><p>Run <code spellcheck="false">pnpm test</code> now</p>',
  );
});

it('leaves no empty paragraph above a line made a heading', () => {
  const editor = mount('<p>Title</p><p><br>Alvaro</p>');
  editor.commands.setTextSelection(editor.state.doc.content.size - 2);
  editor.commands.isolateLines();
  editor.chain().setHeading({ level: 2 }).run();
  // The editor keeps an empty line after a final heading to type into.
  expect(editor.getHTML()).toBe('<p>Title</p><h2>Alvaro</h2><p></p>');
  expect(editor.state.selection.$from.parent.textContent).toBe('Alvaro');

  // Text above still stays a paragraph of its own.
  const other = mount('<p>Title</p><p>Body<br><br>Alvaro</p>');
  other.commands.setTextSelection(other.state.doc.content.size - 2);
  other.commands.isolateLines();
  other.chain().setHeading({ level: 2 }).run();
  expect(other.getHTML()).toBe(
    '<p>Title</p><p>Body<br></p><h2>Alvaro</h2><p></p>',
  );
});

it('applies a block style only to the selected line of a paragraph', () => {
  const editor = mount('<p>Above<br>Line code<br>Below</p>');
  editor.commands.setTextSelection(10);
  // Separate from the chain, as the toolbar runs it.
  editor.commands.isolateLines();
  editor
    .chain()
    .setParagraph()
    .updateAttributes('paragraph', { monostyled: true })
    .run();
  expect(editor.getHTML()).toBe(
    '<p>Above</p><p data-mono="" spellcheck="false">Line code</p><p>Below</p>',
  );
  expect(editor.state.selection.from).toBe(11);
  expect(editor.state.selection.$from.parent.textContent).toBe('Line code');
});

it('copies the whole Monostyled block from a cursor', () => {
  const editor = mount('<p>Plain</p><p data-mono>one<br>two</p>');
  const copy = () => {
    const data = new Map<string, string>();
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        setData: (type: string, value: string) => data.set(type, value),
        getData: (type: string) => data.get(type) ?? '',
        clearData: () => data.clear(),
      },
    });
    editor.view.dom.dispatchEvent(event);
    return { text: data.get('text/plain'), handled: event.defaultPrevented };
  };
  editor.commands.setTextSelection(10);
  expect(copy()).toEqual({ text: 'one\ntwo', handled: true });
  // A plain paragraph with only a cursor is left to the browser.
  editor.commands.setTextSelection(3);
  expect(copy().text).toBeUndefined();
});

it('toggles heading content without hiding the next title', () => {
  const { view } = mount(
    '<p>Note title</p><h2 data-collapsible-heading>Heading</h2><p>Section text</p><h1>Next title</h1><h2>Other heading</h2><p>Next section</p>',
  );
  view.dispatch(view.state.tr);
  const expanded =
    view.dom.querySelector<HTMLButtonElement>('h2 .heading-toggle')!;
  expect(expanded.getAttribute('aria-label')).toBe('Collapse heading');
  expect(expanded.getAttribute('aria-expanded')).toBe('true');
  expect(expanded.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expanded.click();

  const collapsed = getByRole(view.dom, 'button', { name: 'Expand heading' });
  expect(collapsed.getAttribute('aria-expanded')).toBe('false');
  expect(view.dom.querySelector('p.heading-hidden')?.textContent).toBe(
    'Section text',
  );
  expect(view.dom.querySelectorAll('.heading-hidden')).toHaveLength(1);
  collapsed.click();
  expect(view.dom.querySelector('.heading-hidden')).toBeNull();
});

const touch = (target: Element, type: string, x: number, y: number) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'changedTouches', {
    value: [{ clientX: x, clientY: y }],
  });
  target.dispatchEvent(event);
  return event;
};

it('toggles a heading on tap without focusing the editor', () => {
  const editor = mount('<p>Note title</p><h2>Heading</h2><p>Section text</p>');
  const toggle = () => toggleOf(editor, 'Heading')!;
  editor.commands.blur();

  touch(toggle(), 'touchstart', 10, 10);
  const tap = touch(toggle(), 'touchend', 12, 11);
  // Cancelled, so the browser neither focuses the editor (raising the
  // on-screen keyboard) nor sends the click that would toggle twice.
  expect(tap.defaultPrevented).toBe(true);
  expect(toggle().getAttribute('aria-expanded')).toBe('false');
  expect(editor.view.hasFocus()).toBe(false);

  // A touch that moved was a scroll: no toggle, the browser keeps it.
  touch(toggle(), 'touchstart', 10, 10);
  const scroll = touch(toggle(), 'touchend', 10, 80);
  expect(scroll.defaultPrevented).toBe(false);
  expect(toggle().getAttribute('aria-expanded')).toBe('false');
});

const headingElement = (editor: Editor, text: string) => {
  const heading = Array.from(
    editor.view.dom.querySelectorAll<HTMLElement>('h1, h2, h3'),
  ).find((element) => element.textContent === text);
  if (!heading) throw new Error(`Expected a heading "${text}"`);
  return heading;
};

const toggleOf = (editor: Editor, text: string) =>
  headingElement(editor, text).querySelector<HTMLButtonElement>(
    '.heading-toggle',
  );

const collapse = (editor: Editor, text: string) => {
  const toggle = toggleOf(editor, text);
  if (!toggle) throw new Error(`Expected a toggle on "${text}"`);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  toggle.click();
  expect(toggleOf(editor, text)?.getAttribute('aria-expanded')).toBe('false');
};

const topLevel = (editor: Editor) =>
  Array.from(editor.view.dom.children)
    .filter((element) => !element.matches('.ProseMirror-trailingBreak'))
    .map((element) => ({
      tag: element.tagName.toLowerCase(),
      text: element.textContent,
      hidden: element.classList.contains('heading-hidden'),
    }));

describe('collapsible headings', () => {
  it('adds a toggle to every heading, title style and subheading except the first line', () => {
    const editor = mount(
      '<h2>Title line</h2><p>Body</p><h1>Big title</h1><h2>Heading</h2><h3>Subheading</h3><p>Text</p>',
    );
    expect(toggleOf(editor, 'Title line')).toBeNull();
    expect(toggleOf(editor, 'Big title')).not.toBeNull();
    expect(toggleOf(editor, 'Heading')).not.toBeNull();
    expect(toggleOf(editor, 'Subheading')).not.toBeNull();
    expect(
      editor.view.dom.querySelectorAll(
        '.heading-toggle[aria-expanded="false"]',
      ),
    ).toHaveLength(0);
  });

  it('adds a toggle to headings created by Markdown, commands and paste', () => {
    const editor = mount('<p>Title</p><p></p>');
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    type(editor, '## Typed');
    expect(toggleOf(editor, 'Typed')).not.toBeNull();
    key(editor.view.dom, 'Enter');
    type(editor, 'Command');
    editor.commands.setHeading({ level: 3 });
    expect(toggleOf(editor, 'Command')).not.toBeNull();
    editor.commands.insertContentAt(
      editor.state.doc.content.size,
      '<h2>Pasted</h2><p>After</p>',
    );
    expect(toggleOf(editor, 'Pasted')).not.toBeNull();
  });

  it('keeps the toggles and hidden blocks when typing in an unrelated paragraph', () => {
    const editor = mount(
      '<p>Title</p><p>Intro</p><h2>Heading</h2><p>Hidden</p><h2>Next</h2>',
    );
    collapse(editor, 'Heading');
    const toggles = Array.from(
      editor.view.dom.querySelectorAll('.heading-toggle'),
    );
    editor.commands.setTextSelection(10);
    type(editor, 'more words');
    expect(
      Array.from(editor.view.dom.querySelectorAll('.heading-toggle')),
    ).toEqual(toggles);
    expect(topLevel(editor).filter((block) => block.hidden)).toEqual([
      { tag: 'p', text: 'Hidden', hidden: true },
    ]);
  });

  it('collapses nested subheadings independently', () => {
    const editor = mount(
      '<p>Title</p><h2>Outer</h2><p>A</p><h3>Inner</h3><p>B</p><h2>Next</h2><p>C</p>',
    );
    collapse(editor, 'Inner');
    expect(topLevel(editor).filter((block) => block.hidden)).toEqual([
      { tag: 'p', text: 'B', hidden: true },
    ]);
    collapse(editor, 'Outer');
    expect(topLevel(editor).map((block) => block.hidden)).toEqual([
      false,
      false,
      true,
      true,
      true,
      false,
      false,
    ]);
    toggleOf(editor, 'Outer')!.click();
    expect(topLevel(editor).filter((block) => block.hidden)).toEqual([
      { tag: 'p', text: 'B', hidden: true },
    ]);
  });
});

describe('Enter on a collapsed heading', () => {
  const headingPos = (editor: Editor, text: string) => {
    let found = -1;
    editor.state.doc.forEach((node, pos) => {
      if (
        found < 0 &&
        node.type.name === 'heading' &&
        node.textContent === text
      )
        found = pos;
    });
    if (found < 0) throw new Error(`Expected a heading "${text}"`);
    return found;
  };

  const section =
    '<p>Title</p><h2>Heading</h2><p>Body</p><ul><li><p>Item</p></li></ul>' +
    '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Task</p></li></ul>' +
    '<table><tr><td><p>Cell</p></td></tr></table>' +
    '<pre><code>let x = 1;</code></pre>';

  const enterAtEnd = (editor: Editor, text: string) => {
    const pos = headingPos(editor, text);
    editor.commands.setTextSelection(
      pos + 1 + editor.state.doc.nodeAt(pos)!.content.size,
    );
    expect(key(editor.view.dom, 'Enter')).toBe(true);
  };

  it('inserts the new line after the hidden blocks and keeps the section collapsed', () => {
    const editor = mount(`${section}<h2>Next</h2><p>Tail</p>`);
    collapse(editor, 'Heading');
    enterAtEnd(editor, 'Heading');

    const content = editor.getJSON().content!;
    expect(content.map((node) => node.type)).toEqual([
      'paragraph',
      'heading',
      'paragraph',
      'bulletList',
      'taskList',
      'table',
      'codeBlock',
      'paragraph',
      'heading',
      'paragraph',
    ]);
    expect(content[7]).toEqual({ type: 'paragraph', attrs: expect.anything() });
    const { $from } = editor.state.selection;
    expect($from.parent.type.name).toBe('paragraph');
    expect($from.index(0)).toBe(7);
    expect(toggleOf(editor, 'Heading')?.getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(topLevel(editor).map((block) => block.hidden)).toEqual([
      false,
      false,
      true,
      true,
      true,
      true,
      true,
      false,
      false,
      false,
    ]);

    type(editor, 'Visible');
    expect(topLevel(editor)[7]).toEqual({
      tag: 'p',
      text: 'Visible',
      hidden: false,
    });
  });

  it('reverts the inserted line with a single undo', () => {
    const editor = mount(`${section}<h2>Next</h2>`);
    collapse(editor, 'Heading');
    const before = editor.getJSON();
    enterAtEnd(editor, 'Heading');
    expect(editor.state.doc.childCount).toBe(before.content!.length + 1);
    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON()).toEqual(before);
    expect(toggleOf(editor, 'Heading')?.getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(
      topLevel(editor)
        .slice(2)
        .every((block) => block.hidden),
    ).toBe(false);
    expect(
      topLevel(editor)
        .slice(2, 7)
        .every((block) => block.hidden),
    ).toBe(true);
  });

  it('inserts at the end of the note for the last section', () => {
    const editor = mount(`${section}<p>Last</p>`);
    collapse(editor, 'Heading');
    enterAtEnd(editor, 'Heading');
    const content = editor.getJSON().content!;
    expect(content).toHaveLength(9);
    expect(content[8]?.type).toBe('paragraph');
    expect(content[8]?.content).toBeUndefined();
    expect(editor.state.selection.$from.index(0)).toBe(8);
    expect(topLevel(editor).at(-1)).toEqual({
      tag: 'p',
      text: '',
      hidden: false,
    });
    expect(
      topLevel(editor)
        .slice(2, 8)
        .every((block) => block.hidden),
    ).toBe(true);
  });

  it('works on a collapsed heading whose text was deleted', () => {
    const editor = mount(
      '<p>Title</p><h3>X</h3><p>Body</p><h3>Next</h3><p>Tail</p>',
    );
    const heading = editor.view.dom.querySelector('h3')!;
    heading.querySelector<HTMLButtonElement>('.heading-toggle')!.click();
    const at = headingPos(editor, 'X') + 1;
    editor.commands.deleteRange({ from: at, to: at + 1 });
    expect(heading.querySelector('.heading-toggle')).not.toBeNull();
    editor.commands.setTextSelection(headingPos(editor, '') + 1);
    expect(key(editor.view.dom, 'Enter')).toBe(true);
    expect(editor.getJSON().content!.map((node) => node.type)).toEqual([
      'paragraph',
      'heading',
      'paragraph',
      'paragraph',
      'heading',
      'paragraph',
    ]);
    expect(editor.state.selection.$from.index(0)).toBe(3);
    expect(topLevel(editor).map((block) => block.hidden)).toEqual([
      false,
      false,
      true,
      false,
      false,
      false,
    ]);
  });

  it('expands the section and continues as body from the middle of the heading', () => {
    const editor = mount('<p>Title</p><h2>Heading</h2><p>Body</p>');
    collapse(editor, 'Heading');
    editor.commands.setTextSelection(headingPos(editor, 'Heading') + 4);
    expect(key(editor.view.dom, 'Enter')).toBe(true);
    expect(
      Array.from({ length: editor.state.doc.childCount }, (_, index) => {
        const node = editor.state.doc.child(index);
        return [node.type.name, node.textContent];
      }),
    ).toEqual([
      ['paragraph', 'Title'],
      ['heading', 'Hea'],
      ['paragraph', 'ding'],
      ['paragraph', 'Body'],
    ]);
    expect(editor.view.dom.querySelector('.heading-hidden')).toBeNull();
    expect(
      editor.view.dom.querySelector('.heading-toggle[aria-expanded="false"]'),
    ).toBeNull();
  });

  it('skips nested collapsed subheadings inside the section', () => {
    const editor = mount(
      '<p>Title</p><h2>Outer</h2><p>A</p><h3>Inner</h3><p>B</p><h2>Next</h2><p>Tail</p>',
    );
    collapse(editor, 'Inner');
    collapse(editor, 'Outer');
    enterAtEnd(editor, 'Outer');
    expect(topLevel(editor)).toEqual([
      { tag: 'p', text: 'Title', hidden: false },
      { tag: 'h2', text: 'Outer', hidden: false },
      { tag: 'p', text: 'A', hidden: true },
      { tag: 'h3', text: 'Inner', hidden: true },
      { tag: 'p', text: 'B', hidden: true },
      { tag: 'p', text: '', hidden: false },
      { tag: 'h2', text: 'Next', hidden: false },
      { tag: 'p', text: 'Tail', hidden: false },
    ]);
    expect(editor.state.selection.$from.index(0)).toBe(5);
    toggleOf(editor, 'Outer')!.click();
    expect(topLevel(editor).map((block) => block.hidden)).toEqual([
      false,
      false,
      false,
      false,
      true,
      false,
      false,
      false,
    ]);
  });

  it('leaves Enter at the end of an expanded heading unchanged', () => {
    const editor = mount('<p>Title</p><h2>Heading</h2><p>Body</p>');
    enterAtEnd(editor, 'Heading');
    expect(editor.getJSON().content!.map((node) => node.type)).toEqual([
      'paragraph',
      'heading',
      'paragraph',
      'paragraph',
    ]);
    expect(editor.state.selection.$from.index(0)).toBe(2);
  });
});

describe('Enter in titles and headings', () => {
  const enterAt = (html: string, offset: number) => {
    const editor = mount(html);
    editor.commands.setTextSelection(offset);
    key(editor.view.dom, 'Enter');
    return editor;
  };
  it.each([1, 2, 3])('continues as body after h%i', (level) => {
    const html = `<h${level}>hello</h${level}><p>next</p>`;
    const end = enterAt(html, 6);
    expect(end.getHTML()).toBe(
      `<h${level}>hello</h${level}><p></p><p>next</p>`,
    );
    expect(end.state.selection.from).toBe(8);
    expect(end.isActive('paragraph')).toBe(true);
    expect(enterAt(html, 3).getHTML()).toBe(
      `<h${level}>he</h${level}><p>llo</p><p>next</p>`,
    );
  });

  it('keeps the heading when breaking before it', () => {
    expect(enterAt('<h2>hello</h2><p>next</p>', 1).getHTML()).toContain(
      '<h2>hello</h2>',
    );
  });

  it.each([1, 2, 3])('drops an h%i with no text', (level) => {
    for (const text of ['', '  ']) {
      const editor = mount('<p>Title</p><p>above</p><p></p><p>next</p>');
      editor.commands.setTextSelection(15);
      editor.commands.setHeading({ level: level as 1 | 2 | 3 });
      editor.view.dispatch(editor.state.tr.insertText(text));
      expect(editor.isActive('heading', { level })).toBe(true);
      key(editor.view.dom, 'Enter');
      editor.view.dispatch(editor.state.tr.insertText('body'));
      expect(editor.getHTML()).toBe(
        '<p>Title</p><p>above<br><br>body</p><p>next</p>',
      );
    }
  });

  it('leaves the title line of a new note', () => {
    const editor = mount('<p></p>');
    editor.view.dispatch(editor.state.tr.insertText('My title'));
    key(editor.view.dom, 'Enter');
    editor.view.dispatch(editor.state.tr.insertText('Body'));
    key(editor.view.dom, 'Enter');
    editor.view.dispatch(editor.state.tr.insertText('More'));
    expect(editor.getHTML()).toBe('<p>My title</p><p>Body<br>More</p>');
  });

  it('does not carry a bold title into the body', () => {
    const editor = enterAt('<p><strong>Title</strong></p>', 6);
    editor.view.dispatch(editor.state.tr.insertText('Body'));
    expect(editor.getHTML()).toBe('<p><strong>Title</strong></p><p>Body</p>');
  });
});

describe('a heading with no text', () => {
  const chevrons = (editor: Editor) =>
    editor.view.dom.querySelectorAll('.heading-toggle').length;
  const emptyHeading = (html: string, at: number) => {
    const editor = mount(html);
    editor.commands.setTextSelection(at);
    formatCommands(editor).style(2);
    return editor;
  };

  it('shows its chevron only once it has text', () => {
    const editor = emptyHeading('<p>Title</p><p>above<br></p><p>next</p>', 14);
    expect(editor.getHTML()).toBe(
      '<p>Title</p><p>above</p><h2></h2><p>next</p>',
    );
    expect(chevrons(editor)).toBe(0);
    editor.view.dispatch(editor.state.tr.insertText('S'));
    expect(chevrons(editor)).toBe(1);
    const { from } = editor.state.selection;
    editor.view.dispatch(editor.state.tr.delete(from - 1, from));
    expect(chevrons(editor)).toBe(0);
  });

  it('goes back to the blank line it was made from when the caret leaves it', () => {
    const editor = emptyHeading('<p>Title</p><p>above<br></p><p>next</p>', 14);
    editor.commands.setTextSelection(3);
    expect(editor.getHTML()).toBe('<p>Title</p><p>above<br></p><p>next</p>');
    editor.commands.undo();
    expect(editor.getHTML()).toBe('<p>Title</p><p>above<br></p><p>next</p>');
  });

  it('joins the paragraph below when the title is above it', () => {
    const editor = emptyHeading('<p>Title</p><p><br>below</p>', 8);
    expect(editor.getHTML()).toBe('<p>Title</p><h2></h2><p>below</p>');
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(editor.getHTML()).toBe('<p>Title</p><p><br>below</p>');
  });

  it('stays while the caret is in it, and keeps its text once typed', () => {
    const editor = emptyHeading('<p>Title</p><p>above<br></p><p>next</p>', 14);
    editor.view.dispatch(editor.state.tr.insertText('Sub'));
    editor.commands.setTextSelection(3);
    expect(editor.getHTML()).toBe(
      '<p>Title</p><p>above</p><h2>Sub</h2><p>next</p>',
    );
  });

  it('Backspace turns it back into the blank line', () => {
    const editor = emptyHeading('<p>Title</p><p>above<br></p><p>next</p>', 14);
    key(editor.view.dom, 'Backspace');
    expect(editor.getHTML()).toBe('<p>Title</p><p>above<br></p><p>next</p>');
    expect(editor.state.selection.from).toBe(14);
  });
});

describe('dash lines under a new heading', () => {
  const list = (...items: string[]) => {
    const rows = items.map((item) => `<li><p>${item}</p></li>`).join('');
    return `<ul>${rows}</ul>`;
  };
  const subheading = (html: string, at: number) => {
    const editor = mount(html);
    editor.commands.setTextSelection(at);
    formatCommands(editor).style(3);
    return editor;
  };
  it('become a bulleted list, in one block or several', () => {
    expect(
      subheading(
        '<p>T</p><p>Sub<br>- hello<br>- foo<br>- other</p>',
        6,
      ).getHTML(),
    ).toContain(`<h3>Sub</h3>${list('hello', 'foo', 'other')}`);
    expect(
      subheading('<p>T</p><p>Sub</p><p>- a</p><p>- b</p>', 6).getHTML(),
    ).toContain(`<h3>Sub</h3>${list('a', 'b')}`);
  });

  it('keep their marks and leave the other lines as body', () => {
    expect(
      subheading(
        '<p>T</p><p>Sub<br>- <strong>bold</strong> x<br>- [ ] task<br>plain</p>',
        6,
      ).getHTML(),
    ).toContain(
      `<h3>Sub</h3>${list('<strong>bold</strong> x')}<p>- [ ] task<br>plain</p>`,
    );
  });

  it('work for an empty heading line and the keyboard shortcut', () => {
    expect(subheading('<p>T</p><p><br>- a<br>- b</p>', 4).getHTML()).toContain(
      `<h3></h3>${list('a', 'b')}`,
    );
    const editor = mount('<p>T</p><p>Sub<br>- a<br>- b</p>');
    editor.commands.setTextSelection(6);
    const mac = /Mac/.test(navigator.platform);
    key(editor.view.dom, '3', { altKey: true, metaKey: mac, ctrlKey: !mac });
    expect(editor.getHTML()).toContain(`<h3>Sub</h3>${list('a', 'b')}`);
  });

  it('stay as they are when a heading only changes level, and undo restores them', () => {
    expect(subheading('<p>T</p><h2>Sub</h2><p>- a</p>', 6).getHTML()).toContain(
      '<h3>Sub</h3><p>- a</p>',
    );
    const editor = subheading('<p>T</p><p>Sub</p><p>- a</p>', 6);
    editor.commands.undo();
    expect(editor.getHTML()).toBe('<p>T</p><p>Sub</p><p>- a</p>');
  });
});

describe('Monostyled and code spellcheck', () => {
  it('disables spellcheck only in Monostyled paragraphs, inline code and code blocks', () => {
    const editor = mount(
      '<p>Normal text</p><p data-mono>Mono text</p><p>Has <code>inline</code> code</p><pre><code>let x = 1;</code></pre>',
    );
    const dom = editor.view.dom;
    expect(dom.getAttribute('spellcheck')).not.toBe('false');
    const [normal, mono] = Array.from(dom.querySelectorAll('p'));
    expect(normal?.getAttribute('spellcheck')).toBeNull();
    expect(mono?.getAttribute('spellcheck')).toBe('false');
    expect(dom.querySelector('code')?.getAttribute('spellcheck')).toBe('false');
    expect(dom.querySelector('.code-block')?.getAttribute('spellcheck')).toBe(
      'false',
    );
    expect(editor.getJSON().content?.[1]).toEqual({
      type: 'paragraph',
      attrs: { monostyled: true },
      content: [{ type: 'text', text: 'Mono text' }],
    });
  });
});

describe('editor Markdown input', () => {
  it('creates an inline code mark without transforming its contents', () => {
    const editor = mount();
    type(editor, '`a*b`');
    expect(editor.getJSON().content?.[0]?.content).toEqual([
      { type: 'text', marks: [{ type: 'code' }], text: 'a*b' },
    ]);
  });

  it.each([
    ['## ', 'heading', { level: 2 }],
    ['- ', 'bulletList', { dashed: false }],
    ['* ', 'bulletList', { dashed: false }],
    ['1. ', 'orderedList', { start: 1 }],
    ['> ', 'blockquote', undefined],
    ['[] ', 'taskList', undefined],
  ])('transforms %s into %s', (input, name, attrs) => {
    const editor = mount();
    type(editor, input);
    expect(editor.state.doc.firstChild?.type.name).toBe(name);
    if (attrs)
      expect({ ...editor.state.doc.firstChild?.attrs }).toMatchObject(attrs);
  });

  it.each([
    ['```ts', ' ', 'ts'],
    ['```c++', 'Enter', 'c++'],
    ['```', 'Enter', null],
  ])(
    'opens a CodeMirror block from %s with %s',
    async (input, trigger, language) => {
      const editor = mount();
      editor.view.focus();
      type(editor, input);
      if (trigger === 'Enter') expect(key(editor.view.dom, 'Enter')).toBe(true);
      else type(editor, trigger);
      expect(editor.getJSON().content?.[0]).toEqual({
        type: 'codeBlock',
        attrs: { language },
      });
      const cm = codeView(editor);
      await vi.waitFor(() =>
        expect(document.activeElement).toBe(cm.contentDOM),
      );
      expect(cm.state.doc.toString()).toBe('');
    },
  );
});

describe('lists typed on a later line', () => {
  it.each([
    ['- ', 'bulletList', { dashed: false }],
    ['* ', 'bulletList', { dashed: false }],
    ['1. ', 'orderedList', { start: 1 }],
    ['[] ', 'taskList', undefined],
  ])(
    'turns %s after a line break into %s and Enter continues it',
    (input, name, attrs) => {
      const editor = mount('<p>Title</p><p>first</p>');
      editor.view.focus();
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      expect(key(editor.view.dom, 'Enter')).toBe(true);
      type(editor, `${input}one`);
      const list = editor.state.doc.child(2);
      expect(editor.state.doc.child(1).textContent).toBe('first');
      expect(list.type.name).toBe(name);
      if (attrs) expect({ ...list.attrs }).toMatchObject(attrs);
      expect(list.textContent).toBe('one');
      expect(key(editor.view.dom, 'Enter')).toBe(true);
      type(editor, 'two');
      expect(editor.state.doc.child(2).childCount).toBe(2);
      expect(editor.state.doc.child(2).lastChild?.textContent).toBe('two');
    },
  );

  it('leaves a dash inside a sentence alone', () => {
    const editor = mount('<p>Title</p><p>first</p>');
    editor.view.focus();
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    key(editor.view.dom, 'Enter');
    type(editor, 'a - b');
    expect(editor.state.doc.child(1).type.name).toBe('paragraph');
    expect(editor.state.doc.childCount).toBe(2);
  });
});

describe('checklists', () => {
  const taskList = `<ul data-type="taskList">
    <li data-type="taskItem" data-checked="false"><p>First task</p></li>
    <li data-type="taskItem" data-checked="false"><p>Second task</p></li>
  </ul>`;

  it('updates the native checkbox and document when clicked or toggled with Space', async () => {
    const user = userEvent.setup();
    const editor = mount(taskList);
    const checkbox = getByRole<HTMLInputElement>(editor.view.dom, 'checkbox', {
      name: /first task/i,
    });
    const item = checkbox.closest(
      'ul[data-type="taskList"] li[data-type="taskItem"]',
    );
    expect(item?.getAttribute('data-checked')).toBe('false');
    const checked = () =>
      editor.state.doc.firstChild?.firstChild?.attrs.checked;

    await user.click(checkbox);
    expect(checkbox.checked).toBe(true);
    expect(item?.getAttribute('data-checked')).toBe('true');
    expect(checked()).toBe(true);
    await vi.waitFor(() => expect(editor.view.hasFocus()).toBe(true));
    checkbox.focus();
    await user.keyboard('[Space]');
    expect(checkbox.checked).toBe(false);
    expect(checked()).toBe(false);
  });

  it('moves a checked item below unchecked items when sorting is enabled', () => {
    const editor = mount(taskList, true);
    getByRole(editor.view.dom, 'checkbox', { name: /first task/i }).click();
    const list = editor.state.doc.firstChild;
    expect(list?.firstChild?.textContent).toBe('Second task');
    expect(list?.lastChild?.textContent).toBe('First task');
    expect(list?.lastChild?.attrs.checked).toBe(true);
  });
});

describe('embedded CodeMirror', () => {
  // Load the grammars these tests pick once, up front, so a cold load of a
  // language chunk is never part of a test's own time.
  beforeAll(
    () =>
      Promise.all(
        languages
          .filter(({ name }) => name === 'TypeScript' || name === 'Python')
          .map((entry) => entry.load()),
      ),
    60_000,
  );

  it('defers offscreen editors until intersection or selection enters the block', async () => {
    let notify!: IntersectionObserverCallback;
    const observer = {
      observe: vi.fn(),
      unobserve: vi.fn(),
      disconnect: vi.fn(),
    };
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: IntersectionObserverCallback) {
          notify = callback;
          return observer;
        }
      },
    );
    const editor = mount(
      '<p>Before</p><pre><code>first</code></pre><pre><code>second</code></pre>',
    );
    const root = editor.view.dom;
    const blocks = Array.from(root.querySelectorAll('.code-block'));
    expect(observer.observe).toHaveBeenCalledTimes(2);
    expect(root.querySelectorAll('.cm-editor')).toHaveLength(0);

    const target = blocks[0]!;
    notify(
      [{ target, isIntersecting: true } as IntersectionObserverEntry],
      observer as unknown as IntersectionObserver,
    );
    expect(target.querySelector('.cm-content')?.textContent).toBe('first');
    expect(blocks[1]?.querySelector('.cm-editor')).toBeNull();

    editor.view.focus();
    const second =
      editor.state.doc.child(0).nodeSize +
      editor.state.doc.child(1).nodeSize +
      1;
    editor.commands.setTextSelection(second + 2);
    await vi.waitFor(() => {
      const element = blocks[1]?.querySelector<HTMLElement>('.cm-editor');
      const cm = element && EditorView.findFromDOM(element);
      expect(cm?.hasFocus).toBe(true);
      expect(cm?.state.selection.main.head).toBe(2);
      expect(cm?.state.doc.toString()).toBe('second');
    });
    expect(observer.disconnect).toHaveBeenCalledOnce();
  });

  // Thirteen user steps over a list of every language: about 3.5 s of work
  // on an idle machine, so the default 5 s is no margin under load.
  it('opens, filters and selects a language without changing stored aliases on open', async () => {
    const user = userEvent.setup();
    const editor = mount(
      '<pre data-language="ts"><code>const n: number = 1;</code></pre>',
    );
    const cm = codeView(editor);
    await vi.waitFor(() =>
      expect(cm.state.facet(language)?.name).toBe('typescript'),
    );
    const root = editor.view.dom;
    const picker = getByRole(root, 'button', {
      name: 'Code language: TypeScript',
    });
    await user.click(picker);
    expect(picker.getAttribute('aria-expanded')).toBe('true');
    expect(editor.getJSON().content?.[0]?.attrs).toEqual({ language: 'ts' });
    await user.click(getByRole(root, 'option', { name: 'TypeScript' }));
    expect(editor.getJSON().content?.[0]?.attrs).toEqual({ language: 'ts' });
    await user.click(picker);
    const search = getByRole(root, 'combobox', { name: 'Search languages' });
    expect(document.activeElement).toBe(search);
    const initial = search.getAttribute('aria-activedescendant');
    await user.keyboard('{ArrowDown}');
    expect(search.getAttribute('aria-activedescendant')).not.toBe(initial);
    await user.keyboard('{ArrowUp}');
    expect(search.getAttribute('aria-activedescendant')).toBe(initial);
    await user.keyboard('python');
    expect(root.querySelectorAll('[role=option]')).toHaveLength(1);
    expect(getByRole(root, 'option', { name: 'Python' })).toBeTruthy();
    await user.keyboard('{Enter}');
    expect(editor.getJSON().content?.[0]?.attrs).toEqual({
      language: 'Python',
    });
    expect(picker.getAttribute('aria-expanded')).toBe('false');
    expect(cm.hasFocus).toBe(true);
    await vi.waitFor(() =>
      expect(cm.state.facet(language)?.name).toBe('python'),
    );

    await user.click(picker);
    await user.keyboard('{Escape}');
    expect(picker.getAttribute('aria-expanded')).toBe('false');
    expect(cm.hasFocus).toBe(true);
    expect(editor.getJSON().content?.[0]?.attrs).toEqual({
      language: 'Python',
    });

    await user.click(picker);
    await user.click(getByRole(root, 'option', { name: 'Plain text' }));
    // Picked Plain text is stored, so detection never colours it again.
    expect(editor.getJSON().content?.[0]?.attrs).toEqual({
      language: 'plaintext',
    });
    expect(cm.state.facet(language)).toBeNull();
  }, 20_000);

  it('guesses the language as soon as code is pasted, then again as it is typed', async () => {
    const editor = mount('<p>Title</p><pre><code></code></pre>');
    const cm = codeView(editor);
    const picker = editor.view.dom.querySelector('.code-language')!;
    expect(picker.getAttribute('aria-label')).toBe('Code language: Plain text');
    cm.dispatch({
      changes: { from: 0, insert: 'sudo apt update\nsudo apt install -y git' },
    });
    expect(picker.getAttribute('aria-label')).toBe('Code language: Shell');
    await vi.waitFor(() =>
      expect(cm.state.facet(language)?.name).toBe('shell'),
    );
    cm.dispatch({
      changes: { from: 0, to: cm.state.doc.length, insert: 'import os' },
    });
    cm.dispatch({
      changes: { from: cm.state.doc.length, insert: '\n\ndef main():' },
    });
    await vi.waitFor(() =>
      expect(picker.getAttribute('aria-label')).toBe('Code language: Python'),
    );
    expect(editor.getJSON().content?.[1]?.attrs).toEqual({ language: null });
  });

  it('colours a block with no language by guessing it, without storing it', async () => {
    const editor = mount(
      '<pre><code>sudo apt update\nsudo apt install -y git</code></pre>',
    );
    const cm = codeView(editor);
    const picker = editor.view.dom.querySelector('.code-language')!;
    expect(picker.getAttribute('aria-label')).toBe('Code language: Shell');
    await vi.waitFor(() =>
      expect(cm.state.facet(language)?.name).toBe('shell'),
    );
    expect(editor.getJSON().content?.[0]?.attrs).toEqual({ language: null });
    const plain = mount(
      '<pre data-language="plaintext"><code>sudo apt update</code></pre>',
    );
    expect(
      plain.view.dom
        .querySelector('.code-language')!
        .getAttribute('aria-label'),
    ).toBe('Code language: Plain text');
  });

  it('deletes the code block from its delete button, undoably', () => {
    const editor = mount(
      '<p>Before</p><pre><code>const n = 1;</code></pre><p>After</p>',
    );
    const remove = getByRole(editor.view.dom, 'button', {
      name: 'Delete code block',
    });
    remove.click();
    expect(editor.getHTML()).toBe('<p>Before</p><p>After</p>');
    expect(editor.commands.undo()).toBe(true);
    expect(editor.view.dom.querySelector('.code-block')).not.toBeNull();
    expect(editor.state.doc.child(1).textContent).toBe('const n = 1;');
  });

  it('leaves an empty paragraph when the only code block is deleted', () => {
    const editor = mount('<pre><code>x</code></pre>');
    getByRole(editor.view.dom, 'button', { name: 'Delete code block' }).click();
    expect(editor.getHTML()).toBe('<p></p>');
  });

  it('hides the delete button in a read-only note', () => {
    const editor = mount('<pre><code>x</code></pre>');
    editor.setEditable(false);
    const remove =
      editor.view.dom.querySelector<HTMLButtonElement>('.code-delete');
    expect(remove?.hidden).toBe(true);
  });

  it('copies the current code and swaps the icon for 1.5 seconds', async () => {
    const writeText = vi
      .fn<(text: string) => Promise<void>>()
      .mockResolvedValue(undefined);
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    // The copy goes through a few awaits before the icon swaps.
    const flush = async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    };
    try {
      const editor = mount('<pre><code>const n: number = 1;</code></pre>');
      const cm = codeView(editor);
      cm.dispatch({
        changes: { from: cm.state.doc.length, insert: '\n// updated' },
      });
      const copy = getByRole(editor.view.dom, 'button', { name: 'Copy code' });
      const normalIcon = copy.innerHTML;
      vi.useFakeTimers();
      copy.click();
      await flush();
      expect(copy.hasAttribute('data-copied')).toBe(true);
      expect(copy.innerHTML).not.toBe(normalIcon);
      expect(writeText).toHaveBeenCalledWith(
        'const n: number = 1;\n// updated',
      );
      await vi.advanceTimersByTimeAsync(1499);
      expect(copy.hasAttribute('data-copied')).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
      expect(copy.innerHTML).toBe(normalIcon);
      writeText.mockRejectedValueOnce(new Error('Permission denied'));
      copy.click();
      await flush();
      expect(editor.view.dom.querySelector('.code-bar')?.textContent).toContain(
        'Clipboard unavailable',
      );
    } finally {
      vi.useRealTimers();
      if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('synchronizes text and cursor positions in both directions and exits to adjacent text', async () => {
    const editor = mount(
      '<p>before</p><pre><code>abc\ndef</code></pre><p>after</p>',
    );
    const cm = codeView(editor);
    const start = editor.state.doc.firstChild!.nodeSize + 1;
    editor.view.focus();
    editor.commands.setTextSelection(start + 2);
    await vi.waitFor(() => expect(cm.hasFocus).toBe(true));
    expect(cm.state.selection.main.head).toBe(2);
    cm.dispatch({
      changes: [
        { from: 0, to: 1, insert: 'XYZ' },
        { from: 4, to: 7, insert: 'last' },
      ],
      selection: { anchor: 6, head: 5 },
    });
    expect(editor.state.doc.child(1).textContent).toBe('XYZbc\nlast');
    expect(editor.state.selection.anchor).toBe(start + 6);
    expect(editor.state.selection.head).toBe(start + 5);
    cm.dispatch({ selection: { anchor: 3 } });
    expect(editor.state.selection.head).toBe(start + 3);

    editor.view.dispatch(editor.state.tr.insertText('!', start + 1));
    expect(cm.state.doc.toString()).toBe('X!YZbc\nlast');
    editor.commands.setTextSelection(start + cm.state.doc.length);
    await vi.waitFor(() =>
      expect(cm.state.selection.main.head).toBe(cm.state.doc.length),
    );
    expect(key(cm.contentDOM, 'ArrowRight')).toBe(true);
    expect(editor.state.selection.$head.parent.textContent).toBe('after');
    expect(editor.view.hasFocus()).toBe(true);
  });

  it('does not steal focus after the outer selection moves away before the handoff', async () => {
    const editor = mount('<p>before</p><pre><code>code</code></pre>');
    const cm = codeView(editor);
    editor.view.focus();
    editor.commands.setTextSelection(editor.state.doc.firstChild!.nodeSize + 2);
    editor.commands.setTextSelection(1);
    await Promise.resolve();
    expect(cm.hasFocus).toBe(false);
    expect(editor.view.hasFocus()).toBe(true);
  });

  it('pastes multiline plain text inside the code block without applying Markdown rules', () => {
    const editor = mount('<pre><code>abc</code></pre><p>after</p>');
    const cm = codeView(editor);
    cm.focus();
    cm.dispatch({ selection: { anchor: 1, head: 2 } });
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', {
      value: {
        getData: (format: string) =>
          format === 'text/plain' ? '# title\r\n  `code`' : '',
      },
    });
    expect(cm.contentDOM.dispatchEvent(paste)).toBe(false);
    expect(cm.state.doc.toString()).toBe('a# title\n  `code`c');
    expect(editor.state.doc.firstChild?.textContent).toBe(
      cm.state.doc.toString(),
    );
    expect(editor.state.doc.childCount).toBe(2);
    expect(editor.state.doc.lastChild?.textContent).toBe('after');
    expect(editor.state.selection.head).toBe(1 + cm.state.selection.main.head);
  });

  it('preserves offsets when editing a code block loaded from JSON with CRLF line breaks', () => {
    const editor = mount({
      type: 'doc',
      content: [
        { type: 'codeBlock', content: [{ type: 'text', text: 'a\r\nb' }] },
      ],
    });
    const cm = codeView(editor);
    expect(cm.state.doc.toString()).toBe('a\r\nb');
    cm.dispatch({ changes: { from: 3, to: 4, insert: 'c' } });
    expect(editor.state.doc.firstChild?.textContent).toBe('a\r\nc');
  });

  it('leaves the final code block with Escape and deletes an empty block with Backspace', () => {
    const editor = mount('<pre><code></code></pre>');
    const cm = codeView(editor);
    cm.focus();
    expect(key(cm.contentDOM, 'Escape')).toBe(true);
    expect(editor.state.doc.child(1).type.name).toBe('paragraph');
    expect(editor.state.selection.$head.index(0)).toBe(1);
    cm.focus();
    expect(key(cm.contentDOM, 'Backspace')).toBe(true);
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
    expect(editor.state.selection).toEqual(
      TextSelection.create(editor.state.doc, 1),
    );
  });

  it('selects all code with Backspace at the start of a code block, then deletes it', () => {
    const editor = mount('<pre><code>pnpm dev</code></pre>');
    const cm = codeView(editor);
    cm.focus();
    cm.dispatch({ selection: { anchor: 0 } });
    expect(key(cm.contentDOM, 'Backspace')).toBe(true);
    expect(cm.state.selection.main).toMatchObject({ from: 0, to: 8 });
    expect(editor.state.doc.firstChild?.textContent).toBe('pnpm dev');
    expect(key(cm.contentDOM, 'Backspace')).toBe(true);
    expect(editor.state.doc.firstChild?.textContent).toBe('');
    expect(key(cm.contentDOM, 'Backspace')).toBe(true);
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
  });

  it('removes a blank line below a code block with Backspace, leaving the code alone', () => {
    const editor = mount('<pre><code>ls</code></pre><p><br>after</p>');
    const start = editor.state.doc.firstChild!.nodeSize + 1;
    editor.commands.setTextSelection(start);
    expect(key(editor.view.dom, 'Backspace')).toBe(true);
    expect(editor.state.doc.firstChild?.textContent).toBe('ls');
    expect(editor.getHTML()).toContain('<p>after</p>');
    expect(editor.state.selection.from).toBe(start);
  });

  it('moves the caret into a code block from the line below instead of joining it', () => {
    const editor = mount('<pre><code>ls</code></pre><p>after</p>');
    const end = editor.state.doc.firstChild!.nodeSize;
    editor.commands.setTextSelection(end + 1);
    expect(key(editor.view.dom, 'Backspace')).toBe(true);
    expect(editor.state.doc.childCount).toBe(2);
    expect(editor.state.doc.firstChild?.textContent).toBe('ls');
    expect(editor.state.selection.from).toBe(end - 1);
  });

  it('steps into a code block with the arrow keys from the lines around it', () => {
    const editor = mount(
      '<p>above</p><pre><code>one\ntwo</code></pre><p>below</p>',
    );
    const { view } = editor;
    // jsdom has no layout, so every caret counts as on a first or last line.
    view.endOfTextblock = () => true;
    const code = 7;
    editor.commands.setTextSelection(3);
    expect(key(view.dom, 'ArrowDown')).toBe(true);
    expect(view.state.selection.head).toBe(code + 1);
    const after = code + view.state.doc.child(1).nodeSize;
    editor.commands.setTextSelection(after + 2);
    expect(key(view.dom, 'ArrowUp')).toBe(true);
    expect(view.state.selection.head).toBe(code + 1 + 4);
    editor.commands.setTextSelection(after + 1);
    expect(key(view.dom, 'ArrowLeft')).toBe(true);
    expect(view.state.selection.head).toBe(code + 1 + 7);
    editor.commands.setTextSelection(6);
    expect(key(view.dom, 'ArrowRight')).toBe(true);
    expect(view.state.selection.head).toBe(code + 1);
  });

  it('leaves a code block with the arrow keys at its first and last lines', () => {
    const editor = mount(
      '<p>above</p><pre><code>one\ntwo</code></pre><p>below</p>',
    );
    const cm = codeView(editor);
    cm.focus();
    cm.dispatch({ selection: { anchor: 5 } });
    expect(key(cm.contentDOM, 'ArrowDown')).toBe(true);
    expect(editor.state.selection.$head.parent.textContent).toBe('below');
    cm.focus();
    cm.dispatch({ selection: { anchor: 1 } });
    expect(key(cm.contentDOM, 'ArrowUp')).toBe(true);
    expect(editor.state.selection.$head.parent.textContent).toBe('above');
  });

  it('follows changes to outer read-only mode', () => {
    const editor = mount('<pre><code>code</code></pre>');
    const cm = codeView(editor);
    editor.setEditable(false, false);
    expect(cm.state.facet(EditorState.readOnly)).toBe(true);
    expect(cm.contentDOM.getAttribute('contenteditable')).toBe('false');
    expect(
      editor.view.dom.querySelector<HTMLButtonElement>('.code-language')
        ?.disabled,
    ).toBe(true);
    editor.setEditable(true, false);
    expect(cm.state.facet(EditorState.readOnly)).toBe(false);
    expect(cm.contentDOM.getAttribute('contenteditable')).toBe('true');
  });

  it('uses the outer document history for code edits and undo/redo shortcuts', () => {
    const editor = mount('<pre><code>code</code></pre>');
    const cm = codeView(editor);
    cm.focus();
    cm.dispatch({ selection: { anchor: cm.state.doc.length } });
    expect(key(cm.contentDOM, 'Enter')).toBe(true);
    expect(cm.state.doc.toString()).toBe('code\n');
    expect(editor.state.doc.firstChild?.textContent).toBe('code\n');

    const mod = /Mac/.test(navigator.platform)
      ? { metaKey: true }
      : { ctrlKey: true };
    expect(key(cm.contentDOM, 'z', mod)).toBe(true);
    expect(cm.state.doc.toString()).toBe('code');
    expect(editor.state.doc.firstChild?.textContent).toBe('code');
    expect(
      key(cm.contentDOM, 'Z', { ...mod, shiftKey: true, keyCode: 90 }),
    ).toBe(true);
    expect(cm.state.doc.toString()).toBe('code\n');
    expect(editor.commands.undo()).toBe(true);
    expect(cm.state.doc.toString()).toBe('code');
  });
});

it('round-trips JSON with inline code, fenced code and an atomic note link', () => {
  const editor = mount();
  editor.commands.insertContent([
    {
      type: 'paragraph',
      content: [
        { type: 'text', marks: [{ type: 'code' }], text: 'let x' },
        {
          type: 'noteLink',
          attrs: { noteId: 'target/id', label: 'Target & note' },
        },
      ],
    },
    {
      type: 'codeBlock',
      attrs: { language: 'ts' },
      content: [{ type: 'text', text: '  const a = 1;\n\n  const b = 2;' }],
    },
  ]);
  const json = JSON.parse(JSON.stringify(editor.getJSON())) as Content;
  expect(mount(json).getJSON()).toEqual(editor.getJSON());
  expect(mount(editor.getHTML()).getJSON()).toEqual(editor.getJSON());
  const link = editor.view.dom.querySelector('a[data-note-id]');
  expect(link?.getAttribute('href')).toBe('/app/note/target%2Fid');
  expect(link?.textContent).toBe('Target & note');
  expect(editor.state.doc.firstChild?.lastChild?.isAtom).toBe(true);
});

describe('code block button', () => {
  const blocks = (editor: Editor) =>
    editor.state.doc.children.map((block) => ({
      type: block.type.name,
      text: block.children
        .map((child) => (child.type.name === 'hardBreak' ? '\n' : child.text))
        .join(''),
    }));

  it('starts an empty code block on a blank line below text, leaving the text', () => {
    const editor = mount('<p>T</p><p>Para<br><br><br></p>');
    editor.commands.setTextSelection(11);
    formatCommands(editor).codeBlock();
    expect(blocks(editor)).toEqual([
      { type: 'paragraph', text: 'T' },
      { type: 'paragraph', text: 'Para\n\n' },
      { type: 'codeBlock', text: '' },
      // A code block at the end keeps a line below it to type on.
      { type: 'paragraph', text: '' },
    ]);
    expect(editor.isActive('codeBlock')).toBe(true);
  });

  it('starts it on a blank line between lines', () => {
    const editor = mount('<p>T</p><p>One<br><br>Two</p>');
    editor.commands.setTextSelection(8);
    formatCommands(editor).codeBlock();
    expect(blocks(editor)).toEqual([
      { type: 'paragraph', text: 'T' },
      { type: 'paragraph', text: 'One' },
      { type: 'codeBlock', text: '' },
      { type: 'paragraph', text: 'Two' },
    ]);
  });

  it('turns only the caret line into code', () => {
    const editor = mount('<p>T</p><p>One<br>Two</p>');
    editor.commands.setTextSelection(9);
    formatCommands(editor).codeBlock();
    expect(blocks(editor)).toEqual([
      { type: 'paragraph', text: 'T' },
      { type: 'paragraph', text: 'One' },
      { type: 'codeBlock', text: 'Two' },
      { type: 'paragraph', text: '' },
    ]);
  });
});

describe('copying code into another note', () => {
  const clipboard = () => {
    const data = new Map<string, string>();
    return {
      data,
      value: {
        setData: (type: string, value: string) => data.set(type, value),
        getData: (type: string) => data.get(type) ?? '',
        clearData: () => data.clear(),
      },
    };
  };
  const code = '# comment\nsudo apt update\ncurl https://example.com/x.sh';

  it('copies lines from a code block as a code block with its language', () => {
    const source = mount(
      `<pre data-language="bash"><code>${code}</code></pre>`,
    );
    const cm = codeView(source);
    cm.dispatch({ selection: { anchor: 0, head: cm.state.doc.length } });
    const { data, value } = clipboard();
    const copy = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(copy, 'clipboardData', { value });
    cm.contentDOM.dispatchEvent(copy);
    expect(copy.defaultPrevented).toBe(true);
    expect(data.get('text/plain')).toBe(code);

    const target = mount('<p>Other note</p><p></p>');
    target.commands.setTextSelection(target.state.doc.content.size - 1);
    // jsdom has no ClipboardEvent; ProseMirror only needs an event.
    target.view.pasteHTML(
      data.get('text/html')!,
      new Event('paste') as ClipboardEvent,
    );
    const block = target.state.doc.child(1);
    expect(block.type.name).toBe('codeBlock');
    expect(block.attrs.language).toBe('bash');
    expect(block.textContent).toBe(code);
    expect(target.state.doc.childCount).toBeLessThanOrEqual(3);
  });

  it('leaves a few characters within a line to the plain copy', () => {
    const source = mount(`<pre><code>${code}</code></pre>`);
    const cm = codeView(source);
    cm.dispatch({ selection: { anchor: 2, head: 9 } });
    const { data, value } = clipboard();
    const copy = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(copy, 'clipboardData', { value });
    cm.contentDOM.dispatchEvent(copy);
    expect(data.get('text/html')).toBeUndefined();
  });
});

describe('Monostyled and inline code', () => {
  it('are one or the other on a line', () => {
    const editor = mount('<p>Title</p><p>run <code>ls</code> now</p>');
    editor.commands.setTextSelection(9);
    formatCommands(editor).monostyled(true);
    expect(editor.getHTML()).toContain(
      '<p data-mono="" spellcheck="false">run ls now</p>',
    );
    editor.commands.setTextSelection({ from: 12, to: 18 });
    formatCommands(editor).code();
    expect(editor.getHTML()).toContain(
      '<p>run <code spellcheck="false">ls now</code></p>',
    );
  });

  it('Mod-e in a Monostyled line makes it plain before adding code', () => {
    const editor = mount('<p>Title</p><p data-mono>run ls</p>');
    editor.commands.setTextSelection({ from: 12, to: 14 });
    key(editor.view.dom, 'e', { ctrlKey: true });
    expect(editor.getHTML()).toContain(
      '<p>run <code spellcheck="false">ls</code></p>',
    );
  });
});

describe('arrow', () => {
  it('turns -> into ➔ as it is typed, and Backspace turns it back', () => {
    const editor = mount('<p>Title</p><p>a</p>');
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    type(editor, ' -> b');
    expect(editor.state.doc.lastChild?.textContent).toBe('a ➔ b');
    type(editor, ' ->');
    expect(key(editor.view.dom, 'Backspace')).toBe(true);
    expect(editor.state.doc.lastChild?.textContent).toBe('a ➔ b ->');
  });

  it('only turns exactly -> into an arrow, never -->', () => {
    const editor = mount('<p>Title</p><p>a</p>');
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    type(editor, ' --> b ->');
    expect(editor.state.doc.lastChild?.textContent).toBe('a --> b ➔');
    const start = mount('<p>Title</p><p></p>');
    start.commands.setTextSelection(start.state.doc.content.size - 1);
    type(start, '->');
    expect(start.state.doc.lastChild?.textContent).toBe('➔');
  });

  it('keeps -> in code and Monostyled text', () => {
    const editor = mount(
      '<p>Title</p><p data-mono>a</p><p>b <code>cd</code></p>',
    );
    editor.commands.setTextSelection(editor.state.doc.child(1).nodeSize + 6);
    type(editor, '->');
    expect(editor.state.doc.child(1).textContent).toBe('a->');
    editor.commands.setTextSelection(editor.state.doc.content.size - 2);
    type(editor, '->');
    expect(editor.state.doc.lastChild?.textContent).toBe('b c->d');
  });
});
