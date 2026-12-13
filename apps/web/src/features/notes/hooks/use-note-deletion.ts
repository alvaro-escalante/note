import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import type {
  BulkNoteOperation,
  Note,
  NoteSummary,
} from '../../../data/repository.js';
import { useRepository } from '../../../data/hooks/use-repository.js';
import { usePanes } from '../../../app/panes.js';
import { isPhoneLayout } from '../../../shared/layout.js';
import type { Drafts } from '../../editor/drafts.js';
import { unlockKey, type LockVerifier } from '../../lock/crypto.js';
import type { Scope } from '../../sidebar/model.js';
import { lockedCount, noteAfter } from '../selection/bulk.js';
import type { DeleteRequest } from '../menu/confirm-delete.js';
import { notePath } from '../new-note.js';

/**
 * Deleting notes, always asked first (menus, right-click, keyboard):
 * `requestDelete` fills in the confirm dialog's `deleteRequest`.
 */
export const useNoteDeletion = ({
  run,
  mutateNote,
  bulkNotes,
  drafts,
  setPicked,
  openId,
  rows,
  activeNote,
  lockVerifier,
}: {
  run: (operation: () => Promise<unknown>) => void;
  /** Runs a change to one note once its edits are saved. */
  mutateNote: (note: NoteSummary, operation: () => Promise<unknown>) => void;
  bulkNotes: (operations: BulkNoteOperation[]) => Promise<void>;
  drafts: Drafts;
  setPicked: (picked: ReadonlySet<string>) => void;
  /** The note on screen. */
  openId: RefObject<string | undefined>;
  /** The notes column as shown. */
  rows: RefObject<NoteSummary[]>;
  activeNote: RefObject<Note | undefined>;
  lockVerifier?: LockVerifier;
}) => {
  const repo = useRepository();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest>();
  const verifyLock = async (password: string) =>
    !!lockVerifier && !!(await unlockKey(lockVerifier, password));
  /**
   * Moves these notes to Recently Deleted, edits saved first, and leaves
   * the open one if it goes (a folder's Delete all notes).
   */
  const removeNotes = async (ids: readonly string[]) => {
    if (!ids.length) return;
    for (const id of ids) await drafts.flush(id);
    await bulkNotes(ids.map((id) => ({ id, action: 'delete' as const })));
    if (openId.current && ids.includes(openId.current)) {
      navigate('/app', { replace: true });
      usePanes.getState().show('list');
    }
  };
  // Every delete path asks first (menus, right-click, keyboard).
  const requestDelete = (targets: NoteSummary[], permanent = false) => {
    if (!targets.length) return;
    // Deleting a locked note asks for the lock password, even when it is
    // open: one ask covers the whole batch.
    const locked = lockedCount(targets, activeNote.current);
    // For good: from Recently Deleted, or straight away (Delete Immediately),
    // which moves the notes there first and purges them in the same save, so
    // the server and other devices drop them and their attachments as when
    // Recently Deleted is emptied.
    const purge = (alreadyDeleted: boolean) => {
      setPicked(new Set());
      const removed = new Set(targets.map(({ id }) => id));
      run(async () => {
        if (!alreadyDeleted)
          for (const { id } of targets) await drafts.flush(id);
        await bulkNotes(
          targets.flatMap(({ id }) => [
            ...(alreadyDeleted ? [] : [{ id, action: 'delete' as const }]),
            { id, action: 'purge' as const },
          ]),
        );
        if (openId.current && removed.has(openId.current)) {
          navigate('/app', { replace: true });
          usePanes.getState().show('list');
        }
      });
    };
    setDeleteRequest({
      titles: targets.map((note) => note.title),
      permanent,
      locked,
      verify: verifyLock,
      confirmPermanent: () => purge(false),
      confirm: () => {
        if (permanent) return purge(true);
        setPicked(new Set());
        if (targets.length > 1) {
          const removed = new Set(targets.map(({ id }) => id));
          run(async () => {
            await bulkNotes(
              targets.map(({ id }) => ({ id, action: 'delete' as const })),
            );
            if (openId.current && removed.has(openId.current))
              navigate('/app', { replace: true });
          });
          return;
        }
        // The list as it was: the next note down, or else the one above.
        const list = rows.current;
        const removed = new Set(targets.map(({ id }) => id));
        for (const note of targets)
          mutateNote(note, async () => {
            await repo.deleteNote(note.id);
            // Cached lists must not offer it as a view's first note.
            client.setQueriesData<NoteSummary[]>(
              {
                queryKey: ['notes'],
                predicate: ({ queryKey }) =>
                  (queryKey[1] as Partial<Scope> | undefined)?.kind !== 'trash',
              },
              (cached) => cached?.filter(({ id }) => id !== note.id),
            );
            if (openId.current !== note.id) return;
            const next = noteAfter(list, note.id, removed);
            if (next && !isPhoneLayout())
              navigate(notePath(next.id), { replace: true });
            else {
              navigate('/app', { replace: true });
              usePanes.getState().show('list');
            }
          });
      },
    });
  };
  const requestDeleteRef = useRef(requestDelete);
  requestDeleteRef.current = requestDelete;
  return {
    deleteRequest,
    setDeleteRequest,
    requestDelete,
    requestDeleteRef,
    removeNotes,
    verifyLock,
  };
};
