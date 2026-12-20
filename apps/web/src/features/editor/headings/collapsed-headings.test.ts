import { Editor } from '@tiptap/core';
import type { Content } from '@tiptap/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { collapsedKey } from './collapsed-store.js';
import { extensions, headingRowAt } from '../extensions.js';

const mounted: { editor: Editor; element: HTMLElement }[] = [];

beforeEach(() => {
  localStorage.clear();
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
  localStorage.clear();
});

const mount = (content: Content, noteId = 'note-1') => {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: extensions(() => false, noteId),
    content,
    editorProps: { handleScrollToSelection: () => true },
  });
  mounted.push({ editor, element });
  return editor;
};

const unmount = (editor: Editor) => {
  const index = mounted.findIndex((entry) => entry.editor === editor);
  const [entry] = mounted.splice(index, 1);
  entry!.editor.destroy();
  entry!.element.remove();
};

const key = (editor: Editor, value: string) =>
  !editor.view.dom.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: value,
      bubbles: true,
      cancelable: true,
    }),
  );

const headingPos = (editor: Editor, text: string) => {
  let found = -1;
  editor.state.doc.forEach((node, pos) => {
    if (found < 0 && node.type.name === 'heading' && node.textContent === text)
      found = pos;
  });
  if (found < 0) throw new Error(`Expected a heading "${text}"`);
  return found;
};

const toggle = (editor: Editor, text: string) => {
  const heading = Array.from(editor.view.dom.querySelectorAll('h2, h3')).find(
    (element) => element.textContent === text,
  );
  heading!.querySelector<HTMLButtonElement>('.heading-toggle')!.click();
};

const expanded = (editor: Editor, text: string) => {
  const heading = Array.from(editor.view.dom.querySelectorAll('h2, h3')).find(
    (element) => element.textContent === text,
  );
  return heading!
    .querySelector('.heading-toggle')!
    .getAttribute('aria-expanded');
};

const caretAtStart = (editor: Editor, text: string) =>
  editor.commands.setTextSelection(headingPos(editor, text) + 1);

const note =
  '<h1>PI4</h1><h2>INFO</h2><p>ip 10.0.0.2</p><p>user admin</p>' +
  '<h2>Guide</h2><p>Step one</p><p>Step two</p>';

describe('Backspace around collapsed sections', () => {
  it('does not reach into the collapsed section above', () => {
    const editor = mount(note);
    toggle(editor, 'INFO');
    toggle(editor, 'Guide');
    const before = editor.getJSON();
    caretAtStart(editor, 'Guide');
    expect(key(editor, 'Backspace')).toBe(true);
    expect(editor.getJSON()).toEqual(before);
    expect(expanded(editor, 'INFO')).toBe('false');
    expect(expanded(editor, 'Guide')).toBe('false');
  });

  it('also guards an expanded heading below a collapsed section', () => {
    const editor = mount(note);
    toggle(editor, 'INFO');
    const before = editor.getJSON();
    caretAtStart(editor, 'Guide');
    key(editor, 'Backspace');
    expect(editor.getJSON()).toEqual(before);
  });

  it('removes a blank line above a collapsed heading, keeping its section', () => {
    const editor = mount(
      '<h1>PI4</h1><p>Intro</p><p></p><p></p><h2>Guide</h2><p>Step one</p>',
    );
    toggle(editor, 'Guide');
    caretAtStart(editor, 'Guide');
    key(editor, 'Backspace');
    key(editor, 'Backspace');
    expect(editor.getHTML()).toContain('<p>Intro</p><h2>Guide</h2>');
    expect(expanded(editor, 'Guide')).toBe('false');
    // At the normal spacing it stays put.
    key(editor, 'Backspace');
    expect(editor.getHTML()).toContain(
      '<p>Intro</p><h2>Guide</h2><p>Step one</p>',
    );
    expect(expanded(editor, 'Guide')).toBe('false');
  });

  it('removes a line break above a collapsed heading', () => {
    const editor = mount(
      '<h1>PI4</h1><p>Intro<br><br></p><h2>Guide</h2><p>Step one</p>',
    );
    toggle(editor, 'Guide');
    caretAtStart(editor, 'Guide');
    key(editor, 'Backspace');
    expect(editor.getHTML()).toContain('<p>Intro<br></p><h2>Guide</h2>');
    expect(expanded(editor, 'Guide')).toBe('false');
  });

  it('removes an empty line below a collapsed section', () => {
    const editor = mount(note);
    toggle(editor, 'INFO');
    const end = headingPos(editor, 'INFO') + 'INFO'.length + 1;
    editor.commands.setTextSelection(end);
    key(editor, 'Enter');
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
    key(editor, 'Backspace');
    expect(editor.getHTML()).toBe(
      '<h1>PI4</h1><h2>INFO</h2><p>ip 10.0.0.2</p><p>user admin</p><h2>Guide</h2><p>Step one</p><p>Step two</p>',
    );
    expect(editor.state.selection.from).toBe(end);
    expect(expanded(editor, 'INFO')).toBe('false');
  });

  it('Enter still adds the line after the section once a change from another device replaced its last block', () => {
    const editor = mount(
      '<h1>T</h1><h2>INFO</h2><p>a</p><p>b</p><h2>STUDY</h2><p>x</p>',
    );
    toggle(editor, 'INFO');
    const end = headingPos(editor, 'INFO') + 'INFO'.length + 1;
    editor.commands.setTextSelection(end);
    key(editor, 'Enter');
    // The same minimal patch use-remote-body applies: the blank line came
    // back from the other device as a line break at the end of "b".
    const incoming = editor.schema.nodeFromJSON({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'T' }],
        },
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'INFO' }],
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'a' }] },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'b' }, { type: 'hardBreak' }],
        },
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'STUDY' }],
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'x' }] },
      ],
    });
    const current = editor.state.doc;
    const start = current.content.findDiffStart(incoming.content)!;
    const diffEnd = current.content.findDiffEnd(incoming.content)!;
    editor.view.dispatch(
      editor.state.tr
        .replace(start, diffEnd.a, incoming.slice(start, diffEnd.b))
        .setMeta('preventUpdate', true),
    );
    editor.commands.setTextSelection(end);
    key(editor, 'Enter');
    editor.commands.insertContent('New');
    expect(editor.getHTML()).toBe(
      '<h1>T</h1><h2>INFO</h2><p>a</p><p>b<br></p><p>New</p><h2>STUDY</h2><p>x</p>',
    );
    expect(expanded(editor, 'INFO')).toBe('false');
  });

  it('Delete at the end of a collapsed heading leaves its section alone', () => {
    const editor = mount(note);
    toggle(editor, 'INFO');
    const before = editor.getJSON();
    editor.commands.setTextSelection(headingPos(editor, 'INFO') + 5);
    expect(key(editor, 'Delete')).toBe(true);
    expect(editor.getJSON()).toEqual(before);
  });
});

