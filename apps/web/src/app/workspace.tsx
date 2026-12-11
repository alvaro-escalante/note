import { id as uuid } from '@note/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  type Note,
  type NoteSummary,
  type BulkNoteOperation,
} from '../data/repository.js';
import { type Drafts } from '../features/editor/drafts.js';
import { isLockedBody } from '../features/lock/crypto.js';
import { LockPasswordDialog } from '../features/lock/password-dialog.js';
import { usePanes } from './panes.js';
import { ResizableNoteList } from './resizable-note-list.js';
import { Sidebar, type Scope } from '../features/sidebar/sidebar.js';
import { lastViewKey, readLastView } from './last-view.js';
import { canGo } from '../features/notes/note-history.js';
import { SettingsDialog } from '../features/settings/settings-dialog.js';
import { NoteMenu, type NoteMenuTarget } from '../features/notes/note-menu.js';
import { ConfirmDeleteDialog } from '../features/notes/confirm-delete.js';
import { type SyncRuntime } from '../data/hooks/use-sync.js';
import { AttachmentService } from '../features/attachments/service.js';
import {
  DropOverlay,
  dispatchAttachFiles,
  queueFilesForNextNote,
} from '../features/attachments/drop-overlay.js';
import {
  MAX_UPLOAD_BYTES,
  oversizedFilesMessage,
} from '../features/attachments/storage.js';
import { desktop } from '../platform/desktop.js';
import { DesktopUpdateBanner } from '../platform/desktop-update.js';
import { AppBar } from './app-bar/app-bar.js';
import { WorkspaceNotices } from './workspace-notices.js';
import { EditorContent } from './editor-content.js';
import { NotesColumn } from './notes-column/notes-column.js';
import { WorkspaceMenu } from './app-bar/workspace-menu.js';
import { t } from '../shared/i18n/i18n.js';
import { useRepository } from '../data/hooks/use-repository.js';
import { useEditorHistory } from '../features/editor/hooks/use-editor-history.js';
import { useEditorUndo } from '../features/editor/hooks/use-editor-undo.js';
import { errorText, unauthorized } from '../shared/errors.js';
import { useSaveOnLeave } from './hooks/use-save-on-leave.js';
import { useWorkspaceData } from './hooks/use-workspace-data.js';
import { useRememberView } from './hooks/use-remember-view.js';
import { useNoteHistory } from './hooks/use-note-history.js';
import { useNoteStore } from './hooks/use-note-store.js';
import { useColumnRows } from './hooks/use-column-rows.js';
import { saveStatusOf } from '../features/editor/save-status.js';
import { useActionRunner } from './hooks/use-action-runner.js';
import { useWorkspaceQueries } from './hooks/use-workspace-queries.js';
import { useColumnTab } from './hooks/use-column-tab.js';
import { signOutDevice } from '../features/auth/sign-out.js';
import { useOpenFirstNote } from './hooks/use-open-first-note.js';
import { useAttachmentsRoute } from './hooks/use-attachments-route.js';
import { PickedNotesPanel } from '../features/notes/picked-notes-panel.js';
import { NoteMenuActions } from '../features/notes/note-menu-actions.js';
import { settingsActions } from '../features/settings/settings-actions.js';
import { importNotes } from '../features/import/import-notes.js';
import { useNoteDeletion } from '../features/notes/hooks/use-note-deletion.js';
import {
  useNoteCreation,
  type Provisional,
} from '../features/notes/hooks/use-note-creation.js';
import { useAppCommands } from './hooks/use-app-commands.js';
import { useDiscardBlank } from '../features/notes/hooks/use-discard-blank.js';
import { applyBulk } from '../features/notes/bulk.js';
import { useNoteLock } from '../features/lock/hooks/use-note-lock.js';
import { useWhatsNewOnStartup } from './hooks/use-whats-new-on-startup.js';
import { useNoteEditLocks } from '../features/notes/hooks/use-note-edit-locks.js';
import { usePickedNotes } from '../features/notes/hooks/use-picked-notes.js';
import { useNoteListShortcuts } from '../features/notes/hooks/use-note-list-shortcuts.js';
import { isPhoneLayout } from '../shared/layout.js';
import { NoteEditor, WhatsNewDialog } from './lazy-views.js';
import {
  columnTabKey,
  sameScope,
  scopeExists,
  type Taxonomy,
} from './scope.js';
import { notePath } from '../features/notes/new-note.js';

