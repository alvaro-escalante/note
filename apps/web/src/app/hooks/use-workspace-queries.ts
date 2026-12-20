import { useQuery } from '@tanstack/react-query';
import { useRepository } from '../../data/hooks/use-repository.js';
import type { SyncRuntime } from '../../data/hooks/use-sync.js';
import type { Scope } from '../../features/sidebar/model.js';
import { filters } from '../scope.js';

/**
 * What the workspace reads: the column's notes, lists or search hits (50 a
 * page), and the open note with its backlinks and unsynced state.
 */
/** The folder whose lists a scope shows: none for unfiled, undefined for all. */
const listsFolder = (scope: Scope) => {
  if (scope.kind === 'allLists') return undefined;
  return scope.kind === 'folder' ? scope.id : null;
};
const listsScopeKey = (scope: Scope) => listsFolder(scope) ?? scope.kind;

export const useWorkspaceQueries = ({
  scope,
  q,
  searchPage,
  listsMode,
  noteId,
  provisionalId,
  runtime,
}: {
  scope: Scope;
  /** The search text. */
  q: string;
  searchPage: number;
  /** The column shows the folder's lists. */
  listsMode: boolean;
  noteId?: string;
  /** A new note still being saved: shown from memory, not read. */
  provisionalId?: string;
  runtime?: SyncRuntime;
}) => {
  const repo = useRepository();
  const notes = useQuery({
    queryKey: ['notes', scope],
    enabled: !q,
    queryFn: () => {
      // All Lists shows lists only.
      if (scope.kind === 'allLists') return [];
      return scope.kind === 'smart'
        ? repo.smartNotes(scope.id)
        : repo.notes({ ...filters(scope), sort: 'edited' });
    },
  });
  const listRows = useQuery({
    queryKey: ['lists', listsScopeKey(scope)],
    enabled: listsMode,
    queryFn: () => repo.lists!(listsFolder(scope)),
  });
  const deletedLists = useQuery({
    queryKey: ['lists', 'deleted'],
    enabled: !q && scope.kind === 'trash' && !!repo.deletedLists,
    queryFn: () => repo.deletedLists!(),
  });
  const hits = useQuery({
    queryKey: ['search', q, searchPage],
    enabled: !!q,
    queryFn: () => repo.search(q, searchPage * 50),
  });
  const selected = useQuery({
    queryKey: ['note', noteId],
    enabled: !!noteId && noteId !== provisionalId,
    queryFn: () => repo.note(noteId!),
  });
  const backlinks = useQuery({
    queryKey: ['backlinks', noteId],
    enabled: !!noteId && !!selected.data && !selected.data.deletedAt,
    queryFn: () => repo.backlinks(noteId!),
  });
  const pendingNote = useQuery({
    queryKey: ['note-pending', noteId],
    enabled: !!noteId && !!runtime,
    queryFn: () => runtime!.pendingNote(noteId!),
  });
  return {
    notes,
    listRows,
    deletedLists,
    hits,
    selected,
    backlinks,
    pendingNote,
  };
};
