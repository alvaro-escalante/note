import { Copy, Pin, SquarePen, Trash2 } from 'lucide-react';
import { type Folder, type NoteSummary } from '../../../data/repository.js';
import { MenuItem, MenuSeparator } from '../../../shared/menu/menu.js';
import { t } from '../../../shared/i18n/i18n.js';
import { LockIcon } from '../../lock/lock-icon.js';
import { PencilIcon } from '../pencil-icon.js';
import { MoveToMenu } from './move-to-menu.js';

export const NoteActions = ({
  note,
  folders,
  disabled,
  locked,
  toggleLock,
  encrypted,
  toggleEncryption,
  newNote,
  copyLink,
  pin,
  move,
  remove,
  purge,
}: {
  note: NoteSummary;
  folders: Folder[];
  disabled: boolean;
  locked: boolean;
  toggleLock: () => void;
  encrypted: boolean;
  toggleEncryption: (encrypted: boolean) => void;
  newNote: () => void;
  copyLink: () => void;
  pin: () => void;
  move: (id: string | null) => void;
  remove: () => void;
  purge: () => void;
}) => {
  if (note.deletedAt)
    return (
      <>
        <MenuItem disabled={disabled} onClick={remove}>
          Restore
        </MenuItem>
        <MenuItem
          disabled={disabled}
          className="destructive"
          onClick={purge}
          icon={<Trash2 aria-hidden="true" />}
        >
          {t('Delete Immediately')}
        </MenuItem>
      </>
    );
  return (
    <>
      <MenuItem
        disabled={disabled}
        onClick={pin}
        icon={
          <Pin
            aria-hidden="true"
            className="pin-icon"
            data-pinned={note.pinned || undefined}
          />
        }
      >
        {note.pinned ? t('Unpin Note') : t('Pin Note')}
      </MenuItem>
      <MenuItem
        disabled={disabled}
        onClick={toggleLock}
        role="switch"
        aria-checked={locked}
        className="menu-switch"
        title={t(
          'Stops editing on this device; does not hide or encrypt the note',
        )}
        icon={<PencilIcon off={locked} />}
        trailing={<span className="switch-track" aria-hidden="true" />}
      >
        {t('Read only')}
      </MenuItem>
      <MenuItem
        disabled={disabled}
        onClick={() => toggleEncryption(encrypted)}
        role="switch"
        aria-checked={encrypted}
        className="menu-switch menu-switch-danger"
        title={t('Encrypts the note with your lock password')}
        icon={<LockIcon open={!encrypted} />}
        trailing={<span className="switch-track" aria-hidden="true" />}
      >
        {t('Lock Note')}
      </MenuItem>
      <MenuSeparator />
      <MenuItem
        disabled={disabled}
        onClick={newNote}
        icon={<SquarePen aria-hidden="true" />}
      >
        {t('New Note')}
      </MenuItem>
      <MenuItem
        disabled={disabled}
        onClick={copyLink}
        icon={<Copy aria-hidden="true" />}
      >
        {t('Copy Note Link')}
      </MenuItem>
      <MenuSeparator />
      <MoveToMenu
        folders={folders}
        current={note.folderId ?? null}
        disabled={disabled}
        move={move}
      />
      <MenuItem
        disabled={disabled}
        onClick={remove}
        icon={<Trash2 aria-hidden="true" />}
      >
        {t('Delete')}
      </MenuItem>
    </>
  );
};
