import { t } from '../../shared/i18n/i18n.js';

/** The bar above picked lists; each action acts on all of them. */
export const ListSelectionBar = ({
  count,
  restore,
  purge,
  remove,
  cancel,
}: {
  count: number;
  restore?: () => void;
  purge?: () => void;
  remove?: () => void;
  cancel: () => void;
}) => (
  <div className="list-selection" role="toolbar">
    <span>
      {count === 1
        ? t('1 list selected')
        : t('{count} lists selected', { count })}
    </span>
    {restore && (
      <button type="button" onClick={restore}>
        {t('Restore')}
      </button>
    )}
    {purge && (
      <button type="button" className="destructive" onClick={purge}>
        {t('Delete Immediately')}
      </button>
    )}
    {remove && (
      <button type="button" className="destructive" onClick={remove}>
        {t('Delete')}
      </button>
    )}
    <button type="button" onClick={cancel}>
      {t('Cancel')}
    </button>
  </div>
);
