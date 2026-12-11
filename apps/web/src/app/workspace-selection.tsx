import { PickedNotesPanel } from '../features/notes/selection/picked-notes-panel.js';
import { useWorkspace } from './hooks/use-workspace.js';

/** What to do with the picked notes: in the editor pane, or a phone bar. */
export const WorkspaceSelection = () => {
  const {
    pickedNotes,
    scope,
    folders,
    busy,
    clearPicked,
    run,
    bulkNotes,
    requestDelete,
  } = useWorkspace();
  return (
    <PickedNotesPanel
      notes={pickedNotes}
      trash={scope.kind === 'trash'}
      folders={folders.data ?? []}
      disabled={busy}
      clear={clearPicked}
      run={run}
      bulkNotes={bulkNotes}
      requestDelete={requestDelete}
    />
  );
};
