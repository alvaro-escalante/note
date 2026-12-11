import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { useRepository } from '../../../data/hooks/use-repository.js';
import type { Drafts } from '../../editor/drafts.js';
import { isBlankBody, isBlankList } from '../blank.js';

/**
 * A note or list made here and left without anything in it is not kept:
 * once it is no longer on screen it is deleted for good (Recently Deleted
 * stays clean too). Only ones this device made in this session qualify,
 * and each is read again from local storage, after its edits are saved,
 * so nothing with content is ever removed.
 */
export const useDiscardBlank = ({
  shownId,
  isList,
  fresh,
  repo,
  drafts,
  listChanged,
  notesChanged,
}: {
  /** The note or list on screen. */
  shownId?: string;
  isList: boolean;
  /** New notes and lists made on this device, not yet given any content. */
  fresh: Set<string>;
  repo: ReturnType<typeof useRepository>;
  drafts: Drafts;
  listChanged: () => void;
  notesChanged: () => void;
}) => {
  const client = useQueryClient();
  const shownRef = useRef(shownId);
  shownRef.current = shownId;
  useEffect(() => {
    if (!shownId || !fresh.has(shownId)) return;
    const id = shownId;
    return () => {
      void (async () => {
        // Let a field being left (a list's name) save first.
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (shownRef.current === id || !fresh.has(id)) return;
        if (isList) {
          const { list, items } = await repo.list!(id);
          if (list.deletedAt || !isBlankList(list.title, items.length)) {
            fresh.delete(id);
            return;
          }
          if (shownRef.current === id) return;
          fresh.delete(id);
          await repo.deleteList!(id);
          await repo.purgeList!(id);
          listChanged();
          return;
        }
        await drafts.flushAll();
        if (shownRef.current === id || drafts.get(id).pending) return;
        const note = await repo.note(id);
        if (note.deletedAt || !isBlankBody(note.body)) {
          fresh.delete(id);
          return;
        }
        if (shownRef.current === id) return;
        fresh.delete(id);
        await repo.deleteNote(id);
        await repo.purgeNote(id);
        client.removeQueries({ queryKey: ['note', id], exact: true });
        notesChanged();
      })().catch((error: unknown) =>
        console.error('Could not remove an empty note or list', error),
      );
    };
    // Runs when the shown note or list changes, not on every render.
  }, [shownId]);
};
