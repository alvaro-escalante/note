import { ChevronDown, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ListItem } from '../../data/repository.js';
import type { NoteMenuTarget } from '../notes/menu/note-menu.js';
import { t } from '../../shared/i18n/i18n.js';
import { nextPosition } from './order.js';
import './lists.css';
import { useRepository } from '../../data/hooks/use-repository.js';
import { dropPlan, type Drag } from './item-drag.js';
import { useItemDrag } from './hooks/use-item-drag.js';
import { ListTitle } from './list-title.js';
import { DraftRow, ItemRow } from './item-row.js';
import { ItemMenu } from './item-menu.js';
import type { ItemInputHandle } from './item-input.js';

export const ListView = ({
  id,
  focusTitle,
  onError,
  unavailable,
}: {
  id: string;
  /** A new, empty list: start in its title. */
  focusTitle?: boolean;
  onError: (error: unknown) => void;
  /** Shown instead of the message when the list is gone (never saved). */
  unavailable?: ReactNode;
}) => {
  const repo = useRepository();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['list', id],
    queryFn: () => repo.list!(id),
  });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['list', id] });
    void client.invalidateQueries({ queryKey: ['lists'] });
  };
  const run = (operation: () => Promise<unknown>) =>
    operation().then(refresh, onError);

  const [editing, setEditing] = useState<string>();
  const [draft, setDraft] = useState(false);
  const draftInput = useRef<ItemInputHandle>(null);
  const [showDone, setShowDone] = useState(true);
  const [menu, setMenu] = useState<NoteMenuTarget>();

  useEffect(() => {
    setEditing(undefined);
    setDraft(false);
    setMenu(undefined);
  }, [id]);

  const drag = useItemDrag(query.isSuccess);

  if (query.isError)
    return (
      unavailable ?? (
        <p role="alert" className="list-view-empty">
          {t('This list is not available.')}
        </p>
      )
    );
  if (!query.data) return null;
  const { list, items } = query.data;
  const open = items.filter((item) => item.doneAt === null);
  const done = items.filter((item) => item.doneAt !== null);
  const readOnly = list.deletedAt !== null;

  const toggle = (item: ListItem) =>
    run(() =>
      repo.updateListItem!(item.id, {
        doneAt: item.doneAt ? null : new Date().toISOString(),
      }),
    );
  const rename = (item: ListItem, text: string) => {
    setEditing(undefined);
    if (!text.trim()) return run(() => repo.deleteListItem!(item.id));
    if (text !== item.text)
      return run(() => repo.updateListItem!(item.id, { text }));
  };
  const remove = (item: ListItem) => {
    setEditing(undefined);
    setMenu(undefined);
    return run(() => repo.deleteListItem!(item.id));
  };
  const add = (text: string) => {
    if (!text.trim()) return;
    return run(() =>
      repo.createListItem!({
        id: crypto.randomUUID(),
        listId: list.id,
        text,
        position: nextPosition(items),
      }),
    );
  };
  const drop = (current: Drag) => {
    const plan = dropPlan(current, items);
    if (!plan) return;
    const { moved, own, doneAt, changes } = plan;
    void run(async () => {
      if (own || doneAt !== undefined)
        await repo.updateListItem!(moved.id, {
          ...(own && { position: own.position }),
          ...(doneAt !== undefined && { doneAt }),
        });
      for (const change of changes)
        if (change.id !== moved.id)
          await repo.updateListItem!(change.id, { position: change.position });
    });
  };

  const position = (item: ListItem) => [...open, ...done].indexOf(item);
  const row = (item: ListItem, index: number) => (
    <ItemRow
      key={item.id}
      item={item}
      readOnly={readOnly}
      editing={editing === item.id}
      dragging={drag.draggingId === item.id}
      reordering={drag.active}
      offset={drag.shift(index, item.doneAt !== null)}
      edit={() => {
        if (!readOnly && !drag.dragged.current) setEditing(item.id);
      }}
      toggle={() => void toggle(item)}
      rename={(text) => void rename(item, text)}
      remove={() => void remove(item)}
      cancel={() => setEditing(undefined)}
      next={() => setDraft(true)}
      // Completed items follow the open ones on screen.
      back={() => setEditing([...open, ...done][position(item) - 1]?.id)}
      menu={(event) => {
        event.preventDefault();
        // A long press on a phone reorders; only a real right-click opens
        // the menu.
        if (readOnly || drag.lastPointer.current !== 'mouse') return;
        setMenu({
          id: item.id,
          anchor: event.currentTarget as HTMLElement,
          source: 'editor',
          point: { x: event.clientX, y: event.clientY },
        });
      }}
      pointer={drag.handlers(
        item,
        !readOnly && editing !== item.id && !draft,
        drop,
      )}
    />
  );
  const menuItem = menu && items.find((item) => item.id === menu.id);
  const headerShift = drag.headerShift();
  const dragging = drag.active || undefined;

  return (
    <div ref={drag.root} className="list-view">
      <div className="list-view-scroll">
        <ListTitle
          key={list.id}
          title={list.title}
          readOnly={readOnly}
          autoFocus={focusTitle && !list.title}
          save={(title) =>
            title !== list.title &&
            run(() => repo.updateList!(list.id, { title }))
          }
          start={() => setDraft(true)}
        />
        <p className="list-view-count">
          {items.length === 1
            ? t('1 item')
            : t('{count} items', { count: items.length })}
        </p>
        <ul
          ref={(element) => {
            drag.sections.current.open = element;
          }}
          className="list-items"
          data-dragging={dragging}
        >
          {open.map((item, index) => row(item, index))}
          {draft && (
            <DraftRow
              handle={draftInput}
              add={(text) => void add(text)}
              close={() => setDraft(false)}
              back={() => setEditing(open[open.length - 1]?.id)}
            />
          )}
        </ul>
        {!open.length && !draft && !done.length && (
          <p className="list-view-empty">{t('No items yet.')}</p>
        )}
        {done.length > 0 && (
          <>
            <button
              ref={drag.doneHeader}
              type="button"
              className="list-done-toggle"
              data-dragging={dragging}
              style={
                headerShift
                  ? { transform: `translateY(${headerShift}px)` }
                  : undefined
              }
              aria-expanded={showDone}
              onClick={() => setShowDone(!showDone)}
            >
              {t('Completed ({count})', { count: done.length })}
              <ChevronDown aria-hidden="true" />
            </button>
            {showDone && (
              <ul
                ref={(element) => {
                  drag.sections.current.done = element;
                }}
                className="list-items list-items-done"
                data-dragging={dragging}
              >
                {done.map((item, index) => row(item, index))}
              </ul>
            )}
          </>
        )}
      </div>
      {!readOnly && (
        <button
          type="button"
          className="list-add"
          aria-label={t('New item')}
          title={t('New item')}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            setEditing(undefined);
            if (draft) draftInput.current?.next();
            else setDraft(true);
          }}
        >
          <Plus aria-hidden="true" />
        </button>
      )}
      {menu && menuItem && (
        <ItemMenu
          target={menu}
          close={() => setMenu(undefined)}
          rename={() => {
            setMenu(undefined);
            setEditing(menuItem.id);
          }}
          remove={() => void remove(menuItem)}
        />
      )}
    </div>
  );
};
