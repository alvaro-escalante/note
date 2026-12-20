import type { ComponentProps } from 'react';
import type { Note } from '../data/repository.js';
import type { Drafts } from '../features/editor/drafts.js';
import {
  DropOverlay,
  attachDroppedFiles,
} from '../features/attachments/drop-overlay.js';
import { t } from '../shared/i18n/i18n.js';
import { EditorContent } from './editor-content.js';
import { EmptyEditor } from './empty-editor.js';
import { NoteEditor } from './lazy-views.js';
import { useWorkspace } from './hooks/use-workspace.js';
import { WorkspaceSelection } from './workspace-selection.js';
import { isPhoneLayout } from '../shared/layout.js';
import { errorText } from '../shared/errors.js';

/**
 * The editor pane: the open note, list, Attachments or the picked notes'
 * panel. Files dropped on it are attached to the open note, or a new one.
 */
export const EditorPane = () => {
  const {
    editorPane: paneRef,
    showSelection,
    kind,
    listId,
    newListId,
    setActionError: report,
    attachments,
    attachmentsRoute,
    rawId,
    noteId,
    selected,
    activeNote,
    scope,
    panes,
    lockVerifier,
    repo,
    noteSaved,
    drafts,
    settings,
    spelling,
    saveSpelling,
    openNote,
    saveStatus,
    sync,
    backlinks,
    flush,
    scrollPositions,
    focusNote,
    lockedNotes,
    run,
    lockNote,
    requestDelete,
    menu,
    setMenu,
    isProvisional,
    newNote,
  } = useWorkspace();
  const content: Omit<ComponentProps<typeof EditorContent>, 'renderEditor'> = {
    panel:
      showSelection && !isPhoneLayout() ? <WorkspaceSelection /> : undefined,
    list:
      kind === 'list' && listId
        ? {
            id: listId,
            focusTitle: newListId === listId,
            onError: (error) => report(errorText(error)),
            // A list made and left blank is discarded: back to the prompt.
            unavailable: <EmptyEditor lists />,
          }
        : undefined,
    attachments:
      kind === 'attachments' && attachments
        ? { service: attachments, ...attachmentsRoute.view }
        : undefined,
    invalidLink: !!rawId && !noteId,
    empty: <EmptyEditor lists={scope.kind === 'allLists'} />,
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
  };
  // What every note's editor shares.
  const editor = {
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
  };
  // A note still being saved has no menu yet.
  const noteMenu = !isProvisional;
  const renderEditor = (note: Note, drafts: Drafts) => (
    <NoteEditor
      {...editor}
      note={note}
      drafts={drafts}
      focusOnOpen={focusNote === note.id}
      locked={lockedNotes.has(note.id)}
      onLock={noteMenu ? () => run(() => lockNote(note.id)) : undefined}
      onDelete={noteMenu ? () => requestDelete([note]) : undefined}
      menuOpen={menu?.id === note.id && menu.source === 'editor'}
      onNoteActions={
        noteMenu
          ? (anchor) =>
              setMenu(
                menu?.anchor === anchor
                  ? undefined
                  : { id: note.id, anchor, source: 'editor' },
              )
          : undefined
      }
    />
  );
  const { note } = content;
  return (
    <main ref={paneRef} className="pane editor-pane" aria-label="Editor">
      <EditorContent {...content} renderEditor={renderEditor} />
      <DropOverlay
        title={note ? note.title || t('Untitled note') : undefined}
        onFiles={(files) =>
          attachDroppedFiles(files, { noteOpen: !!note, newNote, report })
        }
      />
    </main>
  );
};
