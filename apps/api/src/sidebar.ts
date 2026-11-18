import {
  folderCreate,
  folderPlacement,
  idParams,
  rename,
  reorder,
  sectionCreate,
} from '@notex/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { write, type Db, type Tx } from './db.js';
import { first, HttpError, parse, synced } from './http.js';
import { folders, notes, sections, smartFolders } from './schema.js';

const activeSection = (id: string) =>
  and(eq(sections.id, id), isNull(sections.deletedAt));
export const activeFolder = (id: string) =>
  and(eq(folders.id, id), isNull(folders.deletedAt));

export async function requireSection(tx: Tx, id: string | null) {
  if (id)
    first(
      await tx
        .select({ id: sections.id })
        .from(sections)
        .where(activeSection(id)),
      'Section',
    );
}

export async function requireFolder(tx: Tx, id: string | null) {
  if (id)
    first(
      await tx.select({ id: folders.id }).from(folders).where(activeFolder(id)),
      'Folder',
    );
}

async function placement(
  tx: Tx,
  parentId: string | null,
  sectionId?: string | null,
) {
  if (parentId) {
    const parent = first(
      await tx.select().from(folders).where(activeFolder(parentId)),
      'Parent folder',
    );
    if (sectionId !== undefined && sectionId !== parent.sectionId) {
      throw new HttpError(400, 'Parent folder belongs to a different section');
    }
    return { parentId, sectionId: parent.sectionId };
  }
  await requireSection(tx, sectionId ?? null);
  return { parentId, sectionId: sectionId ?? null };
}

type Folder = ReturnType<typeof synced<typeof folders.$inferSelect>>;
type FolderNode = Folder & { children: FolderNode[] };

export function sidebarRoutes(app: FastifyInstance, db: Db) {
  app.get('/sections', async () =>
    (
      await db
        .select()
        .from(sections)
        .where(isNull(sections.deletedAt))
        .orderBy(sections.position, sections.id)
    ).map(synced),
  );
  app.post('/sections', async (request, reply) => {
    const input = parse(sectionCreate, request.body);
    const row = await write(db, async (tx) =>
      first(await tx.insert(sections).values(input).returning(), 'Section'),
    );
    return reply.code(201).send(synced(row));
  });
  app.patch('/sections/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const input = parse(rename, request.body);
    return write(db, async (tx) =>
      synced(
        first(
          await tx
            .update(sections)
            .set(input)
            .where(activeSection(id))
            .returning(),
          'Section',
        ),
      ),
    );
  });
  app.patch('/sections/:id/reorder', async (request) => {
    const { id } = parse(idParams, request.params);
    const input = parse(reorder, request.body);
    return write(db, async (tx) =>
      synced(
        first(
          await tx
            .update(sections)
            .set(input)
            .where(activeSection(id))
            .returning(),
          'Section',
        ),
      ),
    );
  });
  app.delete('/sections/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await write(db, async (tx) => {
      first(
        await tx
          .update(sections)
          .set({ deletedAt: new Date() })
          .where(activeSection(id))
          .returning({ id: sections.id }),
        'Section',
      );
      await tx
        .update(folders)
        .set({ sectionId: null })
        .where(eq(folders.sectionId, id));
      await tx
        .update(smartFolders)
        .set({ sectionId: null })
        .where(eq(smartFolders.sectionId, id));
    });
    return reply.code(204).send();
  });
  app.get('/folders', async () => {
    const rows = await db
      .select()
      .from(folders)
      .where(isNull(folders.deletedAt))
      .orderBy(folders.position, folders.id);
    const nodes = new Map<string, FolderNode>(
      rows.map((row) => [row.id, { ...synced(row), children: [] }]),
    );
    const roots: FolderNode[] = [];
    for (const node of nodes.values()) {
      const parent = node.parentId && nodes.get(node.parentId);
      if (parent) parent.children.push(node);
      else roots.push(node);
    }
    return roots;
  });
  app.post('/folders', async (request, reply) => {
    const { parentId, sectionId, ...input } = parse(folderCreate, request.body);
    const result = await write(db, async (tx) => {
      const target = await placement(tx, parentId ?? null, sectionId);
      return first(
        await tx
          .insert(folders)
          .values({ ...input, ...target })
          .returning(),
        'Folder',
      );
    });
    return reply.code(201).send(synced(result));
  });
  app.patch('/folders/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const input = parse(rename, request.body);
    return write(db, async (tx) =>
      synced(
        first(
          await tx
            .update(folders)
            .set(input)
            .where(activeFolder(id))
            .returning(),
          'Folder',
        ),
      ),
    );
  });
  app.patch('/folders/:id/reorder', async (request) => {
    const { id } = parse(idParams, request.params);
    const input = parse(reorder, request.body);
    return write(db, async (tx) =>
      synced(
        first(
          await tx
            .update(folders)
            .set(input)
            .where(activeFolder(id))
            .returning(),
          'Folder',
        ),
      ),
    );
  });
  app.patch('/folders/:id/move', async (request) => {
    const { id } = parse(idParams, request.params);
    const input = parse(folderPlacement, request.body);
    return write(db, async (tx) => {
      const current = first(
        await tx.select().from(folders).where(activeFolder(id)),
        'Folder',
      );
      const target = await placement(tx, input.parentId, input.sectionId);
      const live = await tx
        .select({ id: folders.id, parentId: folders.parentId })
        .from(folders)
        .where(isNull(folders.deletedAt));
      const children = new Map<string, string[]>();
      for (const row of live) {
        if (!row.parentId) continue;
        const siblings = children.get(row.parentId) ?? [];
        siblings.push(row.id);
        children.set(row.parentId, siblings);
      }
      const subtree = new Set([id]);
      for (const ancestor of subtree) {
        for (const child of children.get(ancestor) ?? []) subtree.add(child);
      }
      if (target.parentId && subtree.has(target.parentId)) {
        throw new HttpError(400, 'Cannot move a folder into its own subtree');
      }
      const moved = first(
        await tx
          .update(folders)
          .set(target)
          .where(activeFolder(id))
          .returning(),
        'Folder',
      );
      subtree.delete(id);
      if (target.sectionId !== current.sectionId && subtree.size) {
        await tx
          .update(folders)
          .set({ sectionId: target.sectionId })
          .where(inArray(folders.id, [...subtree]));
      }
      return synced(moved);
    });
  });
  app.delete('/folders/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await write(db, async (tx) => {
      const row = first(
        await tx
          .update(folders)
          .set({ deletedAt: new Date() })
          .where(activeFolder(id))
          .returning(),
        'Folder',
      );
      await tx
        .update(folders)
        .set({ parentId: row.parentId })
        .where(and(eq(folders.parentId, id), isNull(folders.deletedAt)));
      await tx
        .update(notes)
        .set({ folderId: row.parentId })
        .where(eq(notes.folderId, id));
    });
    return reply.code(204).send();
  });
}
