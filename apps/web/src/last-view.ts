import type { Scope } from './sidebar.js';

// Where this device was (sidebar scope and open note), and where it last
// edited a note. Startup reopens the last edited note in its view, else the
// last view. Kept in localStorage only: every device has its own place.
export type LastView = {
  scope: Scope;
  noteId?: string;
  edited?: { scope: Scope; noteId: string };
};

const builtin = new Set(['all', 'pinned', 'trash', 'unsectioned']);
const entity = new Set(['section', 'folder', 'tag', 'smart']);

export const lastViewKey = (account: string) => `notex-last-view:${account}`;

function parseScope(scope: unknown): Scope | undefined {
  if (!scope || typeof scope !== 'object') return undefined;
  const { kind, id } = scope as { kind?: unknown; id?: unknown };
  const valid =
    typeof kind === 'string' &&
    (builtin.has(kind) || (entity.has(kind) && typeof id === 'string'));
  if (!valid) return undefined;
  return (builtin.has(kind) ? { kind } : { kind, id }) as Scope;
}

export function readLastView(key: string): LastView | undefined {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!raw || typeof raw !== 'object') return undefined;
    const { scope, noteId, edited } = raw as {
      scope?: unknown;
      noteId?: unknown;
      edited?: { scope?: unknown; noteId?: unknown } | null;
    };
    const parsed = parseScope(scope);
    if (!parsed) return undefined;
    const editedScope =
      edited && typeof edited === 'object'
        ? parseScope(edited.scope)
        : undefined;
    return {
      scope: parsed,
      noteId: typeof noteId === 'string' ? noteId : undefined,
      edited:
        editedScope && typeof edited?.noteId === 'string'
          ? { scope: editedScope, noteId: edited.noteId }
          : undefined,
    };
  } catch {
    return undefined;
  }
}

/** The view to open at startup: the last edit's, else the last one seen. */
export const startView = (view: LastView | undefined) => view?.edited ?? view;

export function writeLastView(key: string, view: LastView) {
  try {
    localStorage.setItem(key, JSON.stringify(view));
  } catch {
    // Storage full or unavailable: the next launch opens All Notes.
  }
}
