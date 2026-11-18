import {
  idParams,
  noteTagParams,
  rename,
  settingsUpdate,
  smartFolderCreate,
  smartFolderUpdate,
  tagCreate,
} from '@notex/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { write, type Db } from './db.js';
import { first, parse, synced } from './http.js';
import { liveNote } from './notes.js';
import { notes, noteTags, smartFolders, tags, userSettings } from './schema.js';
import { requireSection } from './sidebar.js';

const activeTag = (id: string) => and(eq(tags.id, id), isNull(tags.deletedAt));
const activeSmartFolder = (id: string) =>
  and(eq(smartFolders.id, id), isNull(smartFolders.deletedAt));

export function metadataRoutes(app: FastifyInstance, db: Db) {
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
    const input = parse(tagCreate, request.body);
    const row = await write(db, async (tx) =>
      first(await tx.insert(tags).values(input).returning(), 'Tag'),
    );
    return reply.code(201).send(synced(row));
  });
  app.patch('/tags/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const input = parse(rename, request.body);
    return write(db, async (tx) =>
      synced(
        first(
          await tx.update(tags).set(input).where(activeTag(id)).returning(),
          'Tag',
        ),
      ),
    );
  });
  for (const method of ['PUT', 'DELETE'] as const) {
    app.route({
      method,
      url: '/notes/:id/tags/:tagId',
      handler: async (request, reply) => {
        const { id, tagId } = parse(noteTagParams, request.params);
        await write(db, async (tx) => {
          first(
            await tx.select({ id: notes.id }).from(notes).where(liveNote(id)),
            'Note',
          );
          first(
            await tx.select({ id: tags.id }).from(tags).where(activeTag(tagId)),
            'Tag',
          );
          const change =
            method === 'PUT'
              ? await tx
                  .insert(noteTags)
                  .values({ noteId: id, tagId })
                  .onConflictDoNothing()
                  .returning()
              : await tx
                  .delete(noteTags)
                  .where(
                    and(eq(noteTags.noteId, id), eq(noteTags.tagId, tagId)),
                  )
                  .returning();
          // The cursor carries the note's full current tag membership, including detaches.
          if (change.length)
            await tx
              .update(notes)
              .set({ updatedAt: sql`clock_timestamp()` })
              .where(eq(notes.id, id));
        });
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
    const input = parse(smartFolderCreate, request.body);
    const row = await write(db, async (tx) => {
      await requireSection(tx, input.sectionId ?? null);
      return first(
        await tx.insert(smartFolders).values(input).returning(),
        'Smart folder',
      );
    });
    return reply.code(201).send(synced(row));
  });
  app.patch('/smart-folders/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const input = parse(smartFolderUpdate, request.body);
    return write(db, async (tx) => {
      if (input.sectionId !== undefined)
        await requireSection(tx, input.sectionId);
      return synced(
        first(
          await tx
            .update(smartFolders)
            .set(input)
            .where(activeSmartFolder(id))
            .returning(),
          'Smart folder',
        ),
      );
    });
  });
  app.delete('/smart-folders/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await write(db, async (tx) =>
      first(
        await tx
          .update(smartFolders)
          .set({ deletedAt: new Date() })
          .where(activeSmartFolder(id))
          .returning({ id: smartFolders.id }),
        'Smart folder',
      ),
    );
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
    const { data } = parse(settingsUpdate, request.body);
    return write(db, async (tx) =>
      synced(
        first(
          await tx
            .insert(userSettings)
            .values({ userId: request.userId, data })
            .onConflictDoUpdate({ target: userSettings.userId, set: { data } })
            .returning(),
          'Settings',
        ),
      ),
    );
  });
}
