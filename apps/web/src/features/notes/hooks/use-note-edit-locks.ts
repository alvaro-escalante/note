import { useEffect, useState } from 'react';
import { errorText } from '../../../shared/errors.js';
import { t } from '../../../shared/i18n/i18n.js';
import { readNoteLocks } from '../read-only.js';

/**
 * Notes set to Read only on this device, kept in localStorage per account
 * and followed across windows.
 */
export const useNoteEditLocks = (
  account: string,
  setActionError: (message: string) => void,
) => {
  const lockKey = `notex-note-edit-locks:${account}`;
  const [lockedNotes, setLockedNotes] = useState<ReadonlySet<string>>(() => {
    try {
      return readNoteLocks(lockKey);
    } catch (error) {
      console.error('Could not load note lock preferences', error);
      return new Set();
    }
  });
  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (event.key !== lockKey && event.key !== null) return;
      try {
        setLockedNotes(readNoteLocks(lockKey));
      } catch (error) {
        setActionError(errorText(error));
      }
    };
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, [lockKey, setActionError]);

  /** Flips Read only for a note; true when the note is now read only. */
  const toggleEditLock = (id: string) => {
    setActionError('');
    try {
      const next = readNoteLocks(lockKey);
      if (!next.delete(id)) next.add(id);
      localStorage.setItem(lockKey, JSON.stringify([...next]));
      // The menu stays open so the switch can be seen to flip.
      setLockedNotes(next);
      return next.has(id);
    } catch (error) {
      setActionError(
        t('Could not change read only: {error}', { error: errorText(error) }),
      );
      return false;
    }
  };

  return { lockedNotes, toggleEditLock };
};
