import type { QueryClient } from '@tanstack/react-query';
import type {
  BulkNoteOperation,
  ListSummary,
  NoteSummary,
} from '../../../data/repository.js';
import type { useRepository } from '../../../data/hooks/use-repository.js';
import type { Scope } from '../../sidebar/model.js';
import { applyPositions, moveRow } from './manual-order.js';

/**
 * Dragging a row saves its new place. The column shows the new order at
 * once; the store catches up after.
 */
export const reorderActions = ({
  repo,
  client,
  run,
  scope,
  lists,
  bulkNotes,
  listsChanged,
}: {
  repo: ReturnType<typeof useRepository>;
  client: QueryClient;
  run: (operation: () => Promise<unknown>) => void;
  scope: Scope;
  /** The lists as shown: pinned first. */
  lists: ListSummary[];
  bulkNotes: (operations: BulkNoteOperation[]) => Promise<void>;
  listsChanged: () => void;
}) => ({
  notes: (
    group: readonly NoteSummary[],
    id: string,
    from: number,
    to: number,
  ) => {
    if (group[from]?.id !== id) return;
    const changes = moveRow(group, from, to);
    if (!changes.length) return;
    client.setQueryData<NoteSummary[]>(['notes', scope], (old) =>
      old ? applyPositions(old, changes) : old,
    );
    run(() =>
      bulkNotes(
        changes.map(({ id, position }) => ({
          id,
          action: 'position' as const,
          position,
        })),
      ),
    );
  },
  lists: (id: string, from: number, to: number) => {
    const moved = lists[from];
    if (moved?.id !== id) return;
    // Within its block: pinned lists stay above the others.
    const pinned = lists.filter((list) => list.pinned).length;
    const start = moved.pinned ? 0 : pinned;
    const block = moved.pinned ? lists.slice(0, pinned) : lists.slice(pinned);
    const changes = moveRow(block, from - start, to - start);
    if (!changes.length) return;
    client.setQueryData<ListSummary[]>(
      ['lists', scope.kind === 'folder' ? scope.id : null],
      (old) => (old ? applyPositions(old, changes) : old),
    );
    run(async () => {
      for (const change of changes)
        await repo.updateList!(change.id, { position: change.position });
      listsChanged();
    });
  },
});
