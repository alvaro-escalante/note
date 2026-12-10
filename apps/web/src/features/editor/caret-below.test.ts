import { Editor, type Content } from '@tiptap/core';
import { afterEach, expect, it } from 'vitest';
import { extensions } from './extensions.js';
import { caretBelowContent } from './caret-below.js';

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

const mount = (content: Content) => {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: extensions(() => false),
    content,
    editorProps: { handleScrollToSelection: () => true },
  });
  editors.push(editor);
  return editor;
};

it('starts a new line after an image ending the note, once', () => {
  // An inline object, as an image is (attachments need the app's service).
  const editor = mount({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Title' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Text' },
          { type: 'noteLink', attrs: { noteId: 'n', label: 'Other' } },
        ],
      },
    ],
  });
  caretBelowContent(editor.view);
  caretBelowContent(editor.view);
  const last = editor.state.doc.lastChild!;
  expect(last.lastChild?.type.name).toBe('hardBreak');
  expect(last.childCount).toBe(3);
  expect(editor.state.selection.from).toBe(editor.state.doc.content.size - 1);
});

it('puts the caret at the end of text, and in a new line after a table', () => {
  const text = mount('<p>Title</p><p>Body</p>');
  caretBelowContent(text.view);
  expect(text.state.doc.lastChild?.textContent).toBe('Body');
  expect(text.state.selection.from).toBe(text.state.doc.content.size - 1);

  const table = mount('<p>Title</p><table><tr><td>x</td></tr></table>');
  caretBelowContent(table.view);
  expect(table.state.doc.lastChild?.type.name).toBe('paragraph');
  expect(table.state.selection.$from.parent).toBe(table.state.doc.lastChild);
});
