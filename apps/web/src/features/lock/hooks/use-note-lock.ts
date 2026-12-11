import type { NoteBody } from '@note/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Note } from '../../../data/repository.js';
import type { useRepository } from '../../../data/hooks/use-repository.js';
import type { Drafts } from '../../editor/drafts.js';
import { t } from '../../../shared/i18n/i18n.js';
import {
  createVerifier,
  isLockedBody,
  lockBody,
  readVerifier,
  unlockBody,
  unlockKey,
} from '../crypto.js';
import type { LockPrompt } from '../password-dialog.js';
import { lockSession } from '../session.js';

/**
 * Locking and unlocking notes: one lock password for every locked note,
 * asked for in the dialog `lockPrompt` describes.
 */
export const useNoteLock = ({
  repo,
  drafts,
  settings,
  closeMenu,
  noteSaved,
}: {
  repo: ReturnType<typeof useRepository>;
  drafts: Drafts;
  /** The synced user settings, where the lock's verifier lives. */
  settings?: { noteLock?: unknown };
  closeMenu: () => void;
  noteSaved: (note: Note) => void;
}) => {
  const client = useQueryClient();
  const [lockPrompt, setLockPrompt] = useState<LockPrompt>();
  const askLockKey = (
    prompt: Omit<LockPrompt, 'submit' | 'cancel'>,
    submit: (password: string, hint: string) => Promise<CryptoKey | string>,
  ) =>
    new Promise<CryptoKey | undefined>((resolve) => {
      closeMenu();
      setLockPrompt({
        ...prompt,
        cancel: () => {
          setLockPrompt(undefined);
          resolve(undefined);
        },
        submit: async (password, hint) => {
          const result = await submit(password, hint);
          if (typeof result === 'string') return result;
          setLockPrompt(undefined);
          resolve(result);
        },
      });
    });
  const lockVerifier = readVerifier(settings?.noteLock);
  const enterLockPassword = (title: string) => {
    const verifier = lockVerifier;
    if (!verifier) return Promise.resolve(undefined);
    return askLockKey(
      { mode: 'enter', title, hint: verifier.hint },
      async (password) =>
        (await unlockKey(verifier, password)) ??
        t('Wrong password. Try again.'),
    );
  };
  const lockNote = async (id: string) => {
    await drafts.flush(id);
    const note = await repo.note(id);
    if (isLockedBody(note.body)) return;
    const attachments = JSON.stringify(note.body).includes(
      '"type":"attachment"',
    );
    const title = t('Lock "{title}"', {
      title: note.title || t('Untitled note'),
    });
    let key = lockSession.key();
    if (!lockVerifier)
      key = await askLockKey(
        { mode: 'create', title: t('Create a lock password'), attachments },
        async (password, hint) => {
          const latest = await repo.settings();
          if (readVerifier(latest.data.noteLock))
            return 'A lock password was just set on another device. Close this and lock the note again.';
          const created = await createVerifier(password, hint);
          client.setQueryData(
            ['settings'],
            await repo.updateSettings({
              ...latest.data,
              noteLock: created.verifier,
            }),
          );
          return created.key;
        },
      );
    else if (!key) {
      const verifier = lockVerifier;
      key = await askLockKey(
        { mode: 'enter', title, hint: verifier.hint, attachments },
        async (password) =>
          (await unlockKey(verifier, password)) ??
          t('Wrong password. Try again.'),
      );
    } else if (attachments) {
      const ready = key;
      key = await askLockKey(
        { mode: 'confirm', title, attachments },
        async () => ready,
      );
    }
    if (!key) return;
    lockSession.set(key);
    drafts.edit(id, await lockBody(key, id, (await repo.note(id)).body));
    await drafts.flush(id);
  };
  const removeLock = async (id: string) => {
    const key =
      lockSession.key() ?? (await enterLockPassword(t('Remove the lock')));
    if (!key) return;
    await lockSession.flush();
    const note = await repo.note(id);
    let body: NoteBody;
    try {
      body = await unlockBody(key, id, note.body);
    } catch {
      throw new Error(t('That password does not open this note.'));
    }
    await drafts.flush(id);
    // The one save allowed to turn a locked note back into plain text.
    noteSaved(
      await repo.updateNote(id, {
        body,
        editedAt: new Date().toISOString(),
        unlock: true,
      }),
    );
  };
  return { lockPrompt, lockVerifier, enterLockPassword, lockNote, removeLock };
};
