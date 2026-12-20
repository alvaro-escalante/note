import { useEffect, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ListSummary, NoteSummary } from '../../data/repository.js';
import { notePath } from '../../features/notes/new-note.js';
import { openedByItself } from '../../features/notes/note-history.js';
import type { Scope } from '../../features/sidebar/model.js';
import { isPhoneLayout } from '../../shared/layout.js';
import { usePanes } from '../panes.js';

export const useOpenFirstNote = ({
  openFirstIn,
  kind,
  rawId,
  q,
  scope,
  exists,
  notes,
  rows,
  rememberedId,
  listsMode,
  newNote,
  lists,
  openList,
}: {
  /** "startup", a scope picked in the sidebar, or nothing to open. */
  openFirstIn: RefObject<Scope | 'startup' | undefined>;
  /** What the URL shows, if anything. */
  kind?: string;
  rawId?: string;
  q: string;
  scope: Scope;
  /** False when a restored view is gone; undefined until known. */
  exists?: boolean;
  notes?: NoteSummary[];
  rows: NoteSummary[];
  /** The note this device showed last. */
  rememberedId?: string;
  listsMode: RefObject<boolean>;
  newNote: RefObject<() => void>;
  /** The lists All Lists shows, once loaded. */
  lists?: ListSummary[];
  openList: (id: string) => void;
}) => {
  const navigate = useNavigate();
  // On startup and when a sidebar view is picked, open the first pinned note,
  // or else the first note. Phone layouts keep starting on the list.
  useEffect(() => {
    const target = openFirstIn.current;
    if (!target) return;
    // Only startup yields to a view named in the URL. After a sidebar pick the
    // URL can still hold the previous note, because the router applies
    // navigation in a later render than the scope.
    if (q || (target === 'startup' && (kind || rawId))) {
      openFirstIn.current = undefined;
      return;
    }
    if (target !== 'startup' && target !== scope) return;
    // All Lists opens its first list (nothing if there are none).
    if (scope.kind === 'allLists') {
      if (!lists) return;
      openFirstIn.current = undefined;
      if (lists[0] && !isPhoneLayout()) openList(lists[0].id);
      return;
    }
    if (!notes) return;
    // Wait until a restored view is known to exist (or has fallen back).
    if (target === 'startup' && !exists) return;
    openFirstIn.current = undefined;
    // The Lists tab opens nothing by itself.
    if (target !== 'startup' && listsMode.current) return;
    // Opening an empty folder starts its first note.
    if (target !== 'startup' && target.kind === 'folder' && !rows.length) {
      newNote.current();
      return;
    }
    const remembered =
      target === 'startup'
        ? rows.find(({ id }) => id === rememberedId)
        : undefined;
    // Phones start on the list, unless there is a note to go back to.
    if (remembered) {
      navigate(notePath(remembered.id), { replace: true });
      if (isPhoneLayout()) usePanes.getState().show('editor');
      return;
    }
    const first = rows[0];
    // A folder's first note is not a visit for Back and Forward until it is
    // opened on purpose; startup's first note is.
    if (first && !isPhoneLayout())
      navigate(notePath(first.id), {
        replace: true,
        state: target === 'startup' ? undefined : openedByItself,
      });
  }, [
    kind,
    rawId,
    q,
    scope,
    exists,
    notes,
    rows,
    navigate,
    rememberedId,
    lists,
    openList,
  ]);
};
