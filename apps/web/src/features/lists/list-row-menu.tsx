import { Pin, Trash2 } from 'lucide-react';
import type { ListSummary } from '../../data/repository.js';
import { MenuItem } from '../../shared/menu/menu.js';
import { NoteMenu, type NoteMenuTarget } from '../notes/menu/note-menu.js';
import { t } from '../../shared/i18n/i18n.js';

/** A list row's menu; `menuRows` is what Restore/Delete act on. */
export const ListRowMenu = ({
  menu,
  target,
  close,
  menuRows,
  pin,
  remove,
  restore,
  purge,
}: {
  menu: NoteMenuTarget;
  target: ListSummary;
  close: () => void;
  menuRows: (row: ListSummary) => ListSummary[];
  pin?: (list: ListSummary) => void;
  remove?: (lists: ListSummary[]) => void;
  restore?: (lists: ListSummary[]) => void;
  purge?: (lists: ListSummary[]) => void;
}) => (
  <NoteMenu target={menu} label={t('List actions')} close={close}>
    {restore && (
      <MenuItem
        onClick={() => {
          close();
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
          close();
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
          close();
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
          close();
          remove(menuRows(target));
        }}
      >
        {menuRows(target).length > 1
          ? t('Delete {count} lists', { count: menuRows(target).length })
          : t('Delete')}
      </MenuItem>
    )}
  </NoteMenu>
);
