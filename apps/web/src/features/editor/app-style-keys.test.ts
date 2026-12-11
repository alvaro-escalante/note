import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  Reflect.deleteProperty(window, 'notexDesktop');
  vi.resetModules();
  document.body.replaceChildren();
});

const load = async (desktop: boolean) => {
  if (desktop) Object.assign(window, { notexDesktop: {} });
  vi.resetModules();
  const { extensions } = await import('./extensions.js');
  const { formatShortcuts } = await import('./toolbar/format-commands.js');
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: extensions(() => false),
    content: '<p>Title</p><p>One<br>Two</p>',
    editorProps: { handleScrollToSelection: () => true },
  });
  const press = (key: string, alt = false) =>
    editor.view.dom.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        ctrlKey: true,
        altKey: alt,
        bubbles: true,
        cancelable: true,
      }),
    );
  return { editor, press, formatShortcuts };
};

describe('text style keys', () => {
  it('are Cmd+number in the desktop app, styling only the caret line', async () => {
    const { editor, press, formatShortcuts } = await load(true);
    expect(formatShortcuts.Heading).toBe('Mod-2');
    editor.commands.setTextSelection(12);
    press('2');
    expect(editor.getHTML()).toContain('<p>Title</p><p>One</p><h2>Two</h2>');
    press('4');
    expect(editor.getHTML()).toContain('<p>One</p><h4>Two</h4>');
    press('0');
    expect(editor.getHTML()).toContain('<p>Title</p><p>One</p><p>Two</p>');
    editor.destroy();
  });

  it('stay Option+Cmd+number in the browser', async () => {
    const { editor, press, formatShortcuts } = await load(false);
    expect(formatShortcuts.Heading).toBe('Mod-Alt-2');
    editor.commands.setTextSelection(12);
    press('2');
    expect(editor.getHTML()).toBe('<p>Title</p><p>One<br>Two</p>');
    editor.destroy();
  });
});
