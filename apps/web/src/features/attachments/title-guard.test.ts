import { Editor } from '@tiptap/core';
import { afterEach, expect, it } from 'vitest';
import { extensions } from '../editor/extensions.js';
import { NodeSelection } from '@tiptap/pm/state';
import { attachmentExtension } from './editor.js';
import { startImageMove } from './download/drag-out.js';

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

it('moves an image dropped off the lines below the title or to the end', () => {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: [...extensions(() => false), attachmentExtension()],
    content: '<p>Title</p><p>Body</p><p>End</p>',
  });
  editors.push(editor);
  const { view } = editor;
  const drop = (clientY: number) => {
    let from = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'attachment') from = pos;
    });
    view.dispatch(
      editor.state.tr.setSelection(
        NodeSelection.create(editor.state.doc, from),
      ),
    );
    startImageMove(view);
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clientY', { value: clientY });
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  };
  editor.commands.insertContentAt(11, image);
  (view.nodeDOM(0) as HTMLElement).getBoundingClientRect = () =>
    ({ bottom: 50 }) as DOMRect;
  drop(500);
  expect(editor.state.doc.lastChild?.childCount).toBe(3);
  expect(editor.state.doc.child(1).textContent).toBe('Body');
  drop(10);
  expect(editor.state.doc.child(1).firstChild?.type.name).toBe('attachment');
  expect(editor.state.doc.lastChild?.lastChild?.type.name).not.toBe(
    'attachment',
  );
  expect(editor.state.doc.firstChild?.textContent).toBe('Title');
});
