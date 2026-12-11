import { useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type {
  BulkNoteOperation,
  ListSummary,
  NoteSummary,
} from '../../data/repository.js';
import { useRepository } from '../../data/hooks/use-repository.js';
import { listActions } from '../../features/lists/list-actions.js';
import { ListRows } from '../../features/lists/list-rows.js';
import type { DeleteRequest } from '../../features/notes/confirm-delete.js';
import { NoteRows } from '../../features/notes/note-rows.js';
import { reorderActions } from '../../features/notes/reorder.js';
import { findFolder } from '../../features/sidebar/folders.js';
import type { Scope } from '../../features/sidebar/sidebar.js';
import { t } from '../../shared/i18n/i18n.js';
import { scopeName, type Taxonomy } from '../scope.js';
import { ColumnHeader } from './column-header.js';
import { ColumnStatus } from './column-status.js';
import { SearchPager } from './search-pager.js';

type RowProps = Parameters<typeof NoteRows>[0];

/**
 * The notes column: header, then the view's notes (under Pinned and Notes),
 * its lists, or search results 50 a page. Recently Deleted also lists the
 * deleted lists.
 */
export const NotesColumn = ({
  scope,
  q,
  taxonomy,
  page,
  setPage,
  tab,
  listsMode,
  notes,
  hits,
  lists,
  deletedLists,
  rows,
  groups,
  shownLists,
  listId,
  openList,
  create,
  createDisabled,
  row,
  canReorder,
  run,
  bulkNotes,
  listsChanged,
  confirm,
}: {
  scope: Scope;
  /** The search text. */
  q: string;
  taxonomy: Taxonomy;
  page: number;
  setPage: (page: number) => void;
  /** Set in a folder: Notes | Lists. */
  tab?: Parameters<typeof ColumnHeader>[0]['tab'];
  listsMode: boolean;
  notes: UseQueryResult<NoteSummary[]>;
  hits: UseQueryResult<NoteSummary[]>;
  lists: UseQueryResult<ListSummary[]>;
  deletedLists: UseQueryResult<ListSummary[]>;
  /** The notes as shown. */
  rows: NoteSummary[];
  groups: { label?: string; notes: NoteSummary[] }[];
  shownLists: ListSummary[];
  /** The list on screen. */
  listId?: string;
  openList: (id: string) => void;
  create: () => void;
  createDisabled: boolean;
  /** What every group of note rows shares. */
  row: Omit<RowProps, 'rows' | 'label' | 'virtual' | 'reorder'>;
  canReorder: boolean;
  run: (operation: () => Promise<unknown>) => void;
  bulkNotes: (operations: BulkNoteOperation[]) => Promise<void>;
  listsChanged: () => void;
  confirm: (request: DeleteRequest) => void;
}) => {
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
