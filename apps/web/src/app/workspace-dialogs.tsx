import { Suspense } from 'react';
import { isLockedBody } from '../features/lock/crypto.js';
import { LockPasswordDialog } from '../features/lock/password-dialog.js';
import { importNotes } from '../features/import/import-notes.js';
import { ConfirmDeleteDialog } from '../features/notes/menu/confirm-delete.js';
import { NoteMenu } from '../features/notes/menu/note-menu.js';
import { NoteMenuActions } from '../features/notes/menu/note-menu-actions.js';
import { SettingsDialog } from '../features/settings/settings-dialog.js';
import { desktop } from '../platform/desktop.js';
import { t } from '../shared/i18n/i18n.js';
import { useWorkspace } from './hooks/use-workspace.js';
import { WhatsNewDialog } from './lazy-views.js';

/** Settings and What's new, over the whole workspace. */
export const WorkspaceDialogs = () => {
  const {
    settingsOpen,
    setSettingsOpen,
    whatsNewOpen,
    setWhatsNewOpen,
    spelling,
    saveSpelling,
    settings,
    busy,
    setMoveCheckedItems,
    repo,
    attachments,
    scope,
    updateLists,
  } = useWorkspace();
  return (
    <>
      {settingsOpen && (
        <SettingsDialog
          // 'import': only the Import section, from the Mac app's File menu.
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
          onCheckForUpdates={
            desktop?.checkForUpdates
              ? () => {
                  setSettingsOpen(false);
                  void desktop?.checkForUpdates?.();
                }
              : undefined
          }
          close={() => setSettingsOpen(false)}
        />
      )}
      {whatsNewOpen && (
        <Suspense fallback={null}>
          <WhatsNewDialog close={() => setWhatsNewOpen(false)} />
        </Suspense>
      )}
    </>
  );
};

/** The lock password prompt, the delete confirmation and a note's menu. */
export const NoteDialogs = () => {
  const {
    lockPrompt,
    deleteRequest,
    setDeleteRequest,
    menu,
    menuNote,
    closeMenu,
    folders,
    tags,
    busy,
    lockedNotes,
    toggleNoteLock,
    activeNoteRef,
    run,
    mutateNote,
    lockNote,
    removeLock,
    newNote,
    requestDelete,
  } = useWorkspace();
  const active = activeNoteRef.current;
  return (
    <>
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
          <NoteMenuActions
            note={menuNote}
            folders={folders.data ?? []}
            tags={tags.data ?? []}
            disabled={busy}
            locked={lockedNotes.has(menuNote.id)}
            toggleLock={() => toggleNoteLock(menuNote.id)}
            encrypted={
              menuNote.locked === true ||
              (active?.id === menuNote.id && isLockedBody(active.body))
            }
            run={run}
            mutateNote={mutateNote}
            lockNote={lockNote}
            removeLock={removeLock}
            closeMenu={closeMenu}
            newNote={newNote}
            requestDelete={requestDelete}
          />
        </NoteMenu>
      )}
    </>
  );
};
