import { useEffect, useRef, type RefObject } from 'react';
import type { Scope } from '../../features/sidebar/sidebar.js';
import { writeLastView, type LastView } from '../last-view.js';

/**
 * Remember every note shown, and its view, as it is shown; leaving the
 * app (hidden, closed, quit) saves it again through saveView.
 */
export const useRememberView = ({
  viewKey,
  scope,
  noteId,
  scopeExists,
  restored,
  saveView,
}: {
  viewKey: string;
  scope: Scope;
  noteId: string | undefined;
  scopeExists: boolean | undefined;
  restored: LastView | undefined;
  saveView: RefObject<() => void>;
}) => {
  const lastNote = useRef(restored?.noteId);
  if (noteId) lastNote.current = noteId;
  saveView.current = () => {
    if (scopeExists)
      writeLastView(viewKey, { scope, noteId: lastNote.current });
  };
  useEffect(() => {
    if (scopeExists)
      writeLastView(viewKey, { scope, noteId: lastNote.current });
  }, [viewKey, scope, noteId, scopeExists]);
};
