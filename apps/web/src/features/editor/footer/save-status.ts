import type { SyncState } from '../../../data/sync-engine.js';
import type { SaveStatus } from './note-footer.js';

/** The open note's footer status, from sync and its unsynced edits. */
export const saveStatusOf = (
  sync: SyncState,
  noteId: string | undefined,
  pending: boolean | undefined,
): SaveStatus => {
  if (sync.status === 'offline') return 'offline';
  if (sync.status === 'error' || sync.status === 'auth') return 'error';
  if (noteId && sync.pushingNoteId === noteId) return 'saving';
  return pending ? 'local' : 'saved';
};
