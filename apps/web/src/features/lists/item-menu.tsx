import { Trash2 } from 'lucide-react';
import { MenuItem } from '../../shared/menu/menu.js';
import { NoteMenu, type NoteMenuTarget } from '../notes/menu/note-menu.js';
import { t } from '../../shared/i18n/i18n.js';

/** Right-click menu of a list item. */
export const ItemMenu = ({
  target,
  close,
  rename,
  remove,
}: {
  target: NoteMenuTarget;
  close: () => void;
  rename: () => void;
  remove: () => void;
}) => (
  <NoteMenu target={target} label={t('Item actions')} close={close}>
    <MenuItem onClick={rename}>{t('Rename')}</MenuItem>
    <MenuItem
      className="destructive"
      icon={<Trash2 aria-hidden="true" />}
      onClick={remove}
    >
      {t('Delete')}
    </MenuItem>
  </NoteMenu>
);
