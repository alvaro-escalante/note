import type {
  BulkNoteOperation,
  NoteSummary,
} from '../../../data/repository.js';
import type { useRepository } from '../../../data/hooks/use-repository.js';
import { isLockedBody } from '../../lock/crypto.js';
import type { NoteBody } from '@note/shared';

type Repository = ReturnType<typeof useRepository>;

const applyOne = (repo: Repository, operation: BulkNoteOperation) => {
  switch (operation.action) {
    case 'move':
      return repo.updateNote(operation.id, { folderId: operation.folderId });
    case 'pin':
      return repo.updateNote(operation.id, { pinned: operation.pinned });
    case 'position':
      return repo.updateNote(operation.id, { position: operation.position });
    case 'delete':
      return repo.deleteNote(operation.id);
    case 'restore':
      return repo.restoreNote(operation.id);
    default:
      return repo.purgeNote(operation.id);
  }
};

/** Saved together where the store allows (one local transaction). */
export const applyBulk = async (
  repo: Repository,
  operations: BulkNoteOperation[],
) => {
  if (repo.bulkNotes) await repo.bulkNotes(operations);
  else for (const operation of operations) await applyOne(repo, operation);
};

/** How many of these notes are locked, the open one included. */
export const lockedCount = (
  notes: readonly NoteSummary[],
  open?: { id: string; body: NoteBody },
) =>
  notes.filter(
    (note) =>
      note.locked === true || (open?.id === note.id && isLockedBody(open.body)),
  ).length;

/**
 * The note to show after `id` goes, in the list as it was: the next one
 * down, or else the one above, skipping the others removed with it.
 */
export const noteAfter = (
  list: readonly NoteSummary[],
  id: string,
  removed: ReadonlySet<string>,
) => {
  const index = list.findIndex((note) => note.id === id);
  if (index < 0) return undefined;
  const left = (note: NoteSummary) => !removed.has(note.id);
  return (
    list.slice(index + 1).find(left) ??
    list.slice(0, index).reverse().find(left)
  );
};
