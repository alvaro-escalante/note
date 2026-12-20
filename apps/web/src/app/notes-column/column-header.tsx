import { ListPlus, SquarePen } from 'lucide-react';
import { t } from '../../shared/i18n/i18n.js';
import { ColumnTabs } from '../../features/lists/column-tabs.js';

const countLine = (
  listsMode: boolean,
  lists: number | undefined,
  notes: number | undefined,
  searching: boolean,
) => {
  if (listsMode) {
    if (lists === undefined) return null;
    return (
      <p>
        {lists} {lists === 1 ? t('list') : t('lists')}
      </p>
    );
  }
  if (notes === undefined) return null;
  return (
    <p>
      {notes} {notes === 1 ? 'note' : 'notes'}
      {searching ? ' on this page' : ''}
    </p>
  );
};

/**
 * The top of the notes column: cover, title, count, New note (New list) and
 * the Notes | Lists tabs.
 */
export const ColumnHeader = ({
  image,
  title,
  searching,
  listsMode,
  listCount,
  noteCount,
  create,
  createDisabled,
  tab,
  canCreate = true,
}: {
  image?: string | null;
  title: string;
  searching: boolean;
  listsMode: boolean;
  /** Undefined until loaded. */
  listCount?: number;
  noteCount?: number;
  create: () => void;
  createDisabled: boolean;
  /** False in Recently Deleted: nothing is written there. */
  canCreate?: boolean;
  /** Set where the column can show lists. */
  tab?: {
    value: 'notes' | 'lists';
    change: (value: 'notes' | 'lists') => void;
  };
}) => (
  <header className="list-tools">
    {image && <img className="list-cover" src={image} alt="" />}
    <div className="list-heading">
      <h1>{title}</h1>
      {countLine(listsMode, listCount, noteCount, searching)}
    </div>
    {canCreate && (
      <button
        className="toolbar-icon list-new"
        aria-label={listsMode ? t('New list') : t('New note')}
        title={listsMode ? t('New list') : t('New note')}
        onClick={create}
        disabled={createDisabled}
      >
        {listsMode ? (
          <ListPlus aria-hidden="true" />
        ) : (
          <SquarePen aria-hidden="true" />
        )}
      </button>
    )}
    {tab && <ColumnTabs value={tab.value} change={tab.change} />}
  </header>
);
