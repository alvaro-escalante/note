import {
  id,
  syncPullQuery,
  syncPushRequest,
  type SyncChange,
  type SyncOperation,
  type SyncPullResponse,
  type SyncPushResponse,
  type SyncPushResult,
} from '@note/shared';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { write, type Db, type Tx } from '../database/db.js';
import { HttpError, parse, synced } from '../server/http.js';
import {
  mutateNoteTag,
  mutateSmartFolder,
  mutateTag,
  updateSettings,
} from '../tags/tags-and-smart-folders.js';
import { mutateList, mutateListItem } from '../lists/lists.js';
import { hashJson } from '../notes/note-content.js';
import { mutateNote, noteDetail, readNote } from '../notes/notes.js';
import {
  attachments,
  folders,
  listItems,
  lists,
  notes,
  purgedNotes,
  sections,
  smartFolders,
  syncOperations,
  tags,
  userSettings,
} from '../database/schema.js';
import { mutateFolder, mutateSection } from '../sidebar/sidebar.js';

const tables = {
  section: sections,
  folder: folders,
  note: notes,
  tag: tags,
  smartFolder: smartFolders,
  settings: userSettings,
  attachment: attachments,
  purgedNote: purgedNotes,
  list: lists,
  listItem: listItems,
} as const;
type Kind = keyof typeof tables;

// Fastify serializes Date fields with Date.toJSON. Do that explicitly here
// so the same helpers are typed against the JSON wire contract.
const wire = <T extends { serverSeq: string }>(row: T) => {
  return Object.fromEntries(
    Object.entries<unknown>(row).map(([key, value]) => [
      key,
      value instanceof Date ? value.toISOString() : value,
    ]),
  ) as {
    [K in keyof T]: T[K] extends infer V
      ? V extends Date
        ? string
        : V
      : never;
  };
};

const readChanges = async (
  tx: Tx,
  kind: Kind,
  ids: string[],
): Promise<SyncChange[]> => {
  if (!ids.length) return [];
  switch (kind) {
    case 'section':
      return (
        await tx.select().from(sections).where(inArray(sections.id, ids))
      ).map((row) => ({ kind, row: wire(synced(row)) }));
    case 'folder':
      return (
        await tx.select().from(folders).where(inArray(folders.id, ids))
      ).map((row) => ({ kind, row: wire(synced(row)) }));
    case 'note':
      return (
        await tx.select(noteDetail).from(notes).where(inArray(notes.id, ids))
      ).map((row) => ({ kind, row: wire(synced(row)) }));
    case 'tag':
      return (await tx.select().from(tags).where(inArray(tags.id, ids))).map(
        (row) => ({ kind, row: wire(synced(row)) }),
      );
    case 'smartFolder':
      return (
        await tx
          .select()
          .from(smartFolders)
          .where(inArray(smartFolders.id, ids))
      ).map((row) => ({ kind, row: wire(synced(row)) }));
    case 'settings':
      return (
        await tx
          .select()
          .from(userSettings)
          .where(inArray(userSettings.userId, ids))
      ).map((row) => ({ kind, row: wire(synced(row)) }));
    case 'attachment':
      return (
        await tx.select().from(attachments).where(inArray(attachments.id, ids))
      ).map((row) => ({ kind, row: wire(synced(row)) }));
    case 'list':
      return (await tx.select().from(lists).where(inArray(lists.id, ids))).map(
        (row) => ({ kind, row: wire(synced(row)) }),
      );
    case 'listItem':
      return (
        await tx.select().from(listItems).where(inArray(listItems.id, ids))
      ).map((row) => ({ kind, row: wire(synced(row)) }));
    case 'purgedNote':
      return (
        await tx.select().from(purgedNotes).where(inArray(purgedNotes.id, ids))
      ).map((row) => ({ kind, row: synced(row) }));
  }
};

