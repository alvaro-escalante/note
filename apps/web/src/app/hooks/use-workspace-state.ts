import type { SyncRuntime } from '../../data/hooks/use-sync.js';
import type { AttachmentService } from '../../features/attachments/service.js';
import { useWorkspaceBase } from './use-workspace-base.js';
import { useWorkspaceNotes } from './use-workspace-notes.js';

export type WorkspaceProps = {
  account: string;
  runtime?: SyncRuntime;
  uploads?: (signal: AbortSignal) => Promise<void>;
  attachments?: AttachmentService;
};

/** Everything the workspace shows and does, for the panes to read. */
export const useWorkspaceState = (props: WorkspaceProps) => {
  const base = useWorkspaceBase(props);
  const notes = useWorkspaceNotes(base);
  return { ...base, ...notes };
};
