import type { Scope } from '../features/sidebar/model.js';

// Where this device was: the sidebar scope and the note on screen. Startup
// reopens exactly that, the last note viewed (edited or not). Kept in
// localStorage only: every device has its own place.
export type LastView = {
  scope: Scope;
  noteId?: string;
};

const builtin = new Set(['all', 'allLists', 'pinned', 'trash', 'unsectioned']);
const entity = new Set(['section', 'folder', 'tag', 'smart']);

export const lastViewKey = (account: string) => `notex-last-view:${account}`;

const parseScope = (scope: unknown): Scope | undefined => {
  if (!scope || typeof scope !== 'object') return undefined;
  const { kind, id } = scope as { kind?: unknown; id?: unknown };
  const valid =
    typeof kind === 'string' &&
    (builtin.has(kind) || (entity.has(kind) && typeof id === 'string'));
  if (!valid) return undefined;
  return (builtin.has(kind) ? { kind } : { kind, id }) as Scope;
};

export const readLastView = (key: string): LastView | undefined => {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!raw || typeof raw !== 'object') return undefined;
    const { scope, noteId } = raw as { scope?: unknown; noteId?: unknown };
    const parsed = parseScope(scope);
    if (!parsed) return undefined;
    return {
      scope: parsed,
      noteId: typeof noteId === 'string' ? noteId : undefined,
    };
  } catch {
    return undefined;
  }
};

export const writeLastView = (key: string, view: LastView) => {
  try {
    localStorage.setItem(
      key,
      JSON.stringify({ scope: view.scope, noteId: view.noteId }),
    );
  } catch {
    // Storage full or unavailable: the next launch opens All Notes.
  }
};
