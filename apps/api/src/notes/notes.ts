import {
  idParams,
  isLockedNoteBody,
  noteCreate,
  noteList,
  noteUpdate,
  page,
  searchQuery,
  type NoteBody,
  type NoteList,
  type SmartFilter,
  type SyncOperation,
} from '@note/shared';
import {
  and,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { write, type Db, type Tx } from '../database/db.js';
import { first, HttpError, parse, synced } from '../server/http.js';
import { clampEditTime, derive } from './note-content.js';
import {
  attachments,
  folders,
  noteLinks,
  noteRevisions,
  notes,
  noteTags,
  purgedNotes,
  smartFolders,
} from '../database/schema.js';
import { requireFolder } from '../sidebar/sidebar.js';

const revisionLimit = 20;
const burstMs = 30_000;
export const liveNote = (id: string) =>
  and(eq(notes.id, id), isNull(notes.deletedAt));
const noteSummary = {
  id: notes.id,
  folderId: notes.folderId,
  title: notes.title,
  preview: sql<string>`left(${notes.bodyText}, 160)`,
  bodyHash: notes.bodyHash,
  pinned: notes.pinned,
  position: notes.position,
  createdAt: notes.createdAt,
  editedAt: notes.editedAt,
  updatedAt: notes.updatedAt,
  deletedAt: notes.deletedAt,
  version: notes.version,
  serverSeq: notes.serverSeq,
  tagIds: sql<string[]>`(
    select coalesce(jsonb_agg(${noteTags.tagId} order by ${noteTags.tagId}), '[]'::jsonb)
    from ${noteTags} where ${noteTags.noteId} = ${notes.id}
  )`,
};
export const noteDetail = {
  ...noteSummary,
  body: notes.body,
  bodyText: notes.bodyText,
};

const matchTag = (db: Db, tag: string) => {
  return exists(
    db
      .select({ tagId: noteTags.tagId })
      .from(noteTags)
      .where(and(eq(noteTags.noteId, notes.id), eq(noteTags.tagId, tag))),
  );
};

const sortBy = {
  edited: desc(notes.editedAt),
  created: desc(notes.createdAt),
  title: notes.title,
};
const tsQuery = (text: string) =>
  sql`websearch_to_tsquery('simple'::regconfig, ${text})`;
const matchText = (query: SQL) => sql`${notes.searchVector} @@ ${query}`;

const listNotes = async (db: Db, input: NoteList, filter?: SmartFilter) => {
  const { sectionId, folderId, tagId, pinned, deleted, sort, limit, offset } =
    input;
  const where: (SQL | undefined)[] = [
    deleted ? isNotNull(notes.deletedAt) : isNull(notes.deletedAt),
  ];
  if (sectionId !== undefined)
    where.push(
      sectionId === null
        ? isNull(folders.sectionId)
        : eq(folders.sectionId, sectionId),
    );
  if (folderId !== undefined)
    where.push(
      folderId === null ? isNull(notes.folderId) : eq(notes.folderId, folderId),
    );
  if (tagId) where.push(matchTag(db, tagId));
  if (pinned !== undefined) where.push(eq(notes.pinned, pinned));
  if (filter?.pinned !== undefined) where.push(eq(notes.pinned, filter.pinned));
  for (const tag of new Set(filter?.tags)) where.push(matchTag(db, tag));
  if (filter?.text) where.push(matchText(tsQuery(filter.text)));
  if (filter?.created?.from)
    where.push(gte(notes.createdAt, new Date(filter.created.from)));
  if (filter?.created?.to)
    where.push(lte(notes.createdAt, new Date(filter.created.to)));
  if (filter?.edited?.from)
    where.push(gte(notes.editedAt, new Date(filter.edited.from)));
  if (filter?.edited?.to)
    where.push(lte(notes.editedAt, new Date(filter.edited.to)));
  return (
    await db
      .select(noteSummary)
      .from(notes)
      .leftJoin(folders, eq(notes.folderId, folders.id))
      .where(and(...where))
      .orderBy(sortBy[sort], notes.id)
      .limit(limit)
      .offset(offset)
  ).map(synced);
};

const newestRevisions = [desc(noteRevisions.createdAt), desc(noteRevisions.id)];

const insertRevision = async (
  tx: Tx,
  noteId: string,
  body: NoteBody,
  editedAt: Date,
  superseded = false,
) => {
  await tx.insert(noteRevisions).values({ noteId, body, editedAt, superseded });
  const overflow = tx
    .select({ id: noteRevisions.id })
    .from(noteRevisions)
    .where(eq(noteRevisions.noteId, noteId))
    .orderBy(...newestRevisions)
    .offset(revisionLimit);
  await tx
    .delete(noteRevisions)
    .where(sql`${noteRevisions.id} in (${overflow})`);
};

// A locked note's body is ciphertext (the web app's lock/crypto.ts). Once a
// note is locked, its older plain-text revisions are deleted, so the server
// keeps no readable copy of it.
const isLocked = isLockedNoteBody;
const purgePlainRevisions = async (tx: Tx, noteId: string) => {
  await tx
    .delete(noteRevisions)
    .where(
      and(
        eq(noteRevisions.noteId, noteId),
        sql`not coalesce(${noteRevisions.body} -> 'attrs' ? 'locked', false)`,
      ),
    );
};

const recordSave = async (
  tx: Tx,
  noteId: string,
  body: NoteBody,
  links: string[],
  editedAt: Date,
  now: Date,
) => {
  await tx.delete(noteLinks).where(eq(noteLinks.fromNoteId, noteId));
  const targets = links.filter((target) => target !== noteId);
  if (targets.length) {
    await tx
      .insert(noteLinks)
      .values(
        targets.map((target) => ({ fromNoteId: noteId, toNoteId: target })),
      );
  }
  const [last] = await tx
    .select({ id: noteRevisions.id, createdAt: noteRevisions.createdAt })
    .from(noteRevisions)
    .where(
      and(
        eq(noteRevisions.noteId, noteId),
        eq(noteRevisions.superseded, false),
      ),
    )
    .orderBy(...newestRevisions)
    .limit(1);
  if (last && now.getTime() - last.createdAt.getTime() < burstMs) {
    await tx
      .update(noteRevisions)
      .set({ body, editedAt })
      .where(eq(noteRevisions.id, last.id));
  } else {
    await insertRevision(tx, noteId, body, editedAt);
  }
};

export const readNote = async (db: Db | Tx, id: string) => {
  return synced(
    first(
      await db.select(noteDetail).from(notes).where(eq(notes.id, id)),
      'Note',
    ),
  );
};

type NoteMutation =
  | Omit<
      Extract<SyncOperation, { kind: 'note'; action: 'create' }>,
      'opId' | 'kind'
    >
  | Omit<
      Extract<SyncOperation, { kind: 'note'; action: 'update' }>,
      'opId' | 'kind'
    >
  | { id: string; action: 'delete' | 'restore' | 'purge' };

/**
 * Removes notes for good, leaving a tombstone so other devices drop them
 * too. Returns the attachment hashes whose bytes may now be unreferenced;
 * maintenance sweeps those files.
 */
export const purgeNotes = async (tx: Tx, ids: string[]) => {
  if (!ids.length) return [];
  const retired = await tx
    .delete(attachments)
    .where(inArray(attachments.noteId, ids))
    .returning({ sha256: attachments.sha256 });
  await tx.delete(noteLinks).where(inArray(noteLinks.toNoteId, ids));
  await tx.insert(purgedNotes).values(ids.map((id) => ({ id })));
  await tx.delete(notes).where(inArray(notes.id, ids));
  return retired.map(({ sha256 }) => sha256);
};

export const mutateNote = async (
  tx: Tx,
  op: NoteMutation,
  preserveDisplaced = false,
) => {
  const { id } = op;
  if (op.action === 'create') {
    const { editedAt, body, folderId, pinned, position } = op.input;
    const { links, ...derived } = derive(body);
    if (
      (
        await tx
          .select({ id: purgedNotes.id })
          .from(purgedNotes)
          .where(eq(purgedNotes.id, id))
      ).length
    ) {
      throw new HttpError(409, 'Note ID was permanently deleted');
    }
    await requireFolder(tx, folderId ?? null);
    const now = new Date();
    const editTime = clampEditTime(editedAt, now);
    await tx.insert(notes).values({
      id,
      body,
      folderId,
      pinned,
      position,
      editedAt: editTime,
      ...derived,
    });
    await recordSave(tx, id, body, links, editTime, now);
    return { row: await readNote(tx, id) };
  }
  if (op.action === 'update') {
    const { input } = op;
    const current = first(
      await tx.select(noteDetail).from(notes).where(liveNote(id)),
      'Note',
    );
    // A locked note never turns back into plain text by an ordinary edit,
    // however new: only Remove Lock may do that. The edit is dropped, not
    // kept as a revision, so no plain text is stored.
    if (
      input.body &&
      isLocked(current.body) &&
      !isLocked(input.body) &&
      !input.unlock
    )
      return { row: synced(current), conflict: 'locked' as const };
    const now = new Date();
    const body = input.body ?? current.body;
    const { links, ...derived } = derive(body);
    const incomingTime = input.editedAt
      ? clampEditTime(input.editedAt, now)
      : current.editedAt;
    // Only a new body can change it. A move, pin or drag sends none, so it
    // never meets the stale-body check below, even when the stored hash was
    // made differently (a body saved by an older server).
    const changed =
      input.body !== undefined && derived.bodyHash !== current.bodyHash;
    if (
      changed &&
      (incomingTime < current.editedAt ||
        (incomingTime.getTime() === current.editedAt.getTime() &&
          derived.bodyHash < current.bodyHash))
    ) {
      await insertRevision(tx, id, body, incomingTime, true);
      if (isLocked(current.body)) await purgePlainRevisions(tx, id);
      return { row: synced(current), conflict: true };
    }
    const folderId =
      input.folderId === undefined ? current.folderId : input.folderId;
    const pinned = input.pinned ?? current.pinned;
    // Editing a note puts it back on top in manual order: it loses its
    // dragged place and sorts with the newest unplaced notes.
    const position =
      input.position !== undefined
        ? input.position
        : changed
          ? null
          : current.position;
    if (
      !changed &&
      folderId === current.folderId &&
      pinned === current.pinned &&
      position === current.position
    )
      return { row: synced(current) };
    await requireFolder(tx, folderId);
    const editedAt = changed ? incomingTime : current.editedAt;
    await tx
      .update(notes)
      .set({
        body,
        ...derived,
        folderId,
        pinned,
        position,
        editedAt,
      })
      .where(eq(notes.id, id));
    // Sync supplies no base revision. Keep a displaced body independently
    // of the ordinary burst revision, which could be overwritten by this save.
    if (changed && preserveDisplaced)
      await insertRevision(tx, id, current.body, current.editedAt, true);
    // A drag only moves the note: no revision for an unchanged body.
    if (changed || folderId !== current.folderId || pinned !== current.pinned)
      await recordSave(tx, id, body, links, editedAt, now);
    if (isLocked(body)) await purgePlainRevisions(tx, id);
    return { row: await readNote(tx, id) };
  }
  const note = await readNote(tx, id);
  if (op.action === 'purge') {
    if (!note.deletedAt)
      throw new HttpError(409, 'Only a deleted note can be deleted for good');
    await purgeNotes(tx, [id]);
    return { row: note, purged: true as const };
  }
  if (op.action === 'delete' && !note.deletedAt) {
    await tx
      .update(notes)
      .set({ deletedAt: new Date() })
      .where(eq(notes.id, id));
  } else if (op.action === 'restore' && note.deletedAt) {
    await tx.update(notes).set({ deletedAt: null }).where(eq(notes.id, id));
  } else {
    return { row: note };
  }
  return { row: await readNote(tx, id) };
};

export const noteRoutes = (app: FastifyInstance, db: Db) => {
  app.get('/notes', async (request) =>
    listNotes(db, parse(noteList, request.query)),
  );
  app.get('/notes/:id', async (request) =>
    readNote(db, parse(idParams, request.params).id),
  );
  app.post('/notes', async (request, reply) => {
    const { id, ...input } = parse(noteCreate, request.body);
    const { row } = await write(db, (tx) =>
      mutateNote(tx, { id, action: 'create', input }),
    );
    return reply.code(201).send(row);
  });
  app.patch('/notes/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const input = parse(noteUpdate, request.body);
    return (
      await write(db, (tx) => mutateNote(tx, { id, action: 'update', input }))
    ).row;
  });
  app.delete('/notes/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await write(db, (tx) => mutateNote(tx, { id, action: 'delete' }));
    return reply.code(204).send();
  });
  app.post('/notes/:id/purge', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await write(db, (tx) => mutateNote(tx, { id, action: 'purge' }));
    return reply.code(204).send();
  });
  app.post('/notes/:id/restore', async (request) => {
    const { id } = parse(idParams, request.params);
    return (await write(db, (tx) => mutateNote(tx, { id, action: 'restore' })))
      .row;
  });
  app.get('/notes/:id/backlinks', async (request) => {
    const { id } = parse(idParams, request.params);
    const { limit, offset } = parse(page, request.query);
    first(
      await db.select({ id: notes.id }).from(notes).where(liveNote(id)),
      'Note',
    );
    return (
      await db
        .select(noteSummary)
        .from(notes)
        .innerJoin(noteLinks, eq(noteLinks.fromNoteId, notes.id))
        .where(and(eq(noteLinks.toNoteId, id), isNull(notes.deletedAt)))
        .orderBy(desc(notes.editedAt), notes.id)
        .limit(limit)
        .offset(offset)
    ).map(synced);
  });
  app.get('/search', async (request) => {
    const { q, limit, offset } = parse(searchQuery, request.query);
    const query = tsQuery(q);
    const rank = sql<number>`ts_rank_cd(${notes.searchVector}, ${query})`;
    const snippet = sql<string>`ts_headline('simple'::regconfig, ${notes.bodyText}, ${query},
      'StartSel=[[, StopSel=]], MinWords=8, MaxWords=24, MaxFragments=2')`;
    return (
      await db
        .select({ ...noteSummary, rank, snippet })
        .from(notes)
        .where(and(isNull(notes.deletedAt), matchText(query)))
        .orderBy(desc(rank), desc(notes.editedAt), notes.id)
        .limit(limit)
        .offset(offset)
    ).map(synced);
  });
  app.get('/smart-folders/:id/notes', async (request) => {
    const { id } = parse(idParams, request.params);
    const paging = parse(page, request.query);
    const folder = first(
      await db
        .select()
        .from(smartFolders)
        .where(and(eq(smartFolders.id, id), isNull(smartFolders.deletedAt))),
      'Smart folder',
    );
    return listNotes(
      db,
      { ...paging, sort: 'edited', deleted: false },
      folder.filter,
    );
  });
};
