// @vitest-environment jsdom
import type { EditorView } from '@tiptap/pm/view';
import { describe, expect, it } from 'vitest';
import { caretBeforeToggle } from './caret-before-toggle.js';

const setup = () => {
  const dom = document.createElement('div');
  dom.innerHTML =
    '<h2>Personal Websites<button class="heading-toggle"></button></h2>';
  document.body.append(dom);
  const view = { dom, root: document } as unknown as EditorView;
  return { dom, view, heading: dom.firstElementChild as HTMLElement };
};

describe('caretBeforeToggle', () => {
  it('moves a caret after the chevron back to the end of the text', () => {
    const { view, heading } = setup();
    window.getSelection()!.collapse(heading, 2);
    expect(caretBeforeToggle(view)).toBe(true);
    const selection = window.getSelection()!;
    expect(selection.focusNode?.textContent).toBe('Personal Websites');
    expect(selection.focusOffset).toBe('Personal Websites'.length);
  });

  it('leaves a caret inside the text alone', () => {
    const { view, heading } = setup();
    window.getSelection()!.collapse(heading.firstChild, 3);
    expect(caretBeforeToggle(view)).toBe(false);
  });
});
