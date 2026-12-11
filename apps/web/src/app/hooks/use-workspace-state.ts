import { id as uuid } from '@note/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { type Note, type NoteSummary } from '../../data/repository.js';
import { usePanes } from '../panes.js';
import { type SyncRuntime } from '../../data/hooks/use-sync.js';
import { AttachmentService } from '../../features/attachments/service.js';
import { desktop } from '../../platform/desktop.js';
import { useRepository } from '../../data/hooks/use-repository.js';
import { errorText, unauthorized } from '../../shared/errors.js';
import { useSaveOnLeave } from '../hooks/use-save-on-leave.js';
import { useWorkspaceData } from '../hooks/use-workspace-data.js';
import { useRememberView } from '../hooks/use-remember-view.js';
import { useNoteHistory } from '../hooks/use-note-history.js';
import { useNoteStore } from '../hooks/use-note-store.js';
import { useColumnRows } from '../hooks/use-column-rows.js';
import { useNoteOperations } from '../../features/notes/hooks/use-note-operations.js';
import { saveStatusOf } from '../../features/editor/save-status.js';
import { useActionRunner } from '../hooks/use-action-runner.js';
import { useWorkspaceQueries } from '../hooks/use-workspace-queries.js';
import { useColumnTab } from '../hooks/use-column-tab.js';
import { signOutDevice } from '../../features/auth/sign-out.js';
import { useOpenFirstNote } from '../hooks/use-open-first-note.js';
import { useAttachmentsRoute } from '../hooks/use-attachments-route.js';
import { settingsActions } from '../../features/settings/settings-actions.js';
import {
  useNoteCreation,
  type Provisional,
} from '../../features/notes/hooks/use-note-creation.js';
import { useAppCommands } from '../hooks/use-app-commands.js';
import { useDiscardBlank } from '../../features/notes/hooks/use-discard-blank.js';
import { useWhatsNewOnStartup } from '../hooks/use-whats-new-on-startup.js';
import { useNoteEditLocks } from '../../features/notes/hooks/use-note-edit-locks.js';
import { useNoteListShortcuts } from '../../features/notes/hooks/use-note-list-shortcuts.js';
import { isPhoneLayout } from '../../shared/layout.js';
import { columnTabKey, scopeExists, type Taxonomy } from '../scope.js';
import { useWorkspaceView } from '../hooks/use-workspace-view.js';

export type WorkspaceProps = {
  account: string;
  runtime?: SyncRuntime;
  uploads?: (signal: AbortSignal) => Promise<void>;
  attachments?: AttachmentService;
};

