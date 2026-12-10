import { useEffect, type RefObject } from 'react';
import type { Drafts } from '../../features/editor/drafts.js';
import { desktop } from '../../platform/desktop.js';

/**
 * Unsaved edits are saved when the window loses focus, goes offline or
 * back online, is hidden, closed or quit, and when the open note changes.
 */
export const useSaveOnLeave = ({
  drafts,
  flush,
  saveView,
  noteId,
}: {
  drafts: Drafts;
  flush: () => Promise<void>;
  saveView: RefObject<() => void>;
  noteId: string | undefined;
}) => {
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (drafts.hasPending()) {
        const protectedDrafts = drafts.checkpoint();
        void flush();
        if (!protectedDrafts) {
          event.preventDefault();
          event.returnValue = true;
        }
      }
    };
    const flushNow = () => void flush();
    const exiting = () => {
      saveView.current();
      drafts.checkpoint();
      flushNow();
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') exiting();
    };
    window.addEventListener('beforeunload', leave);
    window.addEventListener('online', flushNow);
    window.addEventListener('blur', flushNow);
    window.addEventListener('pagehide', exiting);
    document.addEventListener('visibilitychange', hidden);
    const removeQuit = desktop?.onBeforeQuit?.(() => {
      saveView.current();
      drafts.checkpoint();
      return flush();
    });
    drafts.retry();
    return () => {
      window.removeEventListener('beforeunload', leave);
      window.removeEventListener('online', flushNow);
      window.removeEventListener('blur', flushNow);
      window.removeEventListener('pagehide', exiting);
      document.removeEventListener('visibilitychange', hidden);
      removeQuit?.();
    };
  }, [drafts, flush]);
  useEffect(() => {
    if (noteId)
      return () => {
        void flush();
      };
  }, [flush, noteId]);
};
