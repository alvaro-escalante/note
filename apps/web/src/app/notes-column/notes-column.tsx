import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useRepository } from '../../data/hooks/use-repository.js';
import { listActions } from '../../features/lists/list-actions.js';
import { ListRows } from '../../features/lists/list-rows.js';
import { NoteRows } from '../../features/notes/list/note-rows.js';
import { reorderActions } from '../../features/notes/list/reorder.js';
import { findFolder } from '../../features/sidebar/folders.js';
import { t } from '../../shared/i18n/i18n.js';
import { scopeName } from '../scope.js';
import { ColumnHeader } from './column-header.js';
import { ColumnStatus } from './column-status.js';
import { SearchPager } from './search-pager.js';
import { useWorkspace } from '../hooks/use-workspace.js';
import { isPhoneLayout } from '../../shared/layout.js';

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
  } = useWorkspace();
  // Set in a folder: Notes | Lists.
  const tab = listsTab
    ? { value: columnTab, change: changeColumnTab }
    : undefined;
  const createDisabled =
    !listsMode &&
    (creation.isPending || !!provisional || (!runtime && needsLogin));
  // What every group of note rows shares.
  const row = {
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
  };
  const repo = useRepository();
  const client = useQueryClient();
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
  const shown = q ? hits : notes;
  const image =
    !q && scope.kind === 'folder'
      ? findFolder(taxonomy.folders ?? [], scope.id)?.image
      : undefined;
  return (
    <>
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
        tab={tab}
      />
      <ColumnStatus
        listsMode={listsMode}
        noLists={lists.isSuccess && !lists.data.length}
        error={shown.error}
        loading={shown.isPending}
        empty={rows.length === 0}
        searching={!!q}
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
        groups.map((group) => (
          <NoteRows
            key={group.label ?? 'all'}
            label={group.label}
            rows={group.notes}
            virtual={rows.length > 100}
            {...row}
            reorder={
              canReorder
                ? (id, from, to) => reorder.notes(group.notes, id, from, to)
                : undefined
            }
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
