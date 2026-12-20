import { ListChecks, Notebook, NotebookPen, Plus, Trash2 } from 'lucide-react';
import { t } from '../shared/i18n/i18n.js';
import { useWorkspace } from './hooks/use-workspace.js';

/** The editor pane with nothing open: an invitation when the column is empty. */
export const EmptyEditor = ({ lists }: { lists: boolean }) => {
  const { listRows, newList, notes, rows, newNote, q, scope, selectScope } =
    useWorkspace();
  if (!lists && scope.kind === 'trash')
    return (
      <div className="empty-state">
        <Trash2 aria-hidden="true" />
        <h2>{t('Recently Deleted')}</h2>
        <p>
          {rows.length
            ? t('Pick a deleted note to preview it or bring it back.')
            : t('Deleted notes and lists show up here.')}
        </p>
        <button type="button" onClick={() => selectScope({ kind: 'all' })}>
          <Notebook aria-hidden="true" />
          {t('All Notes')}
        </button>
      </div>
    );
  const none = lists
    ? listRows.data?.length === 0
    : !q && scope.kind !== 'trash' && notes.isSuccess && rows.length === 0;
  if (!none)
    return (
      <p className="empty-editor">
        {lists ? t('Select or create a list.') : t('Select or create a note.')}
      </p>
    );
  const Icon = lists ? ListChecks : NotebookPen;
  return (
    <div className="empty-state">
      <Icon aria-hidden="true" />
      <h2>{lists ? t('No lists yet') : t('No notes yet')}</h2>
      <p>
        {lists
          ? t('Checklists from every folder gather here.')
          : t('Start writing: your notes appear here.')}
      </p>
      <button type="button" onClick={lists ? newList : newNote}>
        <Plus aria-hidden="true" />
        {lists ? t('New list') : t('New note')}
      </button>
    </div>
  );
};
