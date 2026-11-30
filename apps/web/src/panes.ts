import { create } from 'zustand';

type Preferences = {
  sidebar: boolean;
  list: boolean;
  collapsed: string[];
  listWidth?: number;
};
type Pane = 'sidebar' | 'list' | 'editor';
const key = 'notex:panes';
export const minListWidth = 200;
export const maxListWidth = 480;
export const clampListWidth = (width: number, max = maxListWidth) =>
  Math.max(minListWidth, Math.min(max, Math.round(width)));

export function readPanes(): Preferences {
  const defaults = {
    sidebar: true,
    list: true,
    collapsed: [],
    listWidth: undefined,
  };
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
      listWidth:
        typeof stored?.listWidth === 'number' &&
        Number.isFinite(stored.listWidth)
          ? clampListWidth(stored.listWidth)
          : defaults.listWidth,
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
    focus: () => void;
    toggleSection: (id: string) => void;
    resizeList: (width: number) => void;
  }
>((set) => ({
  ...readPanes(),
  mobile: 'list',
  show: (mobile) => set({ mobile }),
  toggle: (pane) =>
    set(({ sidebar, list, collapsed, listWidth }) =>
      persist({
        sidebar: pane === 'sidebar' ? !sidebar : sidebar,
        list: pane === 'list' ? !list : list,
        collapsed,
        listWidth,
      }),
    ),
  // Focus mode hides both panels; with both hidden it shows them again.
  focus: () =>
    set(({ sidebar, list, collapsed, listWidth }) => {
      const show = !sidebar && !list;
      return persist({ sidebar: show, list: show, collapsed, listWidth });
    }),
  toggleSection: (id) =>
    set(({ sidebar, list, collapsed, listWidth }) =>
      persist({
        sidebar,
        list,
        listWidth,
        collapsed: collapsed.includes(id)
          ? collapsed.filter((item) => item !== id)
          : [...collapsed, id],
      }),
    ),
  resizeList: (width) =>
    set(({ sidebar, list, collapsed }) =>
      persist({ sidebar, list, collapsed, listWidth: clampListWidth(width) }),
    ),
}));
