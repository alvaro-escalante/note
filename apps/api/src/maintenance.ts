import { and, eq, inArray, lte, notExists } from 'drizzle-orm';
import { storage, sweepBlobs, sweepUploads } from './attachments-storage.js';
import { write, type Db } from './db.js';
import {
  attachments,
  authTokens,
  noteLinks,
  notes,
  purgedNotes,
  sessions,
} from './schema.js';

const dayMs = 86_400_000;

export async function maintain(db: Db, now = new Date(), directory?: string) {
  const store = directory === undefined ? undefined : storage(directory);
  if (store) await store.prepare();
  const cutoff = new Date(now.getTime() - 30 * dayMs);
  const { count, retired } = await write(db, async (tx) => {
    // Callers without a configured store cannot retire attachment bytes.
    const expired = await tx
      .select({ id: notes.id })
      .from(notes)
      .where(
        and(
          lte(notes.deletedAt, cutoff),
          store
            ? undefined
            : notExists(
                tx
                  .select({ id: attachments.id })
                  .from(attachments)
                  .where(eq(attachments.noteId, notes.id)),
              ),
        ),
      )
      .orderBy(notes.deletedAt, notes.id)
      .limit(500);
    if (expired.length) {
      const ids = expired.map(({ id }) => id);
      const retired = store
        ? await tx
            .delete(attachments)
            .where(inArray(attachments.noteId, ids))
            .returning({ sha256: attachments.sha256 })
        : [];
      await tx.delete(noteLinks).where(inArray(noteLinks.toNoteId, ids));
      await tx.insert(purgedNotes).values(expired);
      await tx.delete(notes).where(inArray(notes.id, ids));
      return {
        count: expired.length,
        retired: retired.map(({ sha256 }) => sha256),
      };
    }
    return { count: 0, retired: [] };
  });
  await db.delete(sessions).where(lte(sessions.expiresAt, now));
  await db.delete(authTokens).where(lte(authTokens.expiresAt, now));
  if (store) {
    await sweepUploads(db, store, now);
    await sweepBlobs(db, store, now, retired);
  }
  return count;
}
