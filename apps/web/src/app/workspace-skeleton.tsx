import { EditorSkeleton, NoteListSkeleton } from './note-skeleton.js';
import { t } from '../shared/i18n/i18n.js';

export const WorkspaceSkeleton = () => {
  return (
    <div className="workspace" aria-busy="true" aria-label={t('Loading notes')}>
      <aside className="pane note-list">
        <NoteListSkeleton />
      </aside>
      <main className="pane editor-pane">
        <EditorSkeleton />
      </main>
    </div>
  );
};
