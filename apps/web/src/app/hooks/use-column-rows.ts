import { useMemo } from 'react';
import type { ListSummary, Note, NoteSummary } from '../../data/repository.js';
import { sortManually } from '../../features/notes/list/manual-order.js';
import type { RowPills } from '../../features/notes/list/note-rows.js';
import { flattenFolders } from '../../features/sidebar/folders.js';
import type { Scope } from '../../features/sidebar/model.js';
import { t } from '../../shared/i18n/i18n.js';

// Newest edit first, then the dragged rows in their dropped order, within
// Pinned and within the rest. An edit puts a note back on top.
const pinnedFirst = <T extends NoteSummary | ListSummary>(rows: T[]) => [
  ...sortManually(rows.filter((row) => row.pinned)),
  ...sortManually(rows.filter((row) => !row.pinned)),
];

/**
 * What the notes column shows: its notes (search hits as ranked, otherwise
 * newest edit first with a note still being made on top), grouped under
 * Pinned and Notes, its lists, and the row pills.
 */
export const useColumnRows = ({
  q,
  scope,
  hits,
  notes,
  provisional,
  lists,
  folders,
  tags,
}: {
  q: string;
  scope: Scope;
  hits?: NoteSummary[];
  notes?: NoteSummary[];
  provisional?: { note: Note; scope: Scope };
  lists?: ListSummary[];
  folders?: Parameters<typeof flattenFolders>[0];
  tags?: { id: string; name: string }[];
}) => {
  const rows = useMemo(() => {
    if (q) return hits ?? [];
    const sorted = [
      ...(provisional?.scope === scope &&
      !notes?.some((note) => note.id === provisional.note.id)
        ? [provisional.note]
        : []),
      ...(notes ?? []),
    ].sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        Date.parse(b.editedAt) - Date.parse(a.editedAt),
    );
    return pinnedFirst(sorted);
  }, [q, hits, notes, provisional, scope]);
  // Search results retain their existing ranking and pagination.
  const groups = useMemo(() => {
    const pinnedCount = q ? 0 : rows.filter((note) => note.pinned).length;
    return pinnedCount
      ? [
          { label: t('Pinned'), notes: rows.slice(0, pinnedCount) },
          { label: t('Notes'), notes: rows.slice(pinnedCount) },
        ]
      : [{ label: undefined, notes: rows }];
  }, [q, rows]);
  const shownLists = useMemo(() => pinnedFirst(lists ?? []), [lists]);
  const showFolder = q !== '' || scope.kind !== 'folder';
  const pills = useMemo<RowPills>(
    () => ({
      folders: new Map(
        flattenFolders(folders ?? []).map(({ folder }) => [
          folder.id,
          folder.name,
        ]),
      ),
      tags: new Map((tags ?? []).map((tag) => [tag.id, tag.name])),
      showFolder,
    }),
    [folders, tags, showFolder],
  );
  return { rows, groups, shownLists, pills };
};