describe('remembered collapsed headings', () => {
  it('stay collapsed after leaving the note and coming back', () => {
    const first = mount(note);
    toggle(first, 'Guide');
    unmount(first);
    const again = mount(note);
    expect(expanded(again, 'INFO')).toBe('true');
    expect(expanded(again, 'Guide')).toBe('false');
    toggle(again, 'Guide');
    unmount(again);
    expect(localStorage.getItem(collapsedKey('note-1'))).toBeNull();
    expect(expanded(mount(note), 'Guide')).toBe('true');
  });

  it('are kept per note', () => {
    toggle(mount(note, 'a'), 'INFO');
    expect(expanded(mount(note, 'b'), 'INFO')).toBe('true');
    expect(expanded(mount(note, 'a'), 'INFO')).toBe('false');
  });

  it('do not keep heading text in storage', () => {
    toggle(mount(note), 'INFO');
    expect(localStorage.getItem(collapsedKey('note-1'))).not.toContain('INFO');
  });

  it('find the heading again after headings are added above it', () => {
    const first = mount(note);
    toggle(first, 'Guide');
    unmount(first);
    const editor = mount(
      '<h1>PI4</h1><h2>New</h2><p>x</p><h2>INFO</h2><p>ip</p><h2>Guide</h2><p>Step</p>',
    );
    expect(expanded(editor, 'New')).toBe('true');
    expect(expanded(editor, 'INFO')).toBe('true');
    expect(expanded(editor, 'Guide')).toBe('false');
  });

  it('come back after a change from another device replaces the note', () => {
    const editor = mount(note);
    toggle(editor, 'Guide');
    editor.view.dispatch(
      editor.state.tr
        .replaceWith(
          0,
          editor.state.doc.content.size,
          editor.schema.nodeFromJSON(editor.getJSON()).content,
        )
        .setMeta('preventUpdate', true),
    );
    expect(expanded(editor, 'Guide')).toBe('false');
  });
});

describe('clicking a heading row', () => {
  const rowClick = (
    editor: Editor,
    text: string,
    onText: boolean,
    detail = 1,
  ) => {
    const heading = Array.from(editor.view.dom.querySelectorAll('h2')).find(
      (element) => element.textContent === text,
    )!;
    // jsdom has no layout: the text's line box is 0..100 x 0..20.
    vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue([
      { left: 0, right: 100, top: 0, bottom: 20 },
    ] as unknown as DOMRectList);
    const event = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      detail,
      clientX: onText ? 50 : 400,
      clientY: 10,
    });
    heading.dispatchEvent(event);
    vi.restoreAllMocks();
    return event.defaultPrevented;
  };

  it('folds and unfolds the section when double-clicked away from the text', () => {
    if (!('getClientRects' in Range.prototype))
      Object.assign(Range.prototype, { getClientRects: () => [] });
    const editor = mount(note);
    // A single click only places the caret (jsdom has no hit testing).
    Object.assign(document, { elementFromPoint: () => null });
    expect(rowClick(editor, 'INFO', false)).toBe(false);
    expect(expanded(editor, 'INFO')).toBe('true');
    // A double click folds, and the next double click unfolds.
    expect(rowClick(editor, 'INFO', false, 2)).toBe(true);
    expect(expanded(editor, 'INFO')).toBe('false');
    expect(rowClick(editor, 'INFO', false, 2)).toBe(true);
    expect(expanded(editor, 'INFO')).toBe('true');
  });

  it('leaves a click on the text to place the caret', () => {
    if (!('getClientRects' in Range.prototype))
      Object.assign(Range.prototype, { getClientRects: () => [] });
    const editor = mount(note);
    const heading = Array.from(editor.view.dom.querySelectorAll('h2')).find(
      (element) => element.textContent === 'INFO',
    )!;
    vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue([
      { left: 0, right: 100, top: 0, bottom: 20 },
    ] as unknown as DOMRectList);
    const at = (clientX: number) =>
      headingRowAt(editor.view, heading, { clientX, clientY: 10 });
    expect(at(50)).toBeUndefined();
    expect(at(400)).toBe(headingPos(editor, 'INFO'));
    vi.restoreAllMocks();
  });
});