export const Workspace = ({
  account,
  runtime,
  uploads,
  attachments,
}: {
  account: string;
  runtime?: SyncRuntime;
  uploads?: (signal: AbortSignal) => Promise<void>;
  attachments?: AttachmentService;
}) => {
  const { noteId: rawId, kind } = useParams();
  const noteId = kind === 'note' ? uuid.safeParse(rawId).data : undefined;
  const listId = kind === 'list' ? uuid.safeParse(rawId).data : undefined;
  const navigate = useNavigate();
  const repo = useRepository();
  const client = useQueryClient();
  const panes = usePanes();
  const viewKey = lastViewKey(account);
  // Startup goes back to the note this device last showed, in its view.
  const [restored] = useState(() => readLastView(viewKey));
  // Saves where this device is now; set once the view is known (below).
  const saveView = useRef(() => {});
  const [scope, setScope] = useState<Scope>(
    () => restored?.scope ?? { kind: 'all' },
  );
  const [search, setSearch] = useState('');
  const [searchPage, setSearchPage] = useState(0);
  const [menu, setMenu] = useState<NoteMenuTarget>();
  const closeMenu = useCallback(() => setMenu(undefined), []);
  // The view whose first note should open once its list loads: "startup", a
  // scope picked in the sidebar, or nothing.
  const openFirstIn = useRef<Scope | 'startup' | undefined>('startup');
  const openNote = useCallback(
    (id: string) => {
      openFirstIn.current = undefined;
      setMenu(undefined);
      navigate(notePath(id));
      usePanes.getState().show('editor');
    },
    [navigate],
  );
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
  // Undo and Redo in the workspace menu, for phones without a keyboard.
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const history = useEditorHistory(
    workspaceMenuOpen && panes.mobile === 'editor',
  );
  // The Undo button left of the "..." on the phone editor screen.
  const phoneUndo = useEditorUndo(
    panes.mobile === 'editor' && isPhoneLayout() && kind === 'note',
  );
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
  // A note to scroll to in the notes column (opened from Attachments).
  const [reveal, setReveal] = useState<string>();
  useEffect(() => {
    if (reveal && noteId && noteId !== reveal) setReveal(undefined);
  }, [noteId, reveal]);
  const attachmentsRoute = useAttachmentsRoute({
    shown: kind === 'attachments' && !!attachments,
    noteId,
    listId,
    openFirstIn,
    // Shows the note's folder (All Notes when it has none) in the column.
    showInColumn: (note) => {
      setSearch('');
      setSearchPage(0);
      setColumnTab('notes');
      setScope(
        note.folderId ? { kind: 'folder', id: note.folderId } : { kind: 'all' },
      );
      setReveal(note.id);
    },
    openNote,
  });
  const { noteHistory, travel } = useNoteHistory({
    noteId,
    listId,
    column: { scope, tab: columnTab },
    repo,
    show: ({ kind, id, column }) => {
      setSearch('');
      setSearchPage(0);
      setScope((current) =>
        sameScope(current, column.scope) ? current : column.scope,
      );
      setColumnTab(column.tab);
      localStorage.setItem(columnTabKey, column.tab);
      if (kind === 'note') {
        setReveal(id);
        openNote(id);
      } else openList(id);
    },
  });
  const selectScope = (next: Scope) => {
    setScope(next);
    setSearch('');
    setSearchPage(0);
    setMenu(undefined);
    navigate('/app');
    panes.show('list');
    openFirstIn.current = next;
  };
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
  // Locked notes (lock/): one password, asked for in a dialog.
  const { lockPrompt, lockVerifier, lockNote, removeLock } = useNoteLock({
    repo,
    drafts,
    settings: settings.data?.data,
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
      updateLists();
    });
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;
  const { picked, setPicked, pickedRef, pick, clearPicked } = usePickedNotes(
    rowsRef,
    noteIdRef,
  );
  const bulkNotes = async (operations: BulkNoteOperation[]) => {
    await applyBulk(repo, operations);
    for (const { id } of operations)
      void client.invalidateQueries({ queryKey: ['note', id], exact: true });
    updateLists();
  };
  const { deleteRequest, setDeleteRequest, requestDelete, requestDeleteRef } =
    useNoteDeletion({
      run,
      mutateNote,
      bulkNotes,
      drafts,
      setPicked,
      openId: noteIdRef,
      rows: rowsRef,
      activeNote: activeNoteRef,
      lockVerifier,
    });
  const toggleNoteLock = (id: string) => {
    if (toggleEditLock(id)) void drafts.flush(id);
  };
  const noteActions = (note: NoteSummary) => (
    <NoteMenuActions
      note={note}
      folders={folders.data ?? []}
      tags={tags.data ?? []}
      disabled={busy}
      locked={lockedNotes.has(note.id)}
      toggleLock={() => toggleNoteLock(note.id)}
      encrypted={
        note.locked === true ||
        (activeNoteRef.current?.id === note.id &&
          isLockedBody(activeNoteRef.current.body))
      }
      run={run}
      mutateNote={mutateNote}
      lockNote={lockNote}
      removeLock={removeLock}
      closeMenu={closeMenu}
      newNote={newNote}
      requestDelete={requestDelete}
    />
  );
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
  const selectionPanel =
    pickedNotes.length >= 2 || (pickedNotes.length && isPhoneLayout()) ? (
      <PickedNotesPanel
        notes={pickedNotes}
        trash={scope.kind === 'trash'}
        folders={folders.data ?? []}
        disabled={busy}
        clear={clearPicked}
        run={run}
        bulkNotes={bulkNotes}
        requestDelete={requestDelete}
      />
    ) : undefined;
  const renderEditor = (note: Note, noteDrafts: Drafts) => (
    <NoteEditor
      note={note}
      drafts={noteDrafts}
      sortTasks={settings.data?.data.moveCheckedItems === true}
      spelling={spelling}
      onSpellingChange={saveSpelling}
      openNote={openNote}
      attachments={attachments}
      focusOnOpen={focusNote === note.id}
      saveStatus={saveStatus}
      syncMessage={sync.status === 'error' ? sync.message : undefined}
      backlinks={backlinks.data}
      retry={() => void flush()}
      scrollPositions={scrollPositions.current}
      locked={lockedNotes.has(note.id)}
      menuOpen={menu?.id === note.id && menu.source === 'editor'}
      onNoteActions={
        isProvisional
          ? undefined
          : (anchor) =>
              setMenu(
                menu?.anchor === anchor
                  ? undefined
                  : { id: note.id, anchor, source: 'editor' },
              )
      }
    />
  );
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
  return (
    <div className="workspace" data-mobile={panes.mobile}>
      <AppBar
        panes={panes}
        kind={kind}
        canBack={canGo(noteHistory, -1)}
        canForward={canGo(noteHistory, 1)}
        travel={travel}
        attachments={
          attachments && {
            open: kind === 'attachments',
            toggle:
              kind === 'attachments'
                ? attachmentsRoute.close
                : attachmentsRoute.open,
          }
        }
        menu={
          <WorkspaceMenu
            phoneUndo={phoneUndo}
            history={history}
            onOpenChange={setWorkspaceMenuOpen}
            sync={
              engine && {
                now: () => void flush(),
                disabled: sync.status === 'syncing' || sync.status === 'auth',
              }
            }
            openSettings={() => setSettingsOpen(true)}
            signOut={signOut}
            signingOut={busy}
          />
        }
        searchInput={searchInput}
        search={search}
        changeSearch={(value) => {
          setSearch(value);
          setSearchPage(0);
        }}
      />
      {desktop && <DesktopUpdateBanner drafts={drafts} />}
      {settingsOpen && (
        <SettingsDialog
          only={settingsOpen === 'import' ? 'import' : undefined}
          spelling={spelling}
          onSpellingChange={saveSpelling}
          moveCheckedItems={settings.data?.data.moveCheckedItems === true}
          moveCheckedItemsDisabled={!settings.data || busy}
          onMoveCheckedItemsChange={setMoveCheckedItems}
          onImport={async (files) => {
            const result = await importNotes(files, {
              repo,
              attachments,
              folderId: scope.kind === 'folder' ? scope.id : null,
            });
            updateLists();
            return result;
          }}
          onWhatsNew={() => {
            setSettingsOpen(false);
            setWhatsNewOpen(true);
          }}
          close={() => setSettingsOpen(false)}
        />
      )}
      {whatsNewOpen && (
        <Suspense fallback={null}>
          <WhatsNewDialog close={() => setWhatsNewOpen(false)} />
        </Suspense>
      )}
      <WorkspaceNotices
        initialSync={
          engine && sync.initial && sync.status === 'syncing' ? sync : undefined
        }
        storageWarning={storageWarning}
        needsLogin={needsLogin}
        onLogin={() => {
          setExpired(false);
          setActionError('');
          void client.invalidateQueries();
          drafts.retry();
          engine?.retry();
        }}
        actionError={actionError}
        dismissError={() => setActionError('')}
        retryNote={
          provisional?.failed
            ? {
                pending: create.isPending,
                retry: () =>
                  persistNewNote(provisional.input, provisional.scope),
              }
            : undefined
        }
        taxonomyError={taxonomyError}
      />
      <div className="panes" data-mobile={panes.mobile}>
        <aside
          className="pane sidebar"
          data-hidden={!panes.sidebar}
          aria-label={t('Folders and views')}
        >
          <Sidebar
            scope={scope}
            select={selectScope}
            sections={sections.data ?? []}
            folders={folders.data ?? []}
            tags={tags.data ?? []}
            smartFolders={smart.data ?? []}
            collapsed={panes.collapsed}
            activeCount={!q && notes.isSuccess ? rows.length : undefined}
            toggleSection={panes.toggleSection}
            changed={structuralChange}
          />
        </aside>
        <ResizableNoteList hidden={!panes.list} editorRef={editorPane}>
          <NotesColumn
            scope={scope}
            q={q}
            taxonomy={taxonomy}
            page={searchPage}
            setPage={setSearchPage}
            tab={
              listsTab
                ? { value: columnTab, change: changeColumnTab }
                : undefined
            }
            listsMode={listsMode}
            notes={notes}
            hits={hits}
            lists={listRows}
            deletedLists={deletedLists}
            rows={rows}
            groups={listGroups}
            shownLists={shownLists}
            listId={listId}
            openList={openList}
            create={newNote}
            createDisabled={
              !listsMode &&
              (create.isPending || !!provisional || (!runtime && needsLogin))
            }
            row={{
              selected: noteId,
              menu: menu?.source === 'list' ? menu.id : undefined,
              openNote,
              setMenu,
              lockedNotes,
              attachments,
              pills,
              picked,
              selecting: picked.size > 0 && isPhoneLayout(),
              pick,
              reveal,
            }}
            canReorder={canReorder}
            run={run}
            bulkNotes={bulkNotes}
            listsChanged={listChanged}
            confirm={setDeleteRequest}
          />
        </ResizableNoteList>
        <main ref={editorPane} className="pane editor-pane" aria-label="Editor">
          <EditorContent
            panel={
              selectionPanel && !isPhoneLayout() ? selectionPanel : undefined
            }
            list={
              kind === 'list' && listId
                ? {
                    id: listId,
                    focusTitle: newListId === listId,
                    onError: (error) => setActionError(errorText(error)),
                  }
                : undefined
            }
            attachments={
              kind === 'attachments' && attachments
                ? { service: attachments, ...attachmentsRoute.view }
                : undefined
            }
            invalidLink={!!rawId && !noteId}
            error={selected.isError ? selected.error : undefined}
            note={activeNote}
            loading={!!noteId}
            lock={{
              // A new folder, tag or section, or (on a phone) going back to
              // the list, remounts it: that locks the note again.
              key: `${JSON.stringify(scope)}:${
                isPhoneLayout() && panes.mobile !== 'editor' ? 'away' : 'open'
              }`,
              verifier: lockVerifier,
              repository: repo,
              onSaved: noteSaved,
            }}
            drafts={drafts}
            renderEditor={renderEditor}
          />
          <DropOverlay
            title={
              activeNote ? activeNote.title || t('Untitled note') : undefined
            }
            onFiles={(files) => {
              const message = oversizedFilesMessage(files);
              const allowed = message
                ? files.filter((file) => file.size <= MAX_UPLOAD_BYTES)
                : files;
              if (message) setActionError(message);
              if (!allowed.length) return;
              if (activeNote) dispatchAttachFiles(allowed);
              else {
                queueFilesForNextNote(allowed);
                newNote();
              }
            }}
          />
        </main>
        {selectionPanel && isPhoneLayout() && (
          <div className="selection-bar">{selectionPanel}</div>
        )}
        {lockPrompt && <LockPasswordDialog prompt={lockPrompt} />}
        {deleteRequest && (
          <ConfirmDeleteDialog
            request={deleteRequest}
            close={() => setDeleteRequest(undefined)}
          />
        )}
        {menu && menuNote && (
          <NoteMenu
            key={menu.id}
            target={menu}
            label={t('Actions for {name}', {
              name: menuNote.title || t('Untitled note'),
            })}
            close={closeMenu}
          >
            {noteActions(menuNote)}
          </NoteMenu>
        )}
      </div>
    </div>
  );
};
