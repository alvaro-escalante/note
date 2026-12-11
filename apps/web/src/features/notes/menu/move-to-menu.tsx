import { Check, ChevronDown, FolderInput } from 'lucide-react';
import { useState } from 'react';
import { type Folder } from '../../../data/repository.js';
import { MenuItem } from '../../../shared/menu/menu.js';
import { t } from '../../../shared/i18n/i18n.js';
import { findFolder, flattenFolders } from '../../sidebar/folders.js';

export const MoveToMenu = ({
  folders,
  current,
  disabled,
  move,
}: {
  folders: Folder[];
  current: string | null;
  disabled: boolean;
  move: (id: string | null) => void;
}) => {
  const [open, setOpen] = useState(false);
  const currentName = current
    ? (findFolder(folders, current)?.name ?? t('No folder'))
    : t('No folder');
  const options = [
    { id: null, name: t('No folder'), depth: 0 },
    ...flattenFolders(folders).map(({ folder, depth }) => ({
      id: folder.id as string | null,
      name: folder.name,
      depth,
    })),
  ];
  return (
    <div className="note-menu-move">
      <MenuItem
        className="note-menu-tag-toggle"
        disabled={disabled}
        aria-expanded={open}
        aria-label={t('Move to')}
        onClick={() => setOpen(!open)}
        icon={<FolderInput aria-hidden="true" />}
        trailing={
          <>
            <span className="note-menu-destination">{currentName}</span>
            <ChevronDown aria-hidden="true" className="note-menu-chevron" />
          </>
        }
      >
        {t('Move to')}
      </MenuItem>
      {open && (
        <div
          className="note-menu-folders"
          role="group"
          aria-label={t('Move note to folder')}
        >
          {options.map((option) => {
            const selected = option.id === current;
            return (
              <MenuItem
                key={option.id ?? ''}
                disabled={disabled}
                aria-pressed={selected}
                style={{ '--depth': option.depth } as React.CSSProperties}
                onClick={() => {
                  setOpen(false);
                  if (!selected) move(option.id);
                }}
                trailing={selected && <Check aria-hidden="true" />}
              >
                {option.name}
              </MenuItem>
            );
          })}
        </div>
      )}
    </div>
  );
};
