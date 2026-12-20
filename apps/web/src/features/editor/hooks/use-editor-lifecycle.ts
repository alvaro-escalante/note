import { type Editor } from '@tiptap/react';
import { Selection } from '@tiptap/pm/state';
import { undoDepth } from '@tiptap/pm/history';
import { useEffect, useLayoutEffect } from 'react';
import { clearActiveEditor, setActiveEditor } from '../active-editor.js';
import {
  ATTACH_FILES_EVENT,
  takePendingFiles,
} from '../../attachments/drop-overlay.js';

/**
 * Ties the editor to the page: attaches dropped files, registers it for the
 * phone's Undo, follows read only, and focuses a new note.
 */
export const useEditorLifecycle = ({
  editor,
  editable,
  focusOnOpen,
}: {
  editor: Editor | null;
  editable: boolean;
  focusOnOpen?: boolean;
}) => {
  useEffect(() => {
    if (!editor) return;
    // Files dropped on the note land after its last line.
    const attach = (files: readonly File[]) => {
      if (files.length) editor.commands.addAttachments(files, { atEnd: true });
    };
    attach(takePendingFiles());
    const listener = (event: Event) =>
      attach((event as CustomEvent<File[]>).detail ?? []);
    window.addEventListener(ATTACH_FILES_EVENT, listener);
    return () => window.removeEventListener(ATTACH_FILES_EVENT, listener);
  }, [editor]);
  useEffect(() => {
    if (!editor) return;
    setActiveEditor(editor, undoDepth);
    return () => clearActiveEditor(editor);
  }, [editor]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.setEditable(editable, false);
    editor.view.dom.setAttribute('aria-readonly', String(!editable));
  }, [editor, editable]);
  useLayoutEffect(() => {
    if (!focusOnOpen || !editor || editor.isDestroyed) return;
    const { view } = editor;
    const selection = Selection.atStart(view.state.doc);
    if (!view.state.selection.eq(selection))
      view.dispatch(view.state.tr.setSelection(selection));
    view.focus();
  }, [editor, focusOnOpen]);
};
