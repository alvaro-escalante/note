import type { Editor } from '@tiptap/core';
import type { EditorState } from '@tiptap/pm/state';

// The open note's editor, for controls outside it such as the workspace
// menu's Undo and Redo on phones, which have no keyboard shortcut.
let active: Editor | undefined;
// How many steps Undo can take back, given by the editor's own module so
// this one (on the startup path) doesn't load the editor's history code.
let undoDepth: ((state: EditorState) => number) | undefined;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export const setActiveEditor = (
  editor: Editor | undefined,
  depth?: (state: EditorState) => number,
) => {
  if (active === editor) return;
  active?.off('transaction', notify);
  active = editor;
  undoDepth = editor ? depth : undefined;
  active?.on('transaction', notify);
  notify();
};

export const clearActiveEditor = (editor: Editor) => {
  if (active === editor) setActiveEditor(undefined);
};

export const subscribeActiveEditor = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// Read only while the menu is open, so typing never runs these checks.
export const historySnapshot = () => {
  if (!active || active.isDestroyed || !active.isEditable) return 'none';
  const can = active.can();
  return `${can.undo() ? 'u' : ''}${can.redo() ? 'r' : ''}`;
};

// The phone app bar's Undo button. Only on the phone editor screen, and
// cheap: the history's step count, no trial run of the command per keystroke.
export const undoSnapshot = () => {
  if (!active || active.isDestroyed || !active.isEditable) return 'none';
  return (undoDepth?.(active.state) ?? 1) > 0 ? 'u' : '';
};

export const undoActiveEditor = () => !!active?.chain().undo().run();
export const redoActiveEditor = () => !!active?.chain().redo().run();
export const undoEditableActiveEditor = () =>
  !!active?.isEditable && active.chain().undo().run();
