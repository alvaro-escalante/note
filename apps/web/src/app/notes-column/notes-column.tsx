import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { copyImageToNote } from '../../features/attachments/copy-to-note.js';
import { useNoteRowDrop } from '../../features/attachments/hooks/use-note-row-drop.js';
import { useRepository } from '../../data/hooks/use-repository.js';
import { listActions } from '../../features/lists/list-actions.js';
import { ListRows } from '../../features/lists/list-rows.js';
import {
  NoteRows,
  type PillScope,
} from '../../features/notes/list/note-rows.js';
import { reorderActions } from '../../features/notes/list/reorder.js';
import { findFolder } from '../../features/sidebar/folders.js';
import { t } from '../../shared/i18n/i18n.js';
import { scopeName } from '../scope.js';
import { ColumnHeader } from './column-header.js';
import { ColumnStatus } from './column-status.js';
import { SearchPager } from './search-pager.js';
import { useWorkspace } from '../hooks/use-workspace.js';
import { isPhoneLayout } from '../../shared/layout.js';
import { useStableCallback } from '../../shared/hooks/use-stable-callback.js';
import { usePhoneLayout } from '../../shared/hooks/use-phone-layout.js';
import { SearchField } from '../search/search-field.js';

/**
 * The notes column: header, then the view's notes (under Pinned and Notes),
 * its lists, or search results 50 a page. Recently Deleted also lists the
 * deleted lists.
 */
export const NotesColumn = () => {
  const {
    scope,
    q,
    taxonomy,
    searchPage: page,
    setSearchPage: setPage,
    listsTab,
    columnTab,
    changeColumnTab,
    listsMode,
    notes,
    hits,
    listRows: lists,
    deletedLists,
    rows,
    listGroups: groups,
    shownLists,
    listId,
    openList,
    newNote: create,
    create: creation,
    provisional,
    runtime,
    needsLogin,
    noteId,
    menu,
    openNote,
    selectScope,
    setMenu,
    lockedNotes,
    attachments,
    pills,
    picked,
    pick,
    reveal,
    canReorder,
    run,
    bulkNotes,
    listChanged: listsChanged,
    setDeleteRequest: confirm,
    updateLists,
  } = useWorkspace();
  // Set in a folder: Notes | Lists.
  const tab = listsTab
    ? { value: columnTab, change: changeColumnTab }
    : undefined;
  const createDisabled =
    !listsMode &&
    (creation.isPending || !!provisional || (!runtime && needsLogin));
  // As picking it in the sidebar, but the note clicked stays open beside it
  // (a phone shows only the list).
  const openPill = useStableCallback((next: PillScope, id: string) => {
    selectScope(next);
    if (!isPhoneLayout()) openNote(id);
  });
  // What every group of note rows shares.
  const row = {
    selected: noteId,
    menu: menu?.source === 'list' ? menu.id : undefined,
    openNote,
    openPill,
    setMenu,
    lockedNotes,
    attachments,
    pills,
    picked,
    selecting: picked.size > 0 && isPhoneLayout(),
    pick,
    reveal,
  };
  const repo = useRepository();
  const client = useQueryClient();
  // An image dragged from the open note onto a note here is copied to it,
  // and that note opens.
  useNoteRowDrop((item, service, targetId) => {
    if (targetId === noteId) return;
    run(async () => {
      await copyImageToNote({ service, repo, item, targetId });
      void client.invalidateQueries({ queryKey: ['note', targetId] });
      updateLists();
      openNote(targetId);
    });
  });
  const navigate = useNavigate();
  const listRow = listActions({
    repo,
    run,
    changed: listsChanged,
    openId: listId,
    closed: () => navigate('/app'),
    confirm,
  });
  const reorder = reorderActions({
    repo,
    client,
    run,
    scope,
    lists: shownLists,
    bulkNotes,
    listsChanged,
  });
  // Stable per group, so the memoized rows skip renders that change nothing.
  const reorderNotes = useStableCallback(reorder.notes);
  const groupReorders = useMemo(
    () =>
      groups.map((group) =>
        canReorder
          ? (id: string, from: number, to: number) =>
              reorderNotes(group.notes, id, from, to)
          : undefined,
      ),
    [groups, canReorder, reorderNotes],
  );
  // Phones: the search scrolls away under the header, which stays put.
  const phone = usePhoneLayout();
  const shown = q ? hits : notes;
  const image =
    !q && scope.kind === 'folder'
      ? findFolder(taxonomy.folders ?? [], scope.id)?.image
      : undefined;
  return (
    <>
      {phone && <SearchField />}
      <ColumnHeader
        image={image}
        title={
          q ? t('Search Results') : (scopeName(scope, taxonomy) ?? t('Notes'))
        }
        searching={!!q}
        listsMode={listsMode}
        listCount={lists.isSuccess ? lists.data.length : undefined}
        noteCount={shown.isSuccess ? rows.length : undefined}
        create={create}
        createDisabled={createDisabled}
        canCreate={scope.kind !== 'trash'}
        tab={tab}
      />
      <ColumnStatus
        listsMode={listsMode}
        noLists={lists.isSuccess && !lists.data.length}
        error={shown.error}
        loading={shown.isPending}
        empty={rows.length === 0}
        searching={!!q}
        trash={scope.kind === 'trash'}
      />
      {listsMode && (
        <ListRows
          rows={shownLists}
          selected={listId}
          openList={openList}
          reorder={reorder.lists}
          pin={listRow.pin}
          remove={listRow.remove}
        />
      )}
      {!listsMode &&
        groups.map((group, index) => (
          <NoteRows
            key={group.label ?? 'all'}
            label={group.label}
            rows={group.notes}
            virtual={rows.length > 100}
            {...row}
            reorder={groupReorders[index]}
          />
        ))}
      {scope.kind === 'trash' && !q && !!deletedLists.data?.length && (
        <>
          <h2 className="list-rows-heading">{t('Lists')}</h2>
          <ListRows
            rows={deletedLists.data}
            selected={listId}
            openList={openList}
            restore={listRow.restore}
            purge={listRow.purge}
          />
        </>
      )}
      {q && (page > 0 || rows.length === 50) && (
        <SearchPager page={page} hasNext={rows.length >= 50} go={setPage} />
      )}
    </>
  );
};
