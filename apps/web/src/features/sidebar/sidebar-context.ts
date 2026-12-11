import { createContext } from 'react';
import type { useSidebarState } from './hooks/use-sidebar-state.js';

export type SidebarState = ReturnType<typeof useSidebarState>;

/** The sidebar's state and actions, shared by its rows and form. */
export const SidebarContext = createContext<SidebarState | null>(null);
