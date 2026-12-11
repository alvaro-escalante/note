import { type NoteSummary } from '../data/repository.js';
import { isLockedBody } from '../features/lock/crypto.js';
import { ResizableNoteList } from './resizable-note-list.js';
import { Sidebar } from '../features/sidebar/sidebar.js';
import { canGo } from '../features/notes/note-history.js';
import { desktop } from '../platform/desktop.js';
import { DesktopUpdateBanner } from '../platform/desktop-update.js';
import { AppBar } from './app-bar/app-bar.js';
import { WorkspaceNotices } from './workspace-notices.js';
import { EditorPane } from './editor-pane.js';
import { NotesColumn } from './notes-column/notes-column.js';
import { WorkspaceMenu } from './app-bar/workspace-menu.js';
import { t } from '../shared/i18n/i18n.js';
import { errorText } from '../shared/errors.js';
import { PickedNotesPanel } from '../features/notes/picked-notes-panel.js';
import { NoteMenuActions } from '../features/notes/note-menu-actions.js';
import { importNotes } from '../features/import/import-notes.js';
import { isPhoneLayout } from '../shared/layout.js';
import { NoteDialogs, WorkspaceDialogs } from './workspace-dialogs.js';
import {
  useWorkspaceState,
  type WorkspaceProps,
} from './hooks/use-workspace-state.js';

export const Workspace = (props: WorkspaceProps) => {
  const {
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
  } = useWorkspaceState(props);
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
  const selectionPanel = showSelection ? (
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
            editorShown={panes.mobile === 'editor'}
            noteShown={kind === 'note'}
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
        changeSearch={changeSearch}
      />
      {desktop && <DesktopUpdateBanner drafts={drafts} />}
      <WorkspaceDialogs
        settingsOpen={settingsOpen}
        setSettingsOpen={setSettingsOpen}
        whatsNewOpen={whatsNewOpen}
        setWhatsNewOpen={setWhatsNewOpen}
        settings={{
          spelling,
          onSpellingChange: saveSpelling,
          moveCheckedItems: settings.data?.data.moveCheckedItems === true,
          moveCheckedItemsDisabled: !settings.data || busy,
          onMoveCheckedItemsChange: setMoveCheckedItems,
          onImport: async (files) => {
            const result = await importNotes(files, {
              repo,
              attachments,
              folderId: scope.kind === 'folder' ? scope.id : null,
            });
            updateLists();
            return result;
          },
        }}
      />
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
        <EditorPane
          paneRef={editorPane}
          content={{
            panel:
              selectionPanel && !isPhoneLayout() ? selectionPanel : undefined,
            list:
              kind === 'list' && listId
                ? {
                    id: listId,
                    focusTitle: newListId === listId,
                    onError: (error) => setActionError(errorText(error)),
                  }
                : undefined,
            attachments:
              kind === 'attachments' && attachments
                ? { service: attachments, ...attachmentsRoute.view }
                : undefined,
            invalidLink: !!rawId && !noteId,
            error: selected.isError ? selected.error : undefined,
            note: activeNote,
            loading: !!noteId,
            lock: {
              // A new folder, tag or section, or (on a phone) going back to
              // the list, remounts it: that locks the note again.
              key: `${JSON.stringify(scope)}:${
                isPhoneLayout() && panes.mobile !== 'editor' ? 'away' : 'open'
              }`,
              verifier: lockVerifier,
              repository: repo,
              onSaved: noteSaved,
            },
            drafts,
          }}
          editor={{
            sortTasks: settings.data?.data.moveCheckedItems === true,
            spelling,
            onSpellingChange: saveSpelling,
            openNote,
            attachments,
            saveStatus,
            syncMessage: sync.status === 'error' ? sync.message : undefined,
            backlinks: backlinks.data,
            retry: () => void flush(),
            scrollPositions: scrollPositions.current,
          }}
          focusNote={focusNote}
          lockedNotes={lockedNotes}
          menu={menu}
          setMenu={setMenu}
          noteMenu={!isProvisional}
          newNote={newNote}
          report={setActionError}
        />
        {selectionPanel && isPhoneLayout() && (
          <div className="selection-bar">{selectionPanel}</div>
        )}
        <NoteDialogs
          lockPrompt={lockPrompt}
          deleteRequest={deleteRequest}
          closeDelete={() => setDeleteRequest(undefined)}
          menu={menu}
          menuNote={menuNote}
          closeMenu={closeMenu}
          actions={noteActions}
        />
      </div>
    </div>
  );
};
