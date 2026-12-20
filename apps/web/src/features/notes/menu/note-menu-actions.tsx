import { useQueryClient } from '@tanstack/react-query';
import type { NoteSummary } from '../../../data/repository.js';
import { useRepository } from '../../../data/hooks/use-repository.js';
import { copyToClipboard } from '../../../platform/clipboard.js';
import { notePath } from '../new-note.js';
import { NoteActions } from './note-actions.js';
import { NoteTags } from '../list/note-tags.js';

/** A note's menu (notes column and editor): its actions, then its tags. */
export const NoteMenuActions = ({
  note,
  folders,
  tags,
  disabled,
  locked,
  toggleLock,
  encrypted,
  run,
  mutateNote,
  lockNote,
  removeLock,
  closeMenu,
  newNote,
  requestDelete,
  showRestored,
}: {
  note: NoteSummary;
  folders: Parameters<typeof NoteActions>[0]['folders'];
  tags: Parameters<typeof NoteTags>[0]['tags'];
  disabled: boolean;
  /** Read only on this device. */
  locked: boolean;
  toggleLock: () => void;
  /** Locked with the lock password. */
  encrypted: boolean;
  run: (operation: () => Promise<unknown>) => void;
  /** Runs a change to the note once its edits are saved. */
  mutateNote: (note: NoteSummary, operation: () => Promise<unknown>) => void;
  lockNote: (id: string) => Promise<void>;
  removeLock: (id: string) => Promise<void>;
  closeMenu: () => void;
  newNote: () => void;
  requestDelete: (notes: NoteSummary[], permanent?: boolean) => void;
  /** Opens a restored note in its folder. */
  showRestored?: (note: NoteSummary) => void;
}) => {
  const repo = useRepository();
  const client = useQueryClient();
  const change = (operation: () => Promise<unknown>) =>
    mutateNote(note, operation);
  return (
    <>
      <NoteActions
        note={note}
        folders={folders}
        disabled={disabled}
        locked={locked}
        toggleLock={toggleLock}
        encrypted={encrypted}
        toggleEncryption={(wasEncrypted) => {
          run(() => (wasEncrypted ? removeLock(note.id) : lockNote(note.id)));
        }}
        newNote={() => {
          closeMenu();
          newNote();
        }}
        copyLink={() => {
          closeMenu();
          run(async () => {
            await copyToClipboard(
              new URL(notePath(note.id), window.location.href).href,
            );
          });
        }}
        pin={() => {
          // Stays open, like the switches, so the new state shows.
          change(() => repo.updateNote(note.id, { pinned: !note.pinned }));
        }}
        move={(folderId) => {
          closeMenu();
          change(() => repo.updateNote(note.id, { folderId }));
        }}
        remove={() => {
          closeMenu();
          if (note.deletedAt)
            change(async () => {
              await repo.restoreNote(note.id);
              showRestored?.(note);
            });
          else requestDelete([note]);
        }}
        purge={() => {
          closeMenu();
          requestDelete([note], true);
        }}
      />
      {!note.deletedAt && (
        <NoteTags
          note={note}
          tags={tags}
          disabled={disabled}
          change={(id, attached) =>
            change(() => repo.tagNote(note.id, id, attached))
          }
          add={(name) =>
            change(async () => {
              const tag = await repo.createTag({
                id: crypto.randomUUID(),
                name,
              });
              void client.invalidateQueries({ queryKey: ['tags'] });
              await repo.tagNote(note.id, tag.id, true);
            })
          }
        />
      )}
    </>
  );
};