const pull = async (
  db: Db,
  userId: string,
  cursor: string,
  limit: number,
  progress: boolean,
): Promise<SyncPullResponse> => {
  return db.transaction(
    async (tx) => {
      const kinds = Object.keys(tables) as Kind[];
      const branches = kinds.map((kind) => {
        const table = tables[kind];
        const key = 'id' in table ? table.id : table.userId;
        const after = gt(table.serverSeq, BigInt(cursor));
        const where =
          kind === 'settings'
            ? and(after, eq(userSettings.userId, userId))
            : after;
        return sql`(select ${kind}::text as kind, ${key} as id, ${table.serverSeq} as seq
        from ${table} where ${where} order by ${table.serverSeq} limit ${limit + 1})`;
      });
      const window = await tx.execute<{ kind: Kind; id: string }>(sql`
      select kind, id from (${sql.join(branches, sql` union all `)}) as candidates
      order by seq limit ${limit + 1}`);
      const page = window.slice(0, limit);
      const changes: SyncChange[] = [];
      for (const kind of kinds) {
        const ids = page
          .filter((entry) => entry.kind === kind)
          .map((entry) => entry.id);
        changes.push(...(await readChanges(tx, kind, ids)));
      }
      changes.sort((a, b) =>
        BigInt(a.row.serverSeq) < BigInt(b.row.serverSeq) ? -1 : 1,
      );
      const nextCursor = changes.at(-1)?.row.serverSeq ?? cursor;
      const hasMore = window.length > limit;
      const counts =
        progress && hasMore && cursor === '0'
          ? await tx.execute<{ count: string }>(
              sql`${sql.join(
                kinds.map((kind) => {
                  const table = tables[kind];
                  const after = gt(table.serverSeq, BigInt(nextCursor));
                  const where =
                    kind === 'settings'
                      ? and(after, eq(userSettings.userId, userId))
                      : after;
                  return sql`select count(*) as count from ${table} where ${where}`;
                }),
                sql` union all `,
              )}`,
            )
          : undefined;
      return {
        changes,
        nextCursor,
        hasMore,
        ...(progress && !hasMore
          ? { remaining: 0 }
          : counts
            ? {
                remaining: counts.reduce(
                  (total, row) => total + Number(row.count),
                  0,
                ),
              }
            : {}),
      };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
};

const apply = async (
  tx: Tx,
  op: SyncOperation,
  userId: string,
): Promise<Pick<SyncPushResult, 'current' | 'message' | 'status'>> => {
  switch (op.kind) {
    case 'section':
      return {
        status: 'applied',
        current: { kind: op.kind, row: wire(await mutateSection(tx, op)) },
      };
    case 'folder':
      return {
        status: 'applied',
        current: { kind: op.kind, row: wire(await mutateFolder(tx, op)) },
      };
    case 'tag':
      return {
        status: 'applied',
        current: { kind: op.kind, row: wire(await mutateTag(tx, op)) },
      };
    case 'smartFolder':
      return {
        status: 'applied',
        current: { kind: op.kind, row: wire(await mutateSmartFolder(tx, op)) },
      };
    case 'list': {
      const row = await mutateList(tx, op);
      return {
        status: 'applied',
        current:
          'purged' in row
            ? await currentChange(tx, op, userId)
            : { kind: op.kind, row: wire(row) },
      };
    }
    case 'listItem':
      return {
        status: 'applied',
        current: { kind: op.kind, row: wire(await mutateListItem(tx, op)) },
      };
    case 'settings':
      if (op.id !== userId)
        throw new HttpError(
          400,
          'Settings ID must match the authenticated user',
        );
      return {
        status: 'applied',
        current: {
          kind: op.kind,
          row: wire(await updateSettings(tx, userId, op.input)),
        },
      };
    case 'note': {
      if (op.action === 'tag') {
        await mutateNoteTag(tx, op.id, op.input.tagId, op.input.attached);
        return {
          status: 'applied',
          current: { kind: op.kind, row: wire(await readNote(tx, op.id)) },
        };
      }
      const result = await mutateNote(
        tx,
        op.action === 'move' ? { ...op, action: 'update' } : op,
        true,
      );
      if ('purged' in result)
        return {
          status: 'applied',
          current: await currentChange(tx, op, userId),
        };
      const current = { kind: op.kind, row: wire(result.row) };
      return result.conflict
        ? {
            status: 'rejected',
            current,
            message:
              result.conflict === 'locked'
                ? 'This note is locked; a plain-text edit to it was dropped'
                : 'A newer note body won; this edit was saved as a superseded revision',
          }
        : { status: 'applied', current };
    }
  }
};

const currentChange = async (tx: Tx, op: SyncOperation, userId: string) => {
  const [current] = await readChanges(tx, op.kind, [
    op.kind === 'settings' ? userId : op.id,
  ]);
  if (current || (op.kind !== 'note' && op.kind !== 'list')) return current;
  const [purged] = await readChanges(tx, 'purgedNote', [op.id]);
  return purged;
};

const rejection = (error: unknown) => {
  if (
    error instanceof HttpError &&
    error.statusCode >= 400 &&
    error.statusCode < 500
  )
    return error.message;
  const cause = error instanceof Error ? error.cause : null;
  if (
    cause &&
    typeof cause === 'object' &&
    'code' in cause &&
    cause.code === '23505'
  )
    return 'ID already exists';
  return undefined;
};

const perform = async (
  db: Db,
  userId: string,
  op: SyncOperation,
): Promise<SyncPushResult> => {
  return write(db, async (tx) => {
    const { opId } = op;
    const digest = hashJson(op);
    const [prior] = await tx
      .select()
      .from(syncOperations)
      .where(
        and(eq(syncOperations.userId, userId), eq(syncOperations.opId, opId)),
      );
    if (prior) {
      if (prior.digest !== digest)
        return {
          opId,
          status: 'rejected',
          message: 'Operation ID already used for a different operation',
        };
      // Do not store note bodies in the dedup ledger. Replays return the original
      // decision alongside the latest row (or permanent deletion tombstone).
      return {
        opId,
        status: prior.applied ? 'applied' : 'rejected',
        current: await currentChange(tx, op, userId),
        message: prior.message ?? undefined,
      };
    }
    let result: SyncPushResult;
    try {
      result = {
        opId,
        ...(await tx.transaction((savepoint) => apply(savepoint, op, userId))),
      };
    } catch (error) {
      const message = rejection(error);
      if (!message) throw error;
      result = {
        opId,
        status: 'rejected',
        current: await currentChange(tx, op, userId),
        message,
      };
    }
    await tx.insert(syncOperations).values({
      userId,
      opId,
      digest,
      applied: result.status === 'applied',
      message: result.message,
    });
    return result;
  });
};

const assertAccount = (request: FastifyRequest) => {
  const account = request.headers['x-notex-account'];
  if (account !== undefined && parse(id, account) !== request.userId)
    throw new HttpError(
      403,
      'Sync account does not match the authenticated user',
    );
};

/**
 * Apps from before manual order read sync rows strictly and would stop
 * syncing on a field they don't know, so only apps that say they know it
 * (X-Notex-Manual-Order: 1) get the notes' and lists' position.
 */
const knowsManualOrder = (request: FastifyRequest) =>
  request.headers['x-notex-manual-order'] === '1';
export const withoutPosition = (change: SyncChange): SyncChange => {
  if (change.kind !== 'note' && change.kind !== 'list') return change;
  if (!('position' in change.row)) return change;
  const row = { ...change.row };
  delete row.position;
  return { ...change, row } as SyncChange;
};

export const syncRoutes = (app: FastifyInstance, db: Db) => {
  app.get('/sync/pull', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    assertAccount(request);
    const { since, limit } = parse(syncPullQuery, request.query);
    const page = await pull(
      db,
      request.userId,
      since,
      limit,
      request.headers['x-notex-sync-progress'] === '1',
    );
    return knowsManualOrder(request)
      ? page
      : { ...page, changes: page.changes.map(withoutPosition) };
  });
  app.post('/sync/push', async (request, reply): Promise<SyncPushResponse> => {
    reply.header('cache-control', 'no-store');
    assertAccount(request);
    const { operations } = parse(syncPushRequest, request.body);
    const results: SyncPushResult[] = [];
    for (const op of operations)
      results.push(await perform(db, request.userId, op));
    if (knowsManualOrder(request)) return { results };
    return {
      results: results.map((result) =>
        result.current
          ? { ...result, current: withoutPosition(result.current) }
          : result,
      ),
    };
  });
};
