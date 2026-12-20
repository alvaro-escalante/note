import { useState } from 'react';
import { isListKind, type ListKind } from '../list-kinds.js';

const storageKey = 'note.listSwitcher';

const readLast = (): ListKind => {
  try {
    const saved = localStorage.getItem(storageKey);
    return isListKind(saved) ? saved : 'checklist';
  } catch {
    return 'checklist';
  }
};

/**
 * The list switcher's state: the kind picked last (kept on this device), and
 * whether the row is expanded. The collapsed icon only changes to the last
 * pick once the row closes, so nothing moves under the pointer meanwhile.
 */
export const useListSwitcher = () => {
  const [last, setLast] = useState(readLast);
  const [shown, setShown] = useState(last);
  const [open, setOpenState] = useState(false);
  const choose = (kind: ListKind) => {
    setLast(kind);
    try {
      localStorage.setItem(storageKey, kind);
    } catch {
      // Not remembered; it still works for this session.
    }
  };
  const setOpen = (next: boolean) => {
    setOpenState(next);
    setShown(last);
  };
  return { last, shown: open ? shown : last, open, setOpen, choose };
};
