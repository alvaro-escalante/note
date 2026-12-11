import { use } from 'react';
import { WorkspaceContext } from '../workspace-context.js';

/** The workspace's state and actions; only inside the Workspace. */
export const useWorkspace = () => {
  const workspace = use(WorkspaceContext);
  if (!workspace) throw new Error('useWorkspace is used outside Workspace');
  return workspace;
};
