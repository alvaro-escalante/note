import { useCallback, useRef, useState, type RefObject } from 'react';
import type { NoteSummary } from '../../../../data/repository.js';
import { isPhoneLayout } from '../../../../shared/layout.js';

/**
 * Multi-selection in the note list: Cmd-click, Shift-click, Cmd+A, or a
 * long-press on a phone. rowsRef holds the rows in their shown order and
 * openNoteRef the note on screen.
 */
export const usePickedNotes = (
  rowsRef: RefObject<NoteSummary[]>,
  noteIdRef: RefObject<string | undefined>,
) => {
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const pickAnchor = useRef<string | undefined>(undefined);
  const pick = useCallback((id: string, mode: 'toggle' | 'range') => {
    const list = rowsRef.current;
    setPicked((current) => {
      const next = new Set(current);
      // Starting a selection keeps the open note in it, like Finder.
      const open = noteIdRef.current;
      if (!next.size && open && open !== id && !isPhoneLayout()) next.add(open);
      if (mode === 'range') {
        const anchor = pickAnchor.current ?? open;
        const from = list.findIndex((note) => note.id === anchor);
        const to = list.findIndex((note) => note.id === id);
        if (from >= 0 && to >= 0) {
          for (const note of list.slice(
            Math.min(from, to),
            Math.max(from, to) + 1,
          ))
            next.add(note.id);
          return next;
        }
      }
      if (!next.delete(id)) next.add(id);
      pickAnchor.current = id;
      return next;
    });
  }, []);
  const clearPicked = useCallback(() => {
    pickAnchor.current = undefined;
    setPicked((current) => (current.size ? new Set() : current));
  }, []);
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  return { picked, setPicked, pickedRef, pick, clearPicked };
};
