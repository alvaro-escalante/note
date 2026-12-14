import { useCallback, useEffect, useRef, useState } from 'react';
import type { useRepository } from '../../data/hooks/use-repository.js';
import { useLocation } from 'react-router-dom';
import {
  emptyHistory,
  isOpenedByItself,
  leave,
  step,
  visit,
  type NoteHistory,
} from '../../features/notes/note-history.js';
import { useTravelShortcuts } from '../../features/notes/hooks/use-travel-shortcuts.js';
import type { HistoryColumn } from '../scope.js';

type Entry = { kind: 'note' | 'list'; id: string; column: HistoryColumn };

/**
 * Back and Forward between the notes and lists shown in this window, with
 * the app bar arrows, Cmd+[ / Cmd+] and a mouse's side buttons; see
 * note-history.ts. Each step hands `show` the item and the notes column as
 * it was (folder, Notes | Lists), so the item shows selected there. One
 * deleted since is skipped.
 */
export const useNoteHistory = ({
  noteId,
  listId,
  column,
  repo,
  show,
}: {
  noteId?: string;
  listId?: string;
  column: HistoryColumn;
  repo: ReturnType<typeof useRepository>;
  show: (entry: Entry) => void;
}) => {
  const [noteHistory, setNoteHistory] =
    useState<NoteHistory<HistoryColumn>>(emptyHistory);
  const noteHistoryRef = useRef(noteHistory);
  noteHistoryRef.current = noteHistory;
  const columnRef = useRef<HistoryColumn>(column);
  columnRef.current = column;
  const showRef = useRef(show);
  showRef.current = show;
  // A folder's first note, opened by itself, is not recorded; opening it
  // again on purpose (a click on it) records it.
  const byItself = isOpenedByItself(useLocation().state);
  useEffect(() => {
    const id = noteId ?? listId;
    if (!id) return;
    if (byItself) {
      setNoteHistory(leave);
      return;
    }
    const entry = {
      kind: noteId ? 'note' : 'list',
      id,
      column: columnRef.current,
    } as const;
    setNoteHistory((current) => visit(current, entry));
  }, [noteId, listId, byItself]);
  const travel = useCallback(
    (by: -1 | 1) => {
      void step(noteHistoryRef.current, by, ({ kind, id }) =>
        (kind === 'note'
          ? repo.note(id)
          : (repo.list?.(id).then(({ list }) => list) ??
            Promise.reject(new Error('No lists')))
        ).then(
          (item) => !item.deletedAt,
          () => false,
        ),
      ).then((next) => {
        if (!next) return;
        setNoteHistory(next.history);
        showRef.current(next.entry);
      });
    },
    [repo],
  );
  useTravelShortcuts(travel);
  return { noteHistory, travel };
};
