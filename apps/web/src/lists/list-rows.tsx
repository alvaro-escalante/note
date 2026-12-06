import { ListChecks, Pin, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ListSummary } from '../data/repository.js';
import { MenuItem, MoreButton } from '../menu.js';
import { NoteMenu, type NoteMenuTarget } from '../note-menu.js';
import { t } from '../i18n.js';
import './lists.css';

export function listProgress(list: Pick<ListSummary, 'total' | 'done'>) {
  if (!list.total) return t('No items');
  if (list.done === list.total) return t('All done');
  return t('{done} of {total} done', { done: list.done, total: list.total });
}

/** The folder column's Lists tab: one row per list, like note rows. */
export function ListRows({
  rows,
  selected,
  openList,
  pin,
  remove,
  restore,
}: {
  rows: ListSummary[];
  selected?: string;
  openList: (id: string) => void;
  pin?: (list: ListSummary) => void;
  remove?: (list: ListSummary) => void;
  /** Recently Deleted: the menu offers Restore instead. */
  restore?: (list: ListSummary) => void;
}) {
  const [menu, setMenu] = useState<NoteMenuTarget>();
  const target = menu && rows.find((row) => row.id === menu.id);
  if (!rows.length) return null;
  return (
    <div className="note-section">
      <ul className="note-rows list-rows" aria-label={t('Lists')}>
        {rows.map((list) => {
          const title = list.title || t('New List');
          const open = menu?.id === list.id;
          return (
            <li
              key={list.id}
              data-list-id={list.id}
              aria-current={selected === list.id}
              onContextMenu={(event) => {
                event.preventDefault();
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
                onClick={() => openList(list.id)}
              >
                <strong>
                  {list.pinned && <Pin aria-label={t('Pinned')} />}
                  {title}
                </strong>
                <span className="note-preview list-row-progress">
                  <ListChecks aria-hidden="true" />
                  <span>{listProgress(list)}</span>
                </span>
              </button>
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
                restore(target);
              }}
            >
              {t('Restore')}
            </MenuItem>
          )}
          {pin && (
            <MenuItem
              icon={<Pin aria-hidden="true" />}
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
                remove(target);
              }}
            >
              {t('Delete')}
            </MenuItem>
          )}
        </NoteMenu>
      )}
    </div>
  );
}

/** Notes | Lists, under the folder name in the notes column. */
export function ColumnTabs({
  value,
  change,
}: {
  value: 'notes' | 'lists';
  change: (value: 'notes' | 'lists') => void;
}) {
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
}
