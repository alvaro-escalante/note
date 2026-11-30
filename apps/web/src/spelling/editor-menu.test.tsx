import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { extensions } from '../editor/extensions.js';
import { shortcutLabel } from '../editor/format-commands.js';
import { EditorMenu } from './editor-menu.js';

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

function setup(editable = true) {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: extensions(() => false),
    content: '<p>hello world</p>',
    editable,
    editorProps: { handleScrollToSelection: () => true },
  });
  editors.push(editor);
  // Select "hello".
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 1, 6)),
  );
  const onLink = vi.fn();
  const view = () =>
    render(
      <EditorMenu
        editor={editor}
        target={{ point: { x: 10, y: 10 } }}
        spelling={{ enabled: true, words: [] } as never}
        onSpellingChange={() => {}}
        onLink={onLink}
        close={() => {}}
      />,
    );
  return { editor, view, onLink };
}

const flush = () => act(async () => {});
const button = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${name}`) });

describe('editor context menu formatting', () => {
  it('lists marks, Link…, a Format submenu and Clear formatting with shortcuts', () => {
    const { view } = setup();
    view();
    for (const name of [
      'Bold',
      'Italic',
      'Underline',
      'Strikethrough',
      'Inline code',
      'Link…',
      'Format',
      'Clear formatting',
      'Cut',
      'Copy',
      'Paste',
      'Spelling',
    ])
      expect(button(name)).toBeTruthy();
    expect(button('Bold').querySelector('.menu-shortcut')?.textContent).toBe(
      shortcutLabel('Mod-b'),
    );
    fireEvent.click(button('Format'));
    for (const name of [
      'Title',
      'Heading',
      'Subheading',
      'Body',
      'Monostyled',
      'Bulleted list',
      'Dashed list',
      'Numbered list',
      'Checklist',
      'Block quote',
    ])
      expect(button(name)).toBeTruthy();
    expect(button('Body').getAttribute('aria-pressed')).toBe('true');
  });

  it('toggles a mark and shows it as active next time', async () => {
    const { editor, view } = setup();
    const first = view();
    expect(button('Bold').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button('Bold'));
    await flush();
    expect(editor.isActive('bold')).toBe(true);
    first.unmount();
    view();
    expect(button('Bold').getAttribute('aria-pressed')).toBe('true');
    expect(button('Bold').querySelector('.menu-check svg')).not.toBeNull();
  });

  it('applies block styles and clears formatting', async () => {
    const { editor, view } = setup();
    let menu = view();
    fireEvent.click(button('Format'));
    fireEvent.click(button('Heading'));
    await flush();
    expect(editor.isActive('heading', { level: 2 })).toBe(true);
    menu.unmount();
    menu = view();
    fireEvent.click(button('Format'));
    expect(button('Heading').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button('Body'));
    await flush();
    menu.unmount();
    menu = view();
    fireEvent.click(button('Format'));
    fireEvent.click(button('Checklist'));
    await flush();
    expect(editor.isActive('taskList')).toBe(true);
    menu.unmount();
    view();
    fireEvent.click(button('Clear formatting'));
    await flush();
    expect(editor.isActive('taskList')).toBe(false);
    expect(editor.isActive('paragraph')).toBe(true);
  });

  it('opens Format as a side submenu from the keyboard', () => {
    const { view } = setup();
    view();
    const trigger = button('Format');
    expect(trigger.getAttribute('aria-haspopup')).toBe('true');
    fireEvent.keyDown(trigger, { key: 'ArrowRight' });
    const flyout = screen.getByRole('group', { name: 'Format' });
    expect(flyout.classList.contains('menu-flyout')).toBe(true);
    expect(document.activeElement).toBe(button('Title'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(button('Heading'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(screen.queryByRole('group', { name: 'Format' })).toBeNull();
    expect(document.activeElement).toBe(button('Format'));
  });

  it('opens the link dialog from Link…', async () => {
    const { view, onLink } = setup();
    view();
    fireEvent.click(button('Link…'));
    await flush();
    expect(onLink).toHaveBeenCalled();
  });

  it('disables formatting that does not apply', () => {
    const { view } = setup(false);
    view();
    for (const name of [
      'Bold',
      'Inline code',
      'Link…',
      'Format',
      'Clear formatting',
    ])
      expect((button(name) as HTMLButtonElement).disabled).toBe(true);
  });
});
