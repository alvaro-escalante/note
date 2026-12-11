import type { SyncOperation } from '@note/shared';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import type { Tx } from '../database/db.js';
import { first, httpError, synced } from '../server/http.js';
import { folders, listItems, lists, purgedNotes } from '../database/schema.js';

type Mutation<T> = T extends SyncOperation ? Omit<T, 'kind' | 'opId'> : never;
type ListOp = Mutation<Extract<SyncOperation, { kind: 'list' }>>;
type ListItemOp = Mutation<Extract<SyncOperation, { kind: 'listItem' }>>;

const activeList = (id: string) =>
  and(eq(lists.id, id), isNull(lists.deletedAt));
const activeItem = (id: string) =>
  and(eq(listItems.id, id), isNull(listItems.deletedAt));
const date = (value: string | null | undefined) => {
  if (value === undefined) return undefined;
  return value === null ? null : new Date(value);
};

const requireFolder = async (tx: Tx, id: string | null | undefined) => {
  if (!id) return;
  first(
    await tx
      .select({ id: folders.id })
      .from(folders)
      .where(and(eq(folders.id, id), isNull(folders.deletedAt))),
    'Folder',
  );
};

/**
 * Removes a deleted list and its items for good. The tombstone shares the
 * purged-notes table (ids are UUIDs), so every client version already knows
 * how to read it.
 */
const purgeList = async (tx: Tx, id: string) => {
  const [row] = await tx
    .select({ deletedAt: lists.deletedAt })
    .from(lists)
    .where(eq(lists.id, id));
  if (!row) throw httpError(404, 'List not found');
  if (!row.deletedAt)
    throw httpError(409, 'Only a deleted list can be deleted for good');
  await tx.delete(listItems).where(eq(listItems.listId, id));
  await tx.delete(lists).where(eq(lists.id, id));
  await tx.insert(purgedNotes).values({ id });
};

export const mutateList = async (tx: Tx, op: ListOp) => {
  const { id } = op;
  if (op.action === 'purge') {
    await purgeList(tx, id);
    return { purged: true as const };
  }
  if (op.action === 'create') {
    await requireFolder(tx, op.input.folderId);
    return synced(
      first(
        await tx
          .insert(lists)
          .values({ id, ...op.input })
          .returning(),
        'List',
      ),
    );
  }
  if (op.action === 'restore')
    return synced(
      first(
        await tx
          .update(lists)
          .set({ deletedAt: null })
          .where(and(eq(lists.id, id), isNotNull(lists.deletedAt)))
          .returning(),
        'List',
      ),
    );
  if (op.action === 'update') await requireFolder(tx, op.input.folderId);
  return synced(
    first(
      await tx
        .update(lists)
        .set(op.action === 'delete' ? { deletedAt: new Date() } : op.input)
        .where(activeList(id))
        .returning(),
      'List',
    ),
  );
};

export const mutateListItem = async (tx: Tx, op: ListItemOp) => {
  const { id } = op;
  if (op.action === 'create') {
    first(
      await tx
        .select({ id: lists.id })
        .from(lists)
        .where(activeList(op.input.listId)),
      'List',
    );
    const { doneAt, ...input } = op.input;
    return synced(
      first(
        await tx
          .insert(listItems)
          .values({ id, ...input, doneAt: date(doneAt) ?? null })
          .returning(),
        'List item',
      ),
    );
  }
  const changes =
    op.action === 'delete'
      ? { deletedAt: new Date() }
      : { ...op.input, doneAt: date(op.input.doneAt) };
  return synced(
    first(
      await tx.update(listItems).set(changes).where(activeItem(id)).returning(),
      'List item',
    ),
  );
};
