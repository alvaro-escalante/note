import type { Editor } from '@tiptap/core';
import { useSyncExternalStore } from 'react';

// The open note's editor, for controls outside it such as the workspace
// menu's Undo and Redo on phones, which have no keyboard shortcut.
let active: Editor | undefined;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function setActiveEditor(editor: Editor | undefined) {
  if (active === editor) return;
  active?.off('transaction', notify);
  active = editor;
  active?.on('transaction', notify);
  notify();
}

export function clearActiveEditor(editor: Editor) {
  if (active === editor) setActiveEditor(undefined);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Read only while the menu is open, so typing never runs these checks.
function snapshot() {
  if (!active || active.isDestroyed || !active.isEditable) return 'none';
  const can = active.can();
  return `${can.undo() ? 'u' : ''}${can.redo() ? 'r' : ''}`;
}

export function useEditorHistory(enabled: boolean) {
  const state = useSyncExternalStore(enabled ? subscribe : noop, () =>
    enabled ? snapshot() : 'none',
  );
  return {
    available: state !== 'none',
    canUndo: state.includes('u'),
    canRedo: state.includes('r'),
    undo: () => !!active?.chain().undo().run(),
    redo: () => !!active?.chain().redo().run(),
  };
}

function noop() {
  return () => {};
}
