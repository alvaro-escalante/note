import { useQueryClient } from '@tanstack/react-query';
import { useRef, type RefObject } from 'react';
import type {
  BulkNoteOperation,
  Note,
  NoteSummary,
} from '../../../data/repository.js';
import { useRepository } from '../../../data/hooks/use-repository.js';
import type { Drafts } from '../../editor/drafts.js';
import { useNoteLock } from '../../lock/hooks/use-note-lock.js';
import { t } from '../../../shared/i18n/i18n.js';
import { applyBulk } from '../selection/bulk.js';
import { useNoteDeletion } from './use-note-deletion.js';
import { usePickedNotes } from '../selection/hooks/use-picked-notes.js';

/**
 * What can be done to notes from the column, the menus and the editor:
 * change one (after its edits are saved), change many at once, pick,
 * delete (asked first) and lock.
 */
export const useNoteOperations = ({
  run,
  drafts,
  settings,
  closeMenu,
  noteSaved,
  notesChanged,
  noteId,
  rows,
  activeNote,
  toggleEditLock,
}: {
  run: (operation: () => Promise<unknown>) => void;
  drafts: Drafts;
  /** The synced user settings (the lock password's verifier). */
  settings?: { noteLock?: unknown };
  closeMenu: () => void;
  noteSaved: (note: Note) => void;
  notesChanged: () => void;
  /** The note on screen. */
  noteId?: string;
  /** The notes column as shown. */
  rows: RefObject<NoteSummary[]>;
  activeNote: RefObject<Note | undefined>;
  /** Read only on this device; true when it turned on. */
  toggleEditLock: (id: string) => boolean;
}) => {
  const repo = useRepository();
  const client = useQueryClient();
  // Locked notes (lock/): one password, asked for in a dialog.
  const { lockPrompt, lockVerifier, lockNote, removeLock } = useNoteLock({
    repo,
    drafts,
    settings,
    closeMenu,
    noteSaved,
  });
  const mutateNote = (note: NoteSummary, operation: () => Promise<unknown>) =>
    run(async () => {
      await drafts.flush(note.id);
      if (drafts.get(note.id).pending)
        throw new Error(t('Save the pending edit before changing this note.'));
      await operation();
      void client.invalidateQueries({ queryKey: ['note', note.id] });
      notesChanged();
    });
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;
  const { picked, setPicked, pickedRef, pick, clearPicked } = usePickedNotes(
    rows,
    noteIdRef,
  );
  const bulkNotes = async (operations: BulkNoteOperation[]) => {
    await applyBulk(repo, operations);
    for (const { id } of operations)
      void client.invalidateQueries({ queryKey: ['note', id], exact: true });
    notesChanged();
  };
  const { deleteRequest, setDeleteRequest, requestDelete, requestDeleteRef } =
    useNoteDeletion({
      run,
      mutateNote,
      bulkNotes,
      drafts,
      setPicked,
      openId: noteIdRef,
      rows,
      activeNote,
      lockVerifier,
    });
  const toggleNoteLock = (id: string) => {
    if (toggleEditLock(id)) void drafts.flush(id);
  };
  return {
    lockPrompt,
    lockVerifier,
    lockNote,
    removeLock,
    mutateNote,
    picked,
    setPicked,
    pickedRef,
    pick,
    clearPicked,
    bulkNotes,
    deleteRequest,
    setDeleteRequest,
    requestDelete,
    requestDeleteRef,
    toggleNoteLock,
  };
};