/** Everything the workspace shows and does, for the panes to read. */
export const useWorkspaceState = ({
  account,
  runtime,
  uploads,
  attachments,
}: WorkspaceProps) => {
  const { noteId: rawId, kind } = useParams();
  const noteId = kind === 'note' ? uuid.safeParse(rawId).data : undefined;
  const listId = kind === 'list' ? uuid.safeParse(rawId).data : undefined;
  const navigate = useNavigate();
  const repo = useRepository();
  const client = useQueryClient();
  const panes = usePanes();
  const {
    viewKey,
    restored,
    saveView,
    scope,
    setScope,
    search,
    setSearch,
    changeSearch,
    searchPage,
    setSearchPage,
    menu,
    setMenu,
    closeMenu,
    openFirstIn,
    openNote,
    reveal,
    showScope,
    selectScope,
  } = useWorkspaceView(account, noteId);
  const rowsRef = useRef<NoteSummary[]>([]);
  /** New notes and lists made on this device, not yet given any content. */
  const fresh = useRef(new Set<string>());
  const {
    error: actionError,
    setError: setActionError,
    expired,
    setExpired,
    fail,
    run,
    pending: busy,
  } = useActionRunner();
  const { lockedNotes, toggleEditLock } = useNoteEditLocks(
    account,
    setActionError,
  );
  const [focusNote, setFocusNote] = useState<string>();
  const [provisional, setProvisional] = useState<Provisional>();
  const searchInput = useRef<HTMLInputElement>(null);
  const editorPane = useRef<HTMLElement>(null);
  const scrollPositions = useRef(new Map<string, number>());
  const {
    updateLists,
    noteSaved,
    drafts,
    engine,
    sync,
    storageWarning,
    flush,
  } = useNoteStore({ runtime, uploads });
  useEffect(() => {
    if (noteId) usePanes.getState().show('editor');
  }, [noteId]);
  useSaveOnLeave({ drafts, flush, saveView, noteId });
  const q = search.trim();
  const {
    columnTab,
    setColumnTab,
    changeColumnTab,
    listsTab,
    listsMode,
    listsModeRef,
    newListId,
    openList,
    listChanged,
    newList,
  } = useColumnTab({
    scope,
    q,
    kind,
    fresh: fresh.current,
    openFirstIn,
    closeMenu,
    openNote,
    rows: rowsRef,
    onError: (error) => setActionError(errorText(error)),
    clearError: () => setActionError(''),
  });
  const { sections, folders, tags, smart, settings, spelling } =
    useWorkspaceData(repo);
  // 'import': only the Import section, from the Mac app's File menu.
  const [settingsOpen, setSettingsOpen] = useState<boolean | 'import'>(false);
  const [whatsNewOpen, setWhatsNewOpen] = useWhatsNewOnStartup();
  const {
    notes,
    listRows,
    deletedLists,
    hits,
    selected,
    backlinks,
    pendingNote,
  } = useWorkspaceQueries({
    scope,
    q,
    searchPage,
    listsMode,
    noteId,
    provisionalId: provisional?.note.id,
    runtime,
  });
  const taxonomy: Taxonomy = {
    sections: sections.data,
    folders: folders.data,
    tags: tags.data,
    smart: smart.data,
  };
  // A restored folder, tag, section or smart folder may be gone by now.
  const exists = scopeExists(scope, taxonomy);
  useEffect(() => {
    if (exists === false) setScope({ kind: 'all' });
  }, [exists]);
  useRememberView({
    viewKey,
    scope,
    noteId,
    scopeExists: exists,
    restored,
    saveView,
  });
  const attachmentsRoute = useAttachmentsRoute({
    shown: kind === 'attachments' && !!attachments,
    noteId,
    listId,
    openFirstIn,
    // Shows the note's folder (All Notes when it has none) in the column.
    showInColumn: (note) => {
      setColumnTab('notes');
      showScope(
        note.folderId ? { kind: 'folder', id: note.folderId } : { kind: 'all' },
        note.id,
      );
    },
    openNote,
  });
  const { noteHistory, travel } = useNoteHistory({
    noteId,
    listId,
    column: { scope, tab: columnTab },
    repo,
    show: ({ kind, id, column }) => {
      showScope(column.scope, kind === 'note' ? id : undefined);
      setColumnTab(column.tab);
      localStorage.setItem(columnTabKey, column.tab);
      if (kind === 'note') openNote(id);
      else openList(id);
    },
  });
  const structuralChange = () => {
    for (const key of ['sections', 'folders', 'tags', 'smart-folders', 'note'])
      void client.invalidateQueries({ queryKey: [key] });
    updateLists();
  };
  const { saveSpelling, setMoveCheckedItems } = settingsActions({
    repo,
    client,
    run,
    cached: settings.data?.data,
  });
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
  useAppCommands({
    newNote: newNoteRef,
    searchInput,
    onError: (error) => setActionError(errorText(error)),
    openSettings: setSettingsOpen,
    openWhatsNew: () => setWhatsNewOpen(true),
  });
  useEffect(() => {
    desktop?.syncStatus(sync.status);
  }, [sync.status]);
  const activeNoteRef = useRef<Note | undefined>(undefined);
  const {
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
  } = useNoteOperations({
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
  const {
    rows,
    groups: listGroups,
    shownLists,
    pills,
  } = useColumnRows({
    q,
    scope,
    hits: hits.data,
    notes: notes.data,
    provisional,
    lists: listRows.data,
    folders: folders.data,
    tags: tags.data,
  });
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
    rawId,
    kind,
    noteId,
    listId,
    repo,
    client,
    panes,
    scope,
    search,
    changeSearch,
    searchPage,
    setSearchPage,
    menu,
    setMenu,
    closeMenu,
    openNote,
    reveal,
    selectScope,
    actionError,
    setActionError,
    setExpired,
    run,
    busy,
    lockedNotes,
    focusNote,
    provisional,
    searchInput,
    editorPane,
    scrollPositions,
    updateLists,
    noteSaved,
    drafts,
    engine,
    sync,
    storageWarning,
    flush,
    q,
    columnTab,
    changeColumnTab,
    listsTab,
    listsMode,
    newListId,
    openList,
    listChanged,
    sections,
    folders,
    tags,
    smart,
    settings,
    spelling,
    settingsOpen,
    setSettingsOpen,
    whatsNewOpen,
    setWhatsNewOpen,
    notes,
    listRows,
    deletedLists,
    hits,
    selected,
    backlinks,
    taxonomy,
    attachmentsRoute,
    noteHistory,
    travel,
    structuralChange,
    saveSpelling,
    setMoveCheckedItems,
    needsLogin,
    create,
    persistNewNote,
    newNote,
    activeNoteRef,
    lockPrompt,
    lockVerifier,
    lockNote,
    removeLock,
    mutateNote,
    picked,
    pick,
    clearPicked,
    bulkNotes,
    deleteRequest,
    setDeleteRequest,
    requestDelete,
    toggleNoteLock,
    rows,
    listGroups,
    shownLists,
    pills,
    taxonomyError,
    isProvisional,
    activeNote,
    pickedNotes,
    canReorder,
    menuNote,
    saveStatus,
    signOut,
    showSelection,
    attachments,
    runtime,
  };
};
