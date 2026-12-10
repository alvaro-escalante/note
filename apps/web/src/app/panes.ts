import { flushSync } from 'react-dom';
import { create } from 'zustand';

type Layout = { sidebar: boolean; list: boolean };
type Preferences = Layout & {
  collapsed: string[];
  listWidth?: number;
  /** The panels that were showing when focus mode began; restored on exit. */
  beforeFocus?: Layout;
};
type Pane = 'sidebar' | 'list' | 'editor';
const key = 'notex:panes';
export const minListWidth = 200;
export const maxListWidth = 480;
const isLayout = (value: unknown): value is Layout =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Layout).sidebar === 'boolean' &&
  typeof (value as Layout).list === 'boolean';
export const clampListWidth = (width: number, max = maxListWidth) =>
  Math.max(minListWidth, Math.min(max, Math.round(width)));

export const readPanes = (): Preferences => {
  const defaults = {
    sidebar: true,
    list: true,
    collapsed: [],
    listWidth: undefined,
    beforeFocus: undefined,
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
      beforeFocus: isLayout(stored?.beforeFocus)
        ? { sidebar: stored.beforeFocus.sidebar, list: stored.beforeFocus.list }
        : defaults.beforeFocus,
    };
  } catch {
    return defaults;
  }
};

const persist = (prefs: Preferences) => {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    /* Private or restricted storage: keep preferences in memory. */
  }
  return prefs;
};

/** Phone screens, from the outside in: folders, then notes, then a note. */
const depth: Record<Pane, number> = { sidebar: 0, list: 1, editor: 2 };

/**
 * On a phone, the next screen slides in: from the right going into a folder
 * or a note, from the left coming back. Elsewhere (and with reduced motion,
 * or a browser without view transitions) the change is immediate.
 */
const slide = (from: Pane, to: Pane, update: () => void) => {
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
};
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
  // Toggling a panel by hand ends any focus mode, so its saved layout goes.
  toggle: (pane) =>
    set(({ sidebar, list, collapsed, listWidth }) =>
      persist({
        sidebar: pane === 'sidebar' ? !sidebar : sidebar,
        list: pane === 'list' ? !list : list,
        collapsed,
        listWidth,
        beforeFocus: undefined,
      }),
    ),
  // Focus mode hides both panels and remembers which were showing; leaving it
  // brings back that layout (both panels when there is none to restore).
  focus: () =>
    set(({ sidebar, list, collapsed, listWidth, beforeFocus }) =>
      persist(
        sidebar || list
          ? {
              sidebar: false,
              list: false,
              collapsed,
              listWidth,
              beforeFocus: { sidebar, list },
            }
          : {
              ...(beforeFocus ?? { sidebar: true, list: true }),
              collapsed,
              listWidth,
              beforeFocus: undefined,
            },
      ),
    ),
  toggleSection: (id) =>
    set(({ sidebar, list, collapsed, listWidth, beforeFocus }) =>
      persist({
        sidebar,
        list,
        listWidth,
        beforeFocus,
        collapsed: collapsed.includes(id)
          ? collapsed.filter((item) => item !== id)
          : [...collapsed, id],
      }),
    ),
  resizeList: (width) =>
    set(({ sidebar, list, collapsed, beforeFocus }) =>
      persist({
        sidebar,
        list,
        collapsed,
        beforeFocus,
        listWidth: clampListWidth(width),
      }),
    ),
}));
