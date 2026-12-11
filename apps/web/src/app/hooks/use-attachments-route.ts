import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import type { NoteSummary } from '../../data/repository.js';
import { useRepository } from '../../data/hooks/use-repository.js';
import { notePath } from '../../features/notes/new-note.js';
import type { Scope } from '../../features/sidebar/sidebar.js';
import { usePanes } from '../panes.js';

/**
 * The Attachments view at /app/attachments: opening it remembers what was on
 * screen, and Back (or the Attachments icon again) returns there.
 */
export const useAttachmentsRoute = ({
  shown,
  noteId,
  listId,
  openFirstIn,
  showInColumn,
  openNote,
}: {
  /** Attachments is on screen. */
  shown: boolean;
  noteId?: string;
  listId?: string;
  openFirstIn: RefObject<Scope | 'startup' | undefined>;
  /** Puts the notes column where the note is, so its card shows. */
  showInColumn: (note: NoteSummary) => void;
  openNote: (id: string) => void;
}) => {
  const repo = useRepository();
  const navigate = useNavigate();
  const notes = useQuery({
    queryKey: ['notes', 'attachment-view'],
    enabled: shown,
    queryFn: () => repo.notes(),
  });
  const titles = useMemo(
    () => new Map(notes.data?.map(({ id, title }) => [id, title] as const)),
    [notes.data],
  );
  const noteBody = useCallback(
    async (id: string) => (await repo.note(id)).body,
    [repo],
  );
  // The note open before Attachments, for its Back button.
  const back = useRef<
    | { path: string; pane: ReturnType<typeof usePanes.getState>['mobile'] }
    | undefined
  >(undefined);
  const open = () => {
    openFirstIn.current = undefined;
    const panes = usePanes.getState();
    let path = '/app';
    if (noteId) path = notePath(noteId);
    else if (listId) path = `/app/list/${listId}`;
    back.current = { path, pane: panes.mobile };
    navigate('/app/attachments');
    panes.show('editor');
  };
  // Back returns to the note, list or column shown before it opened.
  const close = () => {
    const previous = back.current;
    navigate(previous?.path ?? '/app');
    usePanes.getState().show(previous?.pane ?? 'list');
  };
  // Opening a note from Attachments moves the notes column to it.
  const openFromAttachments = (id: string) => {
    const listed = notes.data?.find((note) => note.id === id);
    void (listed ? Promise.resolve(listed) : repo.note(id)).then(
      (note) => {
        showInColumn(note);
        openNote(id);
      },
      () => openNote(id),
    );
  };
  return {
    open,
    close,
    view: {
      openNote: openFromAttachments,
      back: close,
      loading: notes.isPending,
      notes: titles,
      noteBody,
    },
  };
};
