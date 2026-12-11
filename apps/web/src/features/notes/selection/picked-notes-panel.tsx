import type {
  BulkNoteOperation,
  NoteSummary,
} from '../../../data/repository.js';
import { SelectionPanel } from './selection-panel.js';

/** Acts on every picked note at once: move, pin, delete, restore. */
export const PickedNotesPanel = ({
  notes,
  trash,
  folders,
  disabled,
  clear,
  run,
  bulkNotes,
  requestDelete,
}: {
  notes: NoteSummary[];
  /** Picked in Recently Deleted: Restore and Delete Immediately. */
  trash: boolean;
  folders: Parameters<typeof SelectionPanel>[0]['folders'];
  disabled: boolean;
  clear: () => void;
  run: (operation: () => Promise<unknown>) => void;
  bulkNotes: (operations: BulkNoteOperation[]) => Promise<void>;
  requestDelete: (notes: NoteSummary[], permanent?: boolean) => void;
}) => {
  const apply = (operation: (id: string) => BulkNoteOperation) => {
    clear();
    run(() => bulkNotes(notes.map(({ id }) => operation(id))));
  };
  const allPinned = notes.every((note) => note.pinned);
  return (
    <SelectionPanel
      count={notes.length}
      trash={trash}
      allPinned={allPinned}
      folders={folders}
      disabled={disabled}
      cancel={clear}
      move={(folderId) => apply((id) => ({ id, action: 'move', folderId }))}
      pin={() => apply((id) => ({ id, action: 'pin', pinned: !allPinned }))}
      remove={() => requestDelete(notes)}
      restore={() => apply((id) => ({ id, action: 'restore' }))}
      purge={() => requestDelete(notes, true)}
    />
  );
};
