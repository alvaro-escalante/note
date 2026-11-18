import { and, eq, inArray, lte, notExists } from 'drizzle-orm';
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

export async function maintain(db: Db, now = new Date()) {
  const cutoff = new Date(now.getTime() - 30 * dayMs);
  const count = await write(db, async (tx) => {
    // Phase 3 must retire attachment metadata and disk bytes before these notes can be purged.
    const expired = await tx
      .select({ id: notes.id })
      .from(notes)
      .where(
        and(
          lte(notes.deletedAt, cutoff),
          notExists(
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
      await tx.delete(noteLinks).where(inArray(noteLinks.toNoteId, ids));
      await tx.insert(purgedNotes).values(expired);
      await tx.delete(notes).where(inArray(notes.id, ids));
    }
    return expired.length;
  });
  await db.delete(sessions).where(lte(sessions.expiresAt, now));
  await db.delete(authTokens).where(lte(authTokens.expiresAt, now));
  return count;
}
