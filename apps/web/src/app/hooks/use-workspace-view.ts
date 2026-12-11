import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type Scope } from '../../features/sidebar/model.js';
import { type NoteMenuTarget } from '../../features/notes/menu/note-menu.js';
import { notePath } from '../../features/notes/new-note.js';
import { lastViewKey, readLastView } from '../last-view.js';
import { usePanes } from '../panes.js';
import { useStableCallback } from '../../shared/hooks/use-stable-callback.js';
import { sameScope } from '../scope.js';

/**
 * What the workspace shows: the scope in the sidebar, the search, the open
 * note menu and the note to scroll to in the notes column.
 */
export const useWorkspaceView = (account: string, noteId?: string) => {
  const navigate = useNavigate();
  const viewKey = lastViewKey(account);
  // Startup goes back to the note this device last showed, in its view.
  const [restored] = useState(() => readLastView(viewKey));
  // Saves where this device is now; set once the view is known.
  const saveView = useRef(() => {});
  const [scope, setScope] = useState<Scope>(
    () => restored?.scope ?? { kind: 'all' },
  );
  const [search, setSearch] = useState('');
  const [searchPage, setSearchPage] = useState(0);
  const [menu, setMenu] = useState<NoteMenuTarget>();
  const closeMenu = useCallback(() => setMenu(undefined), []);
  // The view whose first note should open once its list loads: "startup", a
  // scope picked in the sidebar, or nothing.
  const openFirstIn = useRef<Scope | 'startup' | undefined>('startup');
  // Stable: navigate changes with every route, and the note rows are
  // memoized on this.
  const openNote = useStableCallback((id: string) => {
    openFirstIn.current = undefined;
    setMenu(undefined);
    navigate(notePath(id));
    usePanes.getState().show('editor');
  });
  // A note to scroll to in the notes column (opened from Attachments).
  const [reveal, setReveal] = useState<string>();
  useEffect(() => {
    if (reveal && noteId && noteId !== reveal) setReveal(undefined);
  }, [noteId, reveal]);
  const changeSearch = (value: string) => {
    setSearch(value);
    setSearchPage(0);
  };
  /** Shows a scope in the column, without a search, scrolled to a note. */
  const showScope = (next: Scope, revealId?: string) => {
    changeSearch('');
    setScope((current) => (sameScope(current, next) ? current : next));
    if (revealId) setReveal(revealId);
  };
  /** A scope picked in the sidebar: its first note opens once it loads. */
  const selectScope = (next: Scope) => {
    setScope(next);
    changeSearch('');
    setMenu(undefined);
    navigate('/app');
    usePanes.getState().show('list');
    openFirstIn.current = next;
  };
  return {
    viewKey,
    restored,
    saveView,
    scope,
    setScope,
    search,
    setSearch,
    changeSearch,
    searchPage,
    setSearchPage,
    menu,
    setMenu,
    closeMenu,
    openFirstIn,
    openNote,
    reveal,
    showScope,
    selectScope,
  };
};
