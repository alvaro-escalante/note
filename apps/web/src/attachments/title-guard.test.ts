import { Editor } from '@tiptap/core';
import { afterEach, expect, it } from 'vitest';
import { extensions } from '../editor/extensions.js';
import { attachmentExtension } from './editor.js';

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

const image = {
  type: 'attachment',
  attrs: { attachmentId: 'a', originalName: 'a.png', mime: 'image/png' },
};

it('never puts an image in or above the title', () => {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: [...extensions(() => false), attachmentExtension()],
    content: '<p>Title</p><p>Body</p>',
  });
  editors.push(editor);
  const node = editor.schema.nodeFromJSON(image);
  editor.view.dispatch(
    editor.state.tr.insert(3, node).setMeta('uiEvent', 'drop'),
  );
  editor.view.dispatch(
    editor.state.tr
      .insert(0, editor.schema.nodes.paragraph!.create(null, node))
      .setMeta('uiEvent', 'drop'),
  );
  expect(editor.state.doc.firstChild?.textContent).toBe('Title');
  expect(editor.state.doc.childCount).toBe(2);
  editor.view.dispatch(
    editor.state.tr.insert(12, node).setMeta('uiEvent', 'drop'),
  );
  // Loading or syncing is never held back.
  editor.view.dispatch(editor.state.tr.insert(6, node));
  expect(editor.state.doc.firstChild?.childCount).toBe(2);
  expect(editor.state.doc.lastChild?.childCount).toBe(2);
});
