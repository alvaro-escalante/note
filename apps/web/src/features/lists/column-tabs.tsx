import { t } from '../../shared/i18n/i18n.js';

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
