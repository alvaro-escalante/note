import { and, eq, lte, notExists } from 'drizzle-orm';
import { storage, sweepBlobs, sweepUploads } from '../attachments/storage.js';
import { write, type Db } from './db.js';
import { purgeNotes } from '../notes/notes.js';
import { attachments, authTokens, notes, sessions } from './schema.js';

const dayMs = 86_400_000;

export const maintain = async (
  db: Db,
  now = new Date(),
  directory?: string,
) => {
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
      return {
        count: expired.length,
        retired: await purgeNotes(
          tx,
          expired.map(({ id }) => id),
        ),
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
};
