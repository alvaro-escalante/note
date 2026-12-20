import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import type { NoteSummary } from '../../data/repository.js';
import { useRepository } from '../../data/hooks/use-repository.js';
import type { Scope } from '../../features/sidebar/model.js';
import { isPhoneLayout } from '../../shared/layout.js';
import { usePanes } from '../panes.js';
import { columnTabKey } from '../scope.js';

/**
 * Notes | Lists in a folder's column, and opening and making lists. The tab
 * is remembered on this device.
 */
export const useColumnTab = ({
  scope,
  q,
  kind,
  fresh,
  openFirstIn,
  closeMenu,
  openNote,
  rows,
  onError,
  clearError,
}: {
  scope: Scope;
  /** The search text: search results have no Lists tab. */
  q: string;
  /** What the URL shows. */
  kind?: string;
  /** New notes and lists made on this device, not yet given any content. */
  fresh: Set<string>;
  openFirstIn: RefObject<Scope | 'startup' | undefined>;
  closeMenu: () => void;
  openNote: (id: string) => void;
  /** The notes column as shown. */
  rows: RefObject<NoteSummary[]>;
  onError: (error: unknown) => void;
  clearError: () => void;
}) => {
  const repo = useRepository();
  const client = useQueryClient();
  const navigate = useNavigate();
  // A folder's column shows its notes or its lists (Notes | Lists).
  const [columnTab, setColumnTab] = useState<'notes' | 'lists'>(() =>
    localStorage.getItem(columnTabKey) === 'lists' ? 'lists' : 'notes',
  );
  const changeColumnTab = (tab: 'notes' | 'lists') => {
    setColumnTab(tab);
    localStorage.setItem(columnTabKey, tab);
    if (tab === columnTab || scope.kind !== 'folder') return;
    // Lists opens the most recent list (a new one if there are none), so
    // the note from Notes doesn't stay on screen. Phones stay on the rows.
    if (tab === 'lists') {
      if (!repo.lists) return;
      const folderId = scope.id;
      void client
        .fetchQuery({
          queryKey: ['lists', folderId],
          queryFn: () => repo.lists!(folderId),
        })
        .then((lists) => {
          if (!listsModeRef.current) return;
          if (!lists.length) newList();
          else if (!isPhoneLayout()) openList(lists[0]!.id);
        }, onError);
    } else if (kind === 'list' && !isPhoneLayout()) {
      const first = rows.current[0];
      if (first) openNote(first.id);
      else navigate('/app');
    }
  };
  const listsTab = !q && scope.kind === 'folder' && !!repo.lists;
  // All Lists has no Notes | Lists tabs: it is always the lists.
  const allLists = !q && scope.kind === 'allLists' && !!repo.lists;
  const listsMode = allLists || (listsTab && columnTab === 'lists');
  const listsModeRef = useRef(listsMode);
  listsModeRef.current = listsMode;
  const [newListId, setNewListId] = useState<string>();
  const openList = useCallback(
    (id: string) => {
      openFirstIn.current = undefined;
      closeMenu();
      navigate(`/app/list/${id}`);
      usePanes.getState().show('editor');
    },
    [navigate],
  );
  const listChanged = () => {
    void client.invalidateQueries({ queryKey: ['lists'] });
    void client.invalidateQueries({ queryKey: ['list'] });
  };
  const newList = () => {
    if (!repo.createList) return;
    if (scope.kind !== 'folder' && scope.kind !== 'allLists') return;
    clearError();
    const id = crypto.randomUUID();
    const folderId = scope.kind === 'folder' ? scope.id : null;
    fresh.add(id);
    void repo.createList({ id, folderId, title: '' }).then(() => {
      listChanged();
      setNewListId(id);
      openList(id);
    }, onError);
  };
  return {
    columnTab,
    setColumnTab,
    changeColumnTab,
    listsTab,
    listsMode,
    listsModeRef,
    newListId,
    openList,
    listChanged,
    newList,
  };
};
