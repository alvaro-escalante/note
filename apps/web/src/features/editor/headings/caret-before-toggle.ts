import type { EditorView } from '@tiptap/pm/view';

/**
 * The browser may leave its caret after a heading's chevron button (End,
 * a click beside it). The chevron is not text, so the caret moves back to
 * the end of the heading's text. Returns true when it moved the caret.
 */
export const caretBeforeToggle = (view: EditorView): boolean => {
  const selection = view.dom.ownerDocument.getSelection();
  if (!selection || !selection.isCollapsed) return false;
  const { focusNode, focusOffset } = selection;
  if (!(focusNode instanceof Element) || focusNode.parentElement !== view.dom)
    return false;
  const toggle = Array.from(focusNode.children).find((child) =>
    child.classList.contains('heading-toggle'),
  );
  if (!toggle) return false;
  const index = Array.prototype.indexOf.call(focusNode.childNodes, toggle);
  if (focusOffset <= index) return false;
  const before = toggle.previousSibling;
  if (before?.nodeType === Node.TEXT_NODE)
    selection.collapse(before, before.textContent?.length ?? 0);
  else selection.collapse(focusNode, index);
  return true;
};

/** Keeps the caret out of the way of the chevron while the editor has focus. */
export const watchCaretBeforeToggle = (view: EditorView) => {
  const check = () => {
    if (view.hasFocus()) caretBeforeToggle(view);
  };
  const root = view.root;
  root.addEventListener('selectionchange', check);
  return () => root.removeEventListener('selectionchange', check);
};
