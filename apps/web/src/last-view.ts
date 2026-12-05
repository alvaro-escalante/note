import type { Scope } from './sidebar.js';

// The view this device last showed (sidebar scope and open note). Kept in
// localStorage only: every device restores its own place, nothing syncs.
export type LastView = { scope: Scope; noteId?: string };

const builtin = new Set(['all', 'pinned', 'trash', 'unsectioned']);
const entity = new Set(['section', 'folder', 'tag', 'smart']);

export const lastViewKey = (account: string) => `notex-last-view:${account}`;

export function readLastView(key: string): LastView | undefined {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!raw || typeof raw !== 'object') return undefined;
    const { scope, noteId } = raw as { scope?: unknown; noteId?: unknown };
    if (!scope || typeof scope !== 'object') return undefined;
    const { kind, id } = scope as { kind?: unknown; id?: unknown };
    const valid =
      typeof kind === 'string' &&
      (builtin.has(kind) || (entity.has(kind) && typeof id === 'string'));
    if (!valid) return undefined;
    return {
      scope: (builtin.has(kind) ? { kind } : { kind, id }) as Scope,
      noteId: typeof noteId === 'string' ? noteId : undefined,
    };
  } catch {
    return undefined;
  }
}

export function writeLastView(key: string, view: LastView) {
  try {
    localStorage.setItem(key, JSON.stringify(view));
  } catch {
    // Storage full or unavailable: the next launch opens All Notes.
  }
}
