import { useEffect, useState } from 'react';
import { type AttachmentEntry } from '../service.js';
import { isLockedBody } from '../../lock/crypto.js';

/**
 * The attachments that a note still shows. A file removed from a note stays
 * stored (an older revision can bring it back) but leaves this list. Uploads
 * in progress and locked notes, whose text can't be read, keep theirs.
 */
export const useStillAttached = (
  entries: AttachmentEntry[] | undefined,
  noteBody?: (noteId: string) => Promise<unknown>,
) => {
  const [bodies, setBodies] = useState<{
    key: string;
    text: Map<string, string | undefined>;
  }>();
  const noteIds = [...new Set(entries?.map(({ item }) => item.noteId))].sort();
  const key = entries
    ? `${noteIds.join()}|${entries.map(({ item }) => item.id).join()}`
    : '';
  useEffect(() => {
    if (!noteBody || !entries) return;
    let current = true;
    void Promise.all(
      noteIds.map(async (id) => {
        try {
          const body = await noteBody(id);
          return [
            id,
            isLockedBody(body as never) ? undefined : JSON.stringify(body),
          ] as const;
        } catch {
          return [id, undefined] as const;
        }
      }),
    ).then((pairs) => {
      if (current) setBodies({ key, text: new Map(pairs) });
    });
    return () => {
      current = false;
    };
    // The key covers every note and attachment in the list.
  }, [key, noteBody]);
  if (!entries) return undefined;
  if (!noteBody) return entries;
  if (bodies?.key !== key) return undefined;
  return entries.filter(({ item, available }) => {
    const text = bodies.text.get(item.noteId);
    return !available || text === undefined || text.includes(item.id);
  });
};
