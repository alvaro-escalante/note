import { use } from 'react';
import { SidebarContext } from '../sidebar-context.js';

/** The sidebar's state and actions; only inside the Sidebar. */
export const useSidebar = () => {
  const sidebar = use(SidebarContext);
  if (!sidebar) throw new Error('useSidebar is used outside Sidebar');
  return sidebar;
};
