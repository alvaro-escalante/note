import { type Folder } from '../../data/repository.js';
import { t } from '../../shared/i18n/i18n.js';
import { flattenFolders } from '../sidebar/folders.js';

/** With several notes selected: their count and the bulk actions. */
export const SelectionPanel = ({
  count,
  trash,
  allPinned,
  folders,
  disabled,
  cancel,
  move,
  pin,
  remove,
  restore,
  purge,
}: {
  count: number;
  trash: boolean;
  allPinned: boolean;
  folders: Folder[];
  disabled: boolean;
  cancel: () => void;
  move: (folderId: string | null) => void;
  pin: () => void;
  remove: () => void;
  restore: () => void;
  purge: () => void;
}) => {
  return (
    <section className="selection-panel" aria-label={t('Selected notes')}>
      <div className="selection-panel-head">
        <h2>
          {count} {count === 1 ? 'note' : 'notes'} selected
        </h2>
        <button type="button" className="selection-cancel" onClick={cancel}>
          {t('Cancel')}
        </button>
      </div>
      <div
        className="selection-actions"
        role="group"
        aria-label={t('Bulk actions')}
      >
        {trash ? (
          <>
            <button type="button" disabled={disabled} onClick={restore}>
              Restore
            </button>
            <button
              type="button"
              className="destructive"
              disabled={disabled}
              onClick={purge}
            >
              {t('Delete Immediately')}
            </button>
          </>
        ) : (
          <>
            <select
              aria-label={t('Move to folder')}
              disabled={disabled}
              value=""
              onChange={(event) => {
                const { value } = event.target;
                if (value) move(value === 'none' ? null : value);
              }}
            >
              <option value="" disabled>
                {t('Move to folder…')}
              </option>
              <option value="none">{t('No folder')}</option>
              {flattenFolders(folders).map(({ folder, depth }) => (
                <option key={folder.id} value={folder.id}>
                  {'\u2003'.repeat(depth) + folder.name}
                </option>
              ))}
            </select>
            <button type="button" disabled={disabled} onClick={pin}>
              {allPinned ? t('Unpin') : t('Pin')}
            </button>
            <button
              type="button"
              className="destructive"
              disabled={disabled}
              onClick={remove}
            >
              {t('Delete')}
            </button>
          </>
        )}
      </div>
    </section>
  );
};
