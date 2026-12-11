import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Note } from '../../data/repository.js';
import { useRepository } from '../../data/hooks/use-repository.js';
import { useSync, type SyncRuntime } from '../../data/hooks/use-sync.js';
import { newDrafts } from '../../features/editor/drafts.js';

/**
 * Saving and syncing: the drafts that hold unsaved edits, the sync engine,
 * and the cache updates every save makes.
 */
export const useNoteStore = ({
  runtime,
  uploads,
}: {
  runtime?: SyncRuntime;
  uploads?: (signal: AbortSignal) => Promise<void>;
}) => {
  const repo = useRepository();
  const client = useQueryClient();
  const updateLists = useCallback(() => {
    for (const key of ['notes', 'search', 'link-picker', 'backlinks'])
      void client.invalidateQueries({ queryKey: [key] });
  }, [client]);
  const [noteSaved] = useState(() => (note: Note) => {
    const queryKey = ['note', note.id];
    // A liveQuery-triggered read may have captured the pre-save body.
    void client.cancelQueries({ queryKey, exact: true });
    client.setQueryData<Note>(queryKey, (cached) =>
      !cached || BigInt(note.serverSeq) >= BigInt(cached.serverSeq)
        ? note
        : cached,
    );
    if (runtime) {
      client.setQueryData(['note-pending', note.id], true);
      void client.invalidateQueries({ queryKey, exact: true });
    }
    updateLists();
  });
  const [drafts] = useState(() =>
    newDrafts(
      repo,
      noteSaved,
      (at) =>
        window.dispatchEvent(new CustomEvent('notex-edit', { detail: at })),
      runtime?.recoveryPrefix,
    ),
  );
  const {
    engine,
    state: sync,
    storageWarning,
  } = useSync(runtime, uploads, drafts.flushAll);
  const flush = useCallback(async () => {
    await drafts.flushAll();
    void engine?.flush();
  }, [drafts, engine]);
  return {
    updateLists,
    noteSaved,
    drafts,
    engine,
    sync,
    storageWarning,
    flush,
  };
};
