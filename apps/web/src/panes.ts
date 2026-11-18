import { create } from 'zustand';

type Preferences = { sidebar: boolean; list: boolean; collapsed: string[] };
type Pane = 'sidebar' | 'list' | 'editor';
const key = 'notex:panes';

export function readPanes(): Preferences {
  const defaults = { sidebar: true, list: true, collapsed: [] };
  try {
    const stored: Partial<Preferences> | null = JSON.parse(
      localStorage.getItem(key) ?? 'null',
    );
    return {
      sidebar:
        typeof stored?.sidebar === 'boolean'
          ? stored.sidebar
          : defaults.sidebar,
      list: typeof stored?.list === 'boolean' ? stored.list : defaults.list,
      collapsed: Array.isArray(stored?.collapsed)
        ? stored.collapsed.filter((id) => typeof id === 'string')
        : defaults.collapsed,
    };
  } catch {
    return defaults;
  }
}

function persist(prefs: Preferences) {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    /* Private or restricted storage: keep preferences in memory. */
  }
  return prefs;
}

export const usePanes = create<
  Preferences & {
    mobile: Pane;
    show: (pane: Pane) => void;
    toggle: (pane: 'sidebar' | 'list') => void;
    toggleSection: (id: string) => void;
  }
>((set) => ({
  ...readPanes(),
  mobile: 'list',
  show: (mobile) => set({ mobile }),
  toggle: (pane) =>
    set(({ sidebar, list, collapsed }) =>
      persist({
        sidebar: pane === 'sidebar' ? !sidebar : sidebar,
        list: pane === 'list' ? !list : list,
        collapsed,
      }),
    ),
  toggleSection: (id) =>
    set(({ sidebar, list, collapsed }) =>
      persist({
        sidebar,
        list,
        collapsed: collapsed.includes(id)
          ? collapsed.filter((item) => item !== id)
          : [...collapsed, id],
      }),
    ),
}));
