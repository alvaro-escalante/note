import { Check, ListChecks, Menu, Pin, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ListSummary } from '../../data/repository.js';
import { MenuItem, MoreButton } from '../../shared/menu/menu.js';
import { NoteMenu, type NoteMenuTarget } from '../notes/note-menu.js';
import { t } from '../../shared/i18n/i18n.js';
import { useRowReorder } from '../notes/hooks/use-row-reorder.js';
import './lists.css';
import { dragOffset } from '../notes/row-drag.js';

export const listProgress = (list: Pick<ListSummary, 'total' | 'done'>) => {
  if (!list.total) return t('No items');
  if (list.done === list.total) return t('All done');
  return t('{done} of {total} done', { done: list.done, total: list.total });
};

const isPhone = () => !!window.matchMedia?.('(max-width: 760px)').matches;

/**
 * The folder column's Lists tab (and the lists in Recently Deleted): one row
 * per list, like note rows. Cmd/Ctrl-click or a long press on a phone picks
 * several, Shift-click picks a range; the bar above acts on all of them.
 */
export const ListRows = ({
  rows,
  selected,
  openList,
  pin,
  remove,
  restore,
  purge,
  reorder,
}: {
  rows: ListSummary[];
  selected?: string;
  openList: (id: string) => void;
  pin?: (list: ListSummary) => void;
  remove?: (lists: ListSummary[]) => void;
  /** Recently Deleted: Restore and Delete Immediately instead. */
  restore?: (lists: ListSummary[]) => void;
  purge?: (lists: ListSummary[]) => void;
  /** Set where dragging reorders the lists (manual order). */
  reorder?: (id: string, from: number, to: number) => void;
}) => {
  const [menu, setMenu] = useState<NoteMenuTarget>();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const anchor = useRef<string | undefined>(undefined);
  const list = useRef<HTMLUListElement>(null);
  const pinnedCount = rows.filter((row) => row.pinned).length;
  const { drag, pointerDown, swallowClick, touchPress } = useRowReorder({
    list,
    count: rows.length,
    enabled: !!reorder && !(picked.size > 0 && isPhone()),
    // Pinned lists stay above the others: a drag stays in its block.
    bounds: (from) =>
      from < pinnedCount
        ? [0, pinnedCount - 1]
        : [pinnedCount, rows.length - 1],
    move: (id, from, to) => reorder?.(id, from, to),
    hold: (id) => toggle(id),
  });
  const ids = rows.map((row) => row.id).join();
  // Picks of lists that left the view (deleted, restored, moved) drop out.
  useEffect(() => {
    const present = new Set(ids.split(','));
    setPicked((current) => {
      const next = new Set([...current].filter((id) => present.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [ids]);
  useEffect(() => {
    if (!picked.size) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPicked(new Set());
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [picked.size]);
  const target = menu && rows.find((row) => row.id === menu.id);
  if (!rows.length) return null;

  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    anchor.current = id;
    setPicked(next);
  };
  const range = (id: string) => {
    const from = rows.findIndex((row) => row.id === (anchor.current ?? id));
    const to = rows.findIndex((row) => row.id === id);
    const [start, end] = from < to ? [from, to] : [to, from];
    setPicked(
      new Set([
        ...picked,
        ...rows.slice(Math.max(0, start), end + 1).map((row) => row.id),
      ]),
    );
  };
  const pickedRows = rows.filter((row) => picked.has(row.id));
  const act = (action: (lists: ListSummary[]) => void) => {
    setPicked(new Set());
    action(pickedRows);
  };
  const selecting = picked.size > 0;
  // A list's own menu acts on the whole selection when it is part of it.
  const menuRows = (row: ListSummary) =>
    picked.has(row.id) && picked.size > 1 ? pickedRows : [row];

  return (
    <div className="note-section">
      {selecting && (
        <div className="list-selection" role="toolbar">
          <span>
            {picked.size === 1
              ? t('1 list selected')
              : t('{count} lists selected', { count: picked.size })}
          </span>
          {restore && (
            <button type="button" onClick={() => act(restore)}>
              {t('Restore')}
            </button>
          )}
          {purge && (
            <button
              type="button"
              className="destructive"
              onClick={() => act(purge)}
            >
              {t('Delete Immediately')}
            </button>
          )}
          {remove && (
            <button
              type="button"
              className="destructive"
              onClick={() => act(remove)}
            >
              {t('Delete')}
            </button>
          )}
          <button type="button" onClick={() => setPicked(new Set())}>
            {t('Cancel')}
          </button>
        </div>
      )}
      <ul
        ref={list}
        className="note-rows list-rows"
        aria-label={t('Lists')}
        data-reordering={drag ? true : undefined}
      >
        {rows.map((list, index) => {
          const title = list.title || t('New List');
          const open = menu?.id === list.id;
          const isPicked = picked.has(list.id);
          const offset = dragOffset(drag, index);
          return (
            <li
              key={list.id}
              data-list-id={list.id}
              data-picked={isPicked || undefined}
              data-dragging={drag?.id === list.id || undefined}
              aria-current={!selecting && selected === list.id}
              style={
                offset ? { transform: `translateY(${offset}px)` } : undefined
              }
              onContextMenu={(event) => {
                event.preventDefault();
                if (touchPress()) return;
                const anchor =
                  event.currentTarget.querySelector<HTMLButtonElement>(
                    '.note-row-actions',
                  );
                if (anchor)
                  setMenu({
                    id: list.id,
                    anchor,
                    source: 'list',
                    point:
                      event.clientX || event.clientY
                        ? { x: event.clientX, y: event.clientY }
                        : undefined,
                  });
              }}
            >
              <button
                type="button"
                className="note-row"
                aria-pressed={selecting ? isPicked : undefined}
                onPointerDown={(event) => pointerDown(event, list.id, index)}
                onClick={(event) => {
                  if (swallowClick()) return;
                  if (event.metaKey || event.ctrlKey) toggle(list.id);
                  else if (event.shiftKey) range(list.id);
                  else if (selecting && isPhone()) toggle(list.id);
                  else {
                    setPicked(new Set());
                    anchor.current = list.id;
                    openList(list.id);
                  }
                }}
              >
                {selecting && (
                  <span
                    className="note-row-check"
                    data-checked={isPicked}
                    aria-hidden="true"
                  >
                    {isPicked && <Check />}
                  </span>
                )}
                <strong>
                  {list.pinned && (
                    <Pin
                      className="pin-icon"
                      data-pinned
                      aria-label={t('Pinned')}
                    />
                  )}
                  {title}
                </strong>
                <span className="note-preview list-row-progress">
                  <ListChecks aria-hidden="true" />
                  <span>{listProgress(list)}</span>
                </span>
              </button>
              {drag?.id === list.id ? (
                <span
                  className="toolbar-icon note-row-actions note-row-reorder"
                  aria-hidden="true"
                >
                  <Menu />
                </span>
              ) : (
                <MoreButton
                  className="note-row-actions"
                  aria-label={t('Actions for {name}', { name: title })}
                  aria-haspopup="dialog"
                  aria-expanded={open}
                  onClick={(event) =>
                    setMenu(
                      open
                        ? undefined
                        : {
                            id: list.id,
                            anchor: event.currentTarget,
                            source: 'list',
                          },
                    )
                  }
                />
              )}
            </li>
          );
        })}
      </ul>
      {menu && target && (
        <NoteMenu
          target={menu}
          label={t('List actions')}
          close={() => setMenu(undefined)}
        >
          {restore && (
            <MenuItem
              onClick={() => {
                setMenu(undefined);
                restore(menuRows(target));
              }}
            >
              {t('Restore')}
            </MenuItem>
          )}
          {purge && (
            <MenuItem
              className="destructive"
              icon={<Trash2 aria-hidden="true" />}
              onClick={() => {
                setMenu(undefined);
                purge(menuRows(target));
              }}
            >
              {t('Delete Immediately')}
            </MenuItem>
          )}
          {pin && (
            <MenuItem
              icon={
                <Pin
                  aria-hidden="true"
                  className="pin-icon"
                  data-pinned={target.pinned || undefined}
                />
              }
              onClick={() => {
                setMenu(undefined);
                pin(target);
              }}
            >
              {target.pinned ? t('Unpin List') : t('Pin List')}
            </MenuItem>
          )}
          {remove && (
            <MenuItem
              icon={<Trash2 aria-hidden="true" />}
              onClick={() => {
                setMenu(undefined);
                remove(menuRows(target));
              }}
            >
              {menuRows(target).length > 1
                ? t('Delete {count} lists', { count: menuRows(target).length })
                : t('Delete')}
            </MenuItem>
          )}
        </NoteMenu>
      )}
    </div>
  );
};

/** Notes | Lists, under the folder name in the notes column. */
export const ColumnTabs = ({
  value,
  change,
}: {
  value: 'notes' | 'lists';
  change: (value: 'notes' | 'lists') => void;
}) => {
  return (
    <div
      className="column-tabs"
      role="tablist"
      aria-label={t('Show')}
      data-value={value}
    >
      <span className="column-tabs-thumb" aria-hidden="true" />
      {(['notes', 'lists'] as const).map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={value === tab}
          onClick={() => change(tab)}
        >
          {tab === 'notes' ? t('Notes') : t('Lists')}
        </button>
      ))}
    </div>
  );
};
