import { flushSync } from 'react-dom';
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

/** Phone screens, from the outside in: folders, then notes, then a note. */
const depth: Record<Pane, number> = { sidebar: 0, list: 1, editor: 2 };

/**
 * On a phone, the next screen slides in: from the right going into a folder
 * or a note, from the left coming back. Elsewhere (and with reduced motion,
 * or a browser without view transitions) the change is immediate.
 */
function slide(from: Pane, to: Pane, update: () => void) {
  const doc = typeof document === 'undefined' ? undefined : document;
  if (
    !doc?.startViewTransition ||
    !window.matchMedia?.('(max-width: 760px)').matches ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return update();
  const root = doc.documentElement;
  root.dataset.slide = depth[to] > depth[from] ? 'forward' : 'back';
  const transition = doc.startViewTransition(() => flushSync(update));
  sliding += 1;
  void transition.finished.finally(() => {
    sliding -= 1;
    if (!sliding) delete root.dataset.slide;
  });
}
let sliding = 0;

export const usePanes = create<
  Preferences & {
    mobile: Pane;
    show: (pane: Pane) => void;
    toggle: (pane: 'sidebar' | 'list') => void;
    focus: () => void;
    toggleSection: (id: string) => void;
    resizeList: (width: number) => void;
  }
>((set, get) => ({
  ...readPanes(),
  mobile: 'list',
  show: (mobile) => {
    const from = get().mobile;
    if (from === mobile) return;
    slide(from, mobile, () => set({ mobile }));
  },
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
