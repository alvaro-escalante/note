import { ListChecks, NotebookPen, SearchX, Trash2 } from 'lucide-react';
import { NoteListSkeleton } from '../note-skeleton.js';
import { t } from '../../shared/i18n/i18n.js';
import { errorText } from '../../shared/errors.js';

/** Under the column header: an error, the loading skeleton or "no notes". */
export const ColumnStatus = ({
  listsMode,
  noLists,
  error,
  loading,
  empty,
  searching,
  trash,
}: {
  listsMode: boolean;
  /** Lists mode: loaded and there are none. */
  noLists: boolean;
  error: unknown;
  loading: boolean;
  empty: boolean;
  searching: boolean;
  /** Recently Deleted: its own empty line, nothing to write here. */
  trash?: boolean;
}) => {
  if (listsMode)
    return noLists ? (
      <Empty icon={ListChecks} text={t('No lists here.')} />
    ) : null;
  if (error)
    return (
      <p className="list-empty" role="alert">
        {errorText(error)}
      </p>
    );
  if (loading) return <NoteListSkeleton />;
  if (!empty) return null;
  if (trash && !searching)
    return <Empty icon={Trash2} text={t('Recently Deleted is empty.')} />;
  return searching ? (
    <Empty icon={SearchX} text={t('No matching notes.')} />
  ) : (
    <Empty icon={NotebookPen} text={t('No notes here.')} />
  );
};

/** A centred icon over a line of text, for a column with nothing in it. */
const Empty = ({
  icon: Icon,
  text,
}: {
  icon: typeof ListChecks;
  text: string;
}) => (
  <div className="list-empty list-empty-state">
    <Icon aria-hidden="true" />
    <p>{text}</p>
  </div>
);
