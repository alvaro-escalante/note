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
}: {
  listsMode: boolean;
  /** Lists mode: loaded and there are none. */
  noLists: boolean;
  error: unknown;
  loading: boolean;
  empty: boolean;
  searching: boolean;
}) => {
  if (listsMode)
    return noLists ? <p className="list-empty">{t('No lists here.')}</p> : null;
  if (error)
    return (
      <p className="list-empty" role="alert">
        {errorText(error)}
      </p>
    );
  if (loading) return <NoteListSkeleton />;
  if (!empty) return null;
  return (
    <p className="list-empty">
      {searching ? t('No matching notes.') : t('No notes here.')}
    </p>
  );
};
