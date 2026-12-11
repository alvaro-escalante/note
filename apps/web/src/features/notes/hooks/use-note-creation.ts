import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { Note, NoteSummary } from '../../../data/repository.js';
import { useRepository } from '../../../data/hooks/use-repository.js';
import type { SyncRuntime } from '../../../data/hooks/use-sync.js';
import { desktop } from '../../../platform/desktop.js';
import type { Drafts } from '../../editor/drafts.js';
import type { Scope } from '../../sidebar/sidebar.js';
import {
  emptyBody,
  newNoteFolder,
  provisionalNote,
  scopeForNewNote,
  type NewNote,
} from '../new-note.js';

/** A note shown at once while it is still being saved on this device. */
export type Provisional = {
  input: NewNote;
  note: Note;
  scope: Scope;
  failed?: boolean;
};

/**
 * New note: made in the view on screen (its folder, pinned in Pinned), shown
 * and opened at once while the save finishes, or in Lists, a new list.
 */
export const useNoteCreation = ({
  provisional,
  setProvisional,
  setFocusNote,
  scope,
  setScope,
  q,
  clearSearch,
  folders,
  drafts,
  runtime,
  blocked,
  fresh,
  listsMode,
  newList,
  openNote,
  notesChanged,
  onError,
  clearError,
}: {
  provisional?: Provisional;
  setProvisional: Dispatch<SetStateAction<Provisional | undefined>>;
  setFocusNote: (id: string) => void;
  scope: Scope;
  setScope: (scope: Scope) => void;
  /** The search text; a new note ends the search. */
  q: string;
  clearSearch: () => void;
  folders?: Parameters<typeof newNoteFolder>[1];
  drafts: Drafts;
  runtime?: SyncRuntime;
  /** Signed out without local storage: nowhere to save. */
  blocked: boolean;
  /** New notes and lists made on this device, not yet given any content. */
  fresh: Set<string>;
  /** The column shows lists: New makes a list. */
  listsMode: RefObject<boolean>;
  newList: () => void;
  openNote: (id: string) => void;
  notesChanged: () => void;
  onError: (error: unknown) => void;
  clearError: () => void;
}) => {
  const repo = useRepository();
  const client = useQueryClient();
  const create = useMutation({
    mutationFn: ({ input }: { input: NewNote; optimisticScope?: Scope }) =>
      repo.createNote(input),
    onSuccess: (note, { optimisticScope }) => {
      if (optimisticScope) {
        client.setQueryData(['note', note.id], note);
        client.setQueryData<NoteSummary[]>(
          ['notes', optimisticScope],
          (rows) =>
            rows?.some((row) => row.id === note.id)
              ? rows
              : [note, ...(rows ?? [])],
        );
        setProvisional((current) =>
          current?.note.id === note.id ? undefined : current,
        );
        notesChanged();
        return;
      }
      if (desktop) setFocusNote(note.id);
      client.setQueryData(['note', note.id], note);
      const next = scopeForNewNote(scope, q, note.folderId);
      if (next !== scope) {
        clearSearch();
        setScope(next);
      }
      notesChanged();
      openNote(note.id);
    },
    onError: (error, { input: { id } }) => {
      setProvisional((current) =>
        current?.note.id === id ? { ...current, failed: true } : current,
      );
      onError(error);
    },
  });
  const persistNewNote = (input: NewNote, optimisticScope: Scope) => {
    const pending = create.mutateAsync({ input, optimisticScope });
    drafts.trackCreation(input.id, pending);
  };
  const newNote = () => {
    if (listsMode.current) return newList();
    if (create.isPending || provisional || blocked) return;
    clearError();
    const input = {
      id: crypto.randomUUID(),
      body: emptyBody,
      editedAt: new Date().toISOString(),
      folderId: newNoteFolder(scope, folders),
      pinned: scope.kind === 'pinned',
    };
    fresh.add(input.id);
    if (!runtime) {
      create.mutate({ input });
      return;
    }
    const nextScope = scopeForNewNote(scope, q, input.folderId ?? null);
    const note = provisionalNote(input);
    clearSearch();
    setScope(nextScope);
    setFocusNote(note.id);
    setProvisional({ input, note, scope: nextScope });
    openNote(note.id);
    persistNewNote(input, nextScope);
  };
  return { create, persistNewNote, newNote };
};
