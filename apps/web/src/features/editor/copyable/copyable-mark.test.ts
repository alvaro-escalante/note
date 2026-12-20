import { Editor } from '@tiptap/core';
import { afterEach, expect, it, vi } from 'vitest';
import { extensions } from '../extensions.js';

const copy = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../platform/clipboard.js', () => ({ copyToClipboard: copy }));

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  copy.mockClear();
});

const mount = () => {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: extensions(() => false),
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Run ' },
            {
              type: 'text',
              text: 'pnpm test',
              marks: [{ type: 'copyable' }],
            },
          ],
        },
      ],
    },
  });
  editors.push(editor);
  return editor;
};

it('shows a copy button that copies the text and ticks', async () => {
  const editor = mount();
  const button = editor.view.dom.querySelector<HTMLButtonElement>(
    '.copyable .copyable-copy',
  );
  expect(button).toBeTruthy();
  button!.click();
  await vi.waitFor(() =>
    expect(button!.hasAttribute('data-copied')).toBe(true),
  );
  expect(copy).toHaveBeenCalledWith('pnpm test');
});

it('toggles on a selection', () => {
  const editor = mount();
  editor.commands.setTextSelection({ from: 1, to: 4 });
  editor.commands.toggleCopyable();
  expect(editor.isActive('copyable')).toBe(true);
  editor.commands.toggleCopyable();
  expect(editor.isActive('copyable')).toBe(false);
});
