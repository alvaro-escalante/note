import type { WorkspaceProps } from './use-workspace-state.js';
import { id as uuid } from '@note/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { type NoteSummary } from '../../data/repository.js';
import { usePanes } from '../panes.js';
import { useRepository } from '../../data/hooks/use-repository.js';
import { errorText } from '../../shared/errors.js';
import { useSaveOnLeave } from './use-save-on-leave.js';
import { useWorkspaceData } from './use-workspace-data.js';
import { useRememberView } from './use-remember-view.js';
import { useNoteHistory } from './use-note-history.js';
import { useNoteStore } from './use-note-store.js';
import { useActionRunner } from './use-action-runner.js';
import { useWorkspaceQueries } from './use-workspace-queries.js';
import { useColumnTab } from './use-column-tab.js';
import { useAttachmentsRoute } from './use-attachments-route.js';
import { settingsActions } from '../../features/settings/settings-actions.js';
import { useSyncedTheme } from '../../features/settings/hooks/use-synced-theme.js';
import { type Provisional } from '../../features/notes/hooks/use-note-creation.js';
import { useWhatsNewOnStartup } from './use-whats-new-on-startup.js';
import { useNoteEditLocks } from '../../features/notes/hooks/use-note-edit-locks.js';
import { columnTabKey, scopeExists, type Taxonomy } from '../scope.js';
import type { Scope } from '../../features/sidebar/model.js';
import { useWorkspaceView } from './use-workspace-view.js';

/** The workspace's view, data and stores, before its notes. */
export const useWorkspaceBase = ({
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
  const workspaceView = useWorkspaceView(account, noteId);
  const {
    viewKey,
    restored,
    saveView,
    scope,
    setScope,
    search,
    searchPage,
    closeMenu,
    openFirstIn,
    openNote,
    showScope,
    selectScope: pickScope,
  } = workspaceView;
  const rowsRef = useRef<NoteSummary[]>([]);
  /** New notes and lists made on this device, not yet given any content. */
  const fresh = useRef(new Set<string>());
  const actionRunner = useActionRunner();
  const {
    error: actionError,
    setError: setActionError,
    run,
    pending: busy,
  } = actionRunner;
  const { lockedNotes, toggleEditLock } = useNoteEditLocks(
    account,
    setActionError,
  );
  const [focusNote, setFocusNote] = useState<string>();
  const [provisional, setProvisional] = useState<Provisional>();
  const searchInput = useRef<HTMLInputElement>(null);
  const editorPane = useRef<HTMLElement>(null);
  const scrollPositions = useRef(new Map<string, number>());
  const noteStore = useNoteStore({ runtime, uploads });
  const { updateLists, drafts, flush } = noteStore;
  useEffect(() => {
    if (noteId) usePanes.getState().show('editor');
  }, [noteId]);
  useSaveOnLeave({ drafts, flush, saveView, noteId });
  const q = search.trim();
  const column = useColumnTab({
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
  const { columnTab, setColumnTab, listsMode, openList } = column;
  /** A view picked in the sidebar always opens on its notes, not Lists. */
  const selectScope = (next: Scope) => {
    if (columnTab === 'lists') {
      setColumnTab('notes');
      localStorage.setItem(columnTabKey, 'notes');
    }
    pickScope(next);
  };
  const { sections, folders, tags, smart, settings, spelling } =
    useWorkspaceData(repo);
  // 'import': only the Import section, from the Mac app's File menu.
  const [settingsOpen, setSettingsOpen] = useState<boolean | 'import'>(false);
  const [whatsNewOpen, setWhatsNewOpen] = useWhatsNewOnStartup();
  const workspaceQueries = useWorkspaceQueries({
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
  // Shows the note's folder (All Notes when it has none) in the column.
  const showNoteFolder = (note: { id: string; folderId?: string | null }) => {
    setColumnTab('notes');
    showScope(
      note.folderId ? { kind: 'folder', id: note.folderId } : { kind: 'all' },
      note.id,
    );
  };
  const attachmentsRoute = useAttachmentsRoute({
    shown: kind === 'attachments' && !!attachments,
    noteId,
    listId,
    openFirstIn,
    showInColumn: showNoteFolder,
    openNote,
  });
  // A note brought back from Recently Deleted: its folder shows in the
  // column and the note opens there.
  const showRestored = (note: { id: string; folderId?: string | null }) => {
    showNoteFolder(note);
    openNote(note.id);
  };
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
  const { saveSpelling, setMoveCheckedItems, setTheme } = settingsActions({
    repo,
    client,
    run,
    cached: settings.data?.data,
  });
  useSyncedTheme(settings.data?.data.theme);
  return {
    ...workspaceView,
    selectScope,
    ...actionRunner,
    ...noteStore,
    ...column,
    ...workspaceQueries,
    rawId,
    kind,
    noteId,
    listId,
    navigate,
    repo,
    client,
    panes,
    rowsRef,
    fresh,
    actionError,
    setActionError,
    busy,
    lockedNotes,
    toggleEditLock,
    focusNote,
    setFocusNote,
    provisional,
    setProvisional,
    searchInput,
    editorPane,
    scrollPositions,
    q,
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
    taxonomy,
    exists,
    attachmentsRoute,
    showRestored,
    noteHistory,
    travel,
    structuralChange,
    saveSpelling,
    setMoveCheckedItems,
    setTheme,
    runtime,
    attachments,
  };
};
