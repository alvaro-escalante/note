import { createContext } from 'react';
import type { useWorkspaceState } from './hooks/use-workspace-state.js';

export type WorkspaceState = ReturnType<typeof useWorkspaceState>;

/** The workspace's state and actions, shared by its panes and dialogs. */
export const WorkspaceContext = createContext<WorkspaceState | null>(null);
