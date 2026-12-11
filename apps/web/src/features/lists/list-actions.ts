import type { ListSummary } from '../../data/repository.js';
import type { useRepository } from '../../data/hooks/use-repository.js';
import type { DeleteRequest } from '../notes/menu/confirm-delete.js';

/**
 * What the Lists rows do: pin, delete (asking first), restore and delete for
 * good from Recently Deleted. `closed` runs when the open list went away.
 */
export const listActions = ({
  repo,
  run,
  changed,
  openId,
  closed,
  confirm,
}: {
  repo: ReturnType<typeof useRepository>;
  run: (operation: () => Promise<unknown>) => void;
  /** Refreshes the cached lists. */
  changed: () => void;
  /** The list on screen. */
  openId?: string;
  closed: () => void;
  confirm: (request: DeleteRequest) => void;
}) => {
  const leaveIfOpen = (lists: ListSummary[]) => {
    if (lists.some((list) => list.id === openId)) closed();
  };
  const remove = (lists: ListSummary[], forGood: boolean) =>
    run(async () => {
      for (const list of lists) {
        await repo.deleteList!(list.id);
        if (forGood) await repo.purgeList!(list.id);
      }
      changed();
      leaveIfOpen(lists);
    });
  return {
    pin: (list: ListSummary) =>
      run(async () => {
        await repo.updateList!(list.id, { pinned: !list.pinned });
        changed();
      }),
    remove: (lists: ListSummary[]) =>
      confirm({
        noun: 'list',
        titles: lists.map((list) => list.title),
        confirm: () => remove(lists, false),
        confirmPermanent: repo.purgeList
          ? () => remove(lists, true)
          : undefined,
      }),
    restore: (lists: ListSummary[]) =>
      run(async () => {
        for (const list of lists) await repo.restoreList!(list.id);
        changed();
      }),
    purge: (lists: ListSummary[]) =>
      confirm({
        noun: 'list',
        permanent: true,
        titles: lists.map((list) => list.title),
        confirm: () =>
          run(async () => {
            for (const list of lists) await repo.purgeList!(list.id);
            changed();
            leaveIfOpen(lists);
          }),
      }),
  };
};
