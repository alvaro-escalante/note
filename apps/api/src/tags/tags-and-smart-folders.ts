import {
  idParams,
  noteTagParams,
  rename,
  settingsUpdate,
  smartFolderCreate,
  smartFolderUpdate,
  tagCreate,
  type SyncOperation,
} from '@note/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { write, type Db, type Tx } from '../database/db.js';
import { first, parse, synced } from '../server/http.js';
import { liveNote } from '../notes/notes.js';
import {
  notes,
  noteTags,
  smartFolders,
  tags,
  userSettings,
} from '../database/schema.js';
import { requireSection } from '../sidebar/sidebar.js';

const activeTag = (id: string) => and(eq(tags.id, id), isNull(tags.deletedAt));
const activeSmartFolder = (id: string) =>
  and(eq(smartFolders.id, id), isNull(smartFolders.deletedAt));
type Mutation<T> = T extends SyncOperation ? Omit<T, 'kind' | 'opId'> : never;

export const mutateTag = async (
  tx: Tx,
  op: Mutation<Extract<SyncOperation, { kind: 'tag' }>>,
) => {
  const { id } = op;
  if (op.action === 'create')
    return synced(
      first(
        await tx
          .insert(tags)
          .values({ id, ...op.input })
          .returning(),
        'Tag',
      ),
    );
  const row = first(
    await tx
      .update(tags)
      .set(op.action === 'delete' ? { deletedAt: new Date() } : op.input)
      .where(activeTag(id))
      .returning(),
    'Tag',
  );
  if (op.action === 'delete') {
    const affected = tx
      .select({ id: noteTags.noteId })
      .from(noteTags)
      .where(eq(noteTags.tagId, id));
    await tx
      .update(notes)
      .set({ updatedAt: sql`clock_timestamp()` })
      .where(sql`${notes.id} in (${affected})`);
    await tx.delete(noteTags).where(eq(noteTags.tagId, id));
  }
  return synced(row);
};

export const mutateNoteTag = async (
  tx: Tx,
  id: string,
  tagId: string,
  attached: boolean,
) => {
  first(
    await tx.select({ id: notes.id }).from(notes).where(liveNote(id)),
    'Note',
  );
  first(
    await tx.select({ id: tags.id }).from(tags).where(activeTag(tagId)),
    'Tag',
  );
  const change = attached
    ? await tx
        .insert(noteTags)
        .values({ noteId: id, tagId })
        .onConflictDoNothing()
        .returning()
    : await tx
        .delete(noteTags)
        .where(and(eq(noteTags.noteId, id), eq(noteTags.tagId, tagId)))
        .returning();
  // The cursor carries the note's full current tag membership, including detaches.
  if (change.length)
    await tx
      .update(notes)
      .set({ updatedAt: sql`clock_timestamp()` })
      .where(eq(notes.id, id));
};

export const mutateSmartFolder = async (
  tx: Tx,
  op: Mutation<Extract<SyncOperation, { kind: 'smartFolder' }>>,
) => {
  const { id } = op;
  if (op.action === 'create') {
    await requireSection(tx, op.input.sectionId ?? null);
    return synced(
      first(
        await tx
          .insert(smartFolders)
          .values({ id, ...op.input })
          .returning(),
        'Smart folder',
      ),
    );
  }
  if (op.action === 'update' && op.input.sectionId !== undefined)
    await requireSection(tx, op.input.sectionId);
  return synced(
    first(
      await tx
        .update(smartFolders)
        .set(op.action === 'delete' ? { deletedAt: new Date() } : op.input)
        .where(activeSmartFolder(id))
        .returning(),
      'Smart folder',
    ),
  );
};

export const updateSettings = async (
  tx: Tx,
  userId: string,
  input: Extract<SyncOperation, { kind: 'settings' }>['input'],
) => {
  const { data } = input;
  return synced(
    first(
      await tx
        .insert(userSettings)
        .values({ userId, data })
        .onConflictDoUpdate({ target: userSettings.userId, set: { data } })
        .returning(),
      'Settings',
    ),
  );
};

export const metadataRoutes = (app: FastifyInstance, db: Db) => {
  app.get('/tags', async () =>
    (
      await db
        .select()
        .from(tags)
        .where(isNull(tags.deletedAt))
        .orderBy(tags.name, tags.id)
    ).map(synced),
  );
  app.post('/tags', async (request, reply) => {
    const { id, ...input } = parse(tagCreate, request.body);
    const row = await write(db, (tx) =>
      mutateTag(tx, { id, action: 'create', input }),
    );
    return reply.code(201).send(row);
  });
  app.patch('/tags/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const input = parse(rename, request.body);
    return write(db, (tx) => mutateTag(tx, { id, action: 'rename', input }));
  });
  app.delete('/tags/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await write(db, (tx) => mutateTag(tx, { id, action: 'delete' }));
    return reply.code(204).send();
  });
  for (const method of ['PUT', 'DELETE'] as const) {
    app.route({
      method,
      url: '/notes/:id/tags/:tagId',
      handler: async (request, reply) => {
        const { id, tagId } = parse(noteTagParams, request.params);
        await write(db, (tx) => mutateNoteTag(tx, id, tagId, method === 'PUT'));
        return reply.code(204).send();
      },
    });
  }
  app.get('/smart-folders', async () =>
    (
      await db
        .select()
        .from(smartFolders)
        .where(isNull(smartFolders.deletedAt))
        .orderBy(smartFolders.name, smartFolders.id)
    ).map(synced),
  );
  app.get('/smart-folders/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    return synced(
      first(
        await db.select().from(smartFolders).where(activeSmartFolder(id)),
        'Smart folder',
      ),
    );
  });
  app.post('/smart-folders', async (request, reply) => {
    const { id, ...input } = parse(smartFolderCreate, request.body);
    const row = await write(db, (tx) =>
      mutateSmartFolder(tx, { id, action: 'create', input }),
    );
    return reply.code(201).send(row);
  });
  app.patch('/smart-folders/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const input = parse(smartFolderUpdate, request.body);
    return write(db, (tx) =>
      mutateSmartFolder(tx, { id, action: 'update', input }),
    );
  });
  app.delete('/smart-folders/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await write(db, (tx) => mutateSmartFolder(tx, { id, action: 'delete' }));
    return reply.code(204).send();
  });
  app.get('/settings', async (request) => {
    const [row] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, request.userId));
    return row
      ? synced(row)
      : {
          userId: request.userId,
          data: {},
          version: 0,
          serverSeq: '0',
          updatedAt: null,
          deletedAt: null,
        };
  });
  app.put('/settings', async (request) => {
    const input = parse(settingsUpdate, request.body);
    return write(db, (tx) => updateSettings(tx, request.userId, input));
  });
};
