import {
  useEffect,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import type { NoteSummary } from '../../../../data/repository.js';

/**
 * Keyboard shortcuts in the note list: Cmd+Backspace (or Cmd+Delete)
 * deletes the focused or picked notes, Esc clears the selection and Cmd+A
 * picks every note.
 */
export const useNoteListShortcuts = ({
  rowsRef,
  pickedRef,
  requestDeleteRef,
  noteId,
  clearPicked,
  setPicked,
}: {
  rowsRef: RefObject<NoteSummary[]>;
  pickedRef: RefObject<ReadonlySet<string>>;
  requestDeleteRef: RefObject<(notes: NoteSummary[]) => void>;
  noteId: string | undefined;
  clearPicked: () => void;
  setPicked: Dispatch<SetStateAction<ReadonlySet<string>>>;
}) => {
  // Cmd+Backspace (or Cmd+Delete) in the note list deletes the focused note.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        event.repeat ||
        (event.key !== 'Backspace' && event.key !== 'Delete')
      )
        return;
      const active = document.activeElement;
      if (!(active instanceof HTMLElement) || !active.closest('.note-list'))
        return;
      if (active.closest('input, textarea, [contenteditable="true"]')) return;
      const selection = pickedRef.current;
      if (selection.size) {
        const notes = rowsRef.current.filter(
          (row) => selection.has(row.id) && !row.deletedAt,
        );
        if (!notes.length) return;
        event.preventDefault();
        requestDeleteRef.current(notes);
        return;
      }
      const id =
        active.closest<HTMLElement>('[data-note-id]')?.dataset.noteId ?? noteId;
      const note = rowsRef.current.find((row) => row.id === id);
      if (!note || note.deletedAt) return;
      event.preventDefault();
      requestDeleteRef.current([note]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [noteId]);
  // Esc clears the selection; Cmd+A in the note list selects every note.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && pickedRef.current.size) {
        if (document.querySelector('dialog[open]')) return;
        clearPicked();
        return;
      }
      if (
        event.key.toLowerCase() !== 'a' ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey
      )
        return;
      const active = document.activeElement;
      if (
        !(active instanceof HTMLElement) ||
        !active.closest('.note-list') ||
        active.closest('input, textarea, [contenteditable="true"]')
      )
        return;
      event.preventDefault();
      setPicked(new Set(rowsRef.current.map(({ id }) => id)));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clearPicked]);
};
