import { useWorkspaceBase } from './use-workspace-base.js';
import { useEffect, useRef } from 'react';
import { type Note } from '../../data/repository.js';
import { desktop } from '../../platform/desktop.js';
import { errorText, unauthorized } from '../../shared/errors.js';
import { useColumnRows } from './use-column-rows.js';
import { useNoteOperations } from '../../features/notes/hooks/use-note-operations.js';
import { saveStatusOf } from '../../features/editor/footer/save-status.js';
import { signOutDevice } from '../../features/auth/sign-out.js';
import { useOpenFirstNote } from './use-open-first-note.js';
import { useNoteCreation } from '../../features/notes/hooks/use-note-creation.js';
import { lockSession } from '../../features/lock/session.js';
import { useAppCommands } from './use-app-commands.js';
import { useDiscardBlank } from '../../features/notes/hooks/use-discard-blank.js';
import { useNoteListShortcuts } from '../../features/notes/list/hooks/use-note-list-shortcuts.js';
import { isPhoneLayout } from '../../shared/layout.js';

type WorkspaceBase = ReturnType<typeof useWorkspaceBase>;

/** The workspace's notes: creating, picking, menus and what is open. */
export const useWorkspaceNotes = ({
  client,
  closeMenu,
  drafts,
  exists,
  expired,
  fail,
  folders,
  fresh,
  hits,
  kind,
  listChanged,
  listId,
  listRows,
  listsModeRef,
  menu,
  navigate,
  newList,
  noteId,
  noteSaved,
  notes,
  openFirstIn,
  openList,
  openNote,
  pendingNote,
  provisional,
  q,
  rawId,
  repo,
  restored,
  rowsRef,
  run,
  runtime,
  scope,
  searchInput,
  sections,
  selected,
  setActionError,
  setFocusNote,
  setProvisional,
  setScope,
  setSearch,
  setSettingsOpen,
  setWhatsNewOpen,
  settings,
  smart,
  sync,
  tags,
  toggleEditLock,
  updateLists,
}: WorkspaceBase) => {
  const needsLogin =
    sync.status === 'auth' ||
    expired ||
    [
      sections.error,
      folders.error,
      tags.error,
      smart.error,
      settings.error,
      notes.error,
      hits.error,
      selected.error,
    ].some(unauthorized);
  const { create, persistNewNote, newNote } = useNoteCreation({
    provisional,
    setProvisional,
    setFocusNote,
    scope,
    setScope,
    q,
    clearSearch: () => setSearch(''),
    folders: folders.data,
    drafts,
    runtime,
    blocked: !runtime && needsLogin,
    fresh: fresh.current,
    listsMode: listsModeRef,
    newList,
    openNote,
    notesChanged: updateLists,
    onError: fail,
    clearError: () => setActionError(''),
  });
  const newNoteRef = useRef(newNote);
  newNoteRef.current = newNote;
  useDiscardBlank({
    shownId: noteId ?? listId,
    isList: kind === 'list',
    fresh: fresh.current,
    repo,
    drafts,
    listChanged,
    notesChanged: updateLists,
  });
  const lockOpenNoteRef = useRef(() => {});
  useAppCommands({
    newNote: newNoteRef,
    lockOpenNote: lockOpenNoteRef,
    searchInput,
    onError: (error) => setActionError(errorText(error)),
    openSettings: setSettingsOpen,
    openWhatsNew: () => setWhatsNewOpen(true),
  });
  useEffect(() => {
    desktop?.syncStatus(sync.status);
  }, [sync.status]);
  const activeNoteRef = useRef<Note | undefined>(undefined);
  const noteOperations = useNoteOperations({
    run,
    drafts,
    settings: settings.data?.data,
    closeMenu,
    noteSaved,
    notesChanged: updateLists,
    noteId,
    rows: rowsRef,
    activeNote: activeNoteRef,
    toggleEditLock,
  });
  const { picked, setPicked, pickedRef, clearPicked, requestDeleteRef } =
    noteOperations;
  // Cmd/Ctrl+L: locks the open note, or locks it again while its text shows.
  lockOpenNoteRef.current = () => {
    const open = activeNoteRef.current;
    if (!open || open.deletedAt) return;
    if (lockSession.shown() === open.id) lockSession.relock();
    else run(() => noteOperations.lockNote(open.id));
  };
  const columnRows = useColumnRows({
    q,
    scope,
    hits: hits.data,
    notes: notes.data,
    provisional,
    lists: listRows.data,
    folders: folders.data,
    tags: tags.data,
  });
  const { rows, groups: listGroups } = columnRows;
  useOpenFirstNote({
    openFirstIn,
    kind,
    rawId,
    q,
    scope,
    exists,
    notes: notes.data,
    rows,
    rememberedId: restored?.noteId,
    listsMode: listsModeRef,
    newNote: newNoteRef,
    lists: listRows.data,
    openList,
  });
  rowsRef.current = rows;
  useNoteListShortcuts({
    rowsRef,
    pickedRef,
    requestDeleteRef,
    noteId,
    clearPicked,
    setPicked,
  });
  // A new folder, tag, section or search starts a new selection.
  useEffect(() => clearPicked(), [scope, q, clearPicked]);
  const taxonomyError =
    sections.error ??
    folders.error ??
    tags.error ??
    smart.error ??
    settings.error;
  const isProvisional = !!provisional && provisional.note.id === noteId;
  const activeNote = isProvisional ? provisional.note : selected.data;
  activeNoteRef.current = activeNote;
  const pickedNotes = rows.filter((note) => picked.has(note.id));
  const canReorder =
    !q &&
    scope.kind !== 'trash' &&
    !provisional &&
    !(picked.size > 0 && isPhoneLayout());
  const showSelection =
    pickedNotes.length >= 2 || (pickedNotes.length > 0 && isPhoneLayout());
  const menuNote =
    menu && selected.data?.id === menu.id
      ? selected.data
      : rows.find((note) => note.id === menu?.id);
  const saveStatus = saveStatusOf(sync, noteId, pendingNote.data);

  const signOut = () =>
    run(async () => {
      if (await signOutDevice({ repo, client, drafts, runtime }))
        navigate('/app', { replace: true });
    });
  return {
    ...noteOperations,
    ...columnRows,
    needsLogin,
    create,
    persistNewNote,
    newNote,
    activeNoteRef,
    listGroups,
    taxonomyError,
    isProvisional,
    activeNote,
    pickedNotes,
    canReorder,
    menuNote,
    saveStatus,
    signOut,
    showSelection,
  };
};
