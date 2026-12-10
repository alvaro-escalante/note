import { noteBody, type NoteBody } from '@note/shared';
import {
  ApiError,
  type Note,
  type NotesRepository,
} from '../../data/repository.js';
import { saveTiming } from '../../data/save-config.js';
import { id as noteId, instant } from '@note/shared';

type Edit = { body: NoteBody | (() => unknown); editedAt: string };
export type Draft = {
  pending?: Edit;
  conflict?: boolean;
  conflictBody?: NoteBody;
  status: 'saved' | 'pending' | 'error';
  error?: string;
};
const idle: Draft = { status: 'saved' };

const stable = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
};
export const sameBody = (a: NoteBody, b: NoteBody) =>
  a === b || stable(a) === stable(b);

export class Drafts {
  private drafts = new Map<string, Draft>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private active = new Map<string, Promise<void>>();
  private creations = new Map<string, Promise<Note>>();
  private ownSaves = new Map<
    string,
    Pick<Note, 'body' | 'bodyHash' | 'editedAt'>
  >();
  private listeners = new Set<() => void>();

  constructor(
    private repository: NotesRepository,
    private saved: (note: Note) => void,
    private edited?: (at: number) => void,
    private recoveryPrefix?: string,
  ) {
    if (!recoveryPrefix) return;
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(recoveryPrefix)) continue;
        const id = noteId.safeParse(key.slice(recoveryPrefix.length));
        const entry = localStorage.getItem(key);
        if (!id.success || !entry) continue;
        const editedAt = instant.parse(entry.slice(0, 24));
        const body = noteBody.parse(JSON.parse(entry.slice(24)));
        this.drafts.set(id.data, {
          status: 'pending',
          pending: { body, editedAt },
        });
      }
    } catch (error) {
      console.error('Could not recover a closing-tab draft', error);
    }
  }
  checkpoint() {
    if (!this.recoveryPrefix) return !this.hasPending();
    try {
      for (const [id, { pending }] of this.drafts) {
        if (!pending) continue;
        const key = this.recoveryPrefix + id;
        const previous = localStorage.getItem(key);
        if (previous && previous.slice(0, 24) >= pending.editedAt) continue;
        const body =
          typeof pending.body === 'function' ? pending.body() : pending.body;
        localStorage.setItem(key, pending.editedAt + JSON.stringify(body));
      }
      return true;
    } catch (error) {
      console.error('Could not checkpoint closing-tab drafts', error);
      return false;
    }
  }
  get = (id: string) => this.drafts.get(id) ?? idle;
  isOwnBody(note: Note) {
    const saved = this.ownSaves.get(note.id);
    return (
      saved?.body === note.body ||
      !!(
        note.bodyHash &&
        saved?.bodyHash === note.bodyHash &&
        saved.editedAt === note.editedAt
      )
    );
  }
  hasPending = () => [...this.drafts.values()].some((draft) => draft.pending);
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private set(id: string, draft: Draft) {
    this.drafts.set(id, draft);
    for (const listener of this.listeners) listener();
  }
  private schedule(id: string, delay: number) {
    clearTimeout(this.timers.get(id));
    this.timers.set(
      id,
      setTimeout(() => {
        void this.flush(id, false);
      }, delay),
    );
  }
  edit(id: string, body: Edit['body']) {
    const previous = this.get(id);
    const time = Math.max(
      Date.now(),
      previous.pending ? Date.parse(previous.pending.editedAt) + 1 : 0,
    );
    const next: Draft = {
      ...previous,
      pending: { body, editedAt: new Date(time).toISOString() },
      status: 'pending',
      conflict: false,
      conflictBody: undefined,
    };
    if (previous.status === 'pending') this.drafts.set(id, next);
    else this.set(id, next);
    this.schedule(id, saveTiming.draftIdleMs);
    this.edited?.(time);
  }
  retry = () => {
    for (const [id, draft] of this.drafts)
      if (draft.pending) this.schedule(id, 0);
  };
  flushAll = async (): Promise<void> => {
    await Promise.allSettled([
      ...this.creations.values(),
      ...[...this.drafts.keys()].map((id) => this.flush(id)),
    ]);
  };
  trackCreation(id: string, creation: Promise<Note>) {
    this.creations.set(id, creation);
    void creation.then(
      () => {
        if (this.creations.get(id) === creation) this.creations.delete(id);
        if (this.get(id).status === 'error') this.schedule(id, 0);
      },
      // Keep a failed creation as a gate until explicitly retried.
      () => {},
    );
  }
  private forget(id: string) {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    if (this.recoveryPrefix)
      try {
        localStorage.removeItem(this.recoveryPrefix + id);
      } catch (error) {
        console.error('Could not remove the recovered draft', error);
      }
    if (this.drafts.delete(id))
      for (const listener of this.listeners) listener();
  }
  async flush(id: string, immediate = true): Promise<void> {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    const existing = this.active.get(id);
    if (existing) {
      await existing;
      if (
        (immediate || !this.timers.has(id)) &&
        this.get(id).status !== 'error'
      )
        await this.flush(id, immediate);
      return;
    }
    const { pending } = this.get(id);
    if (!pending) return;
    if (this.get(id).status === 'error')
      this.set(id, { ...this.get(id), status: 'pending', error: undefined });
    const task = Promise.resolve()
      .then(async () => {
        await this.creations.get(id);
        const body =
          typeof pending.body === 'function'
            ? noteBody.parse(pending.body())
            : pending.body;
        const update = { body, editedAt: pending.editedAt };
        const note = await this.repository.updateNote(id, update, {
          immediate,
        });
        if (this.recoveryPrefix) {
          try {
            const key = this.recoveryPrefix + id;
            if (
              (localStorage.getItem(key)?.slice(0, 24) ?? '~') <=
              pending.editedAt
            )
              localStorage.removeItem(key);
          } catch (error) {
            console.error('Could not remove the recovered draft', error);
          }
        }
        const current = this.get(id);
        const conflict = !sameBody(body, note.body);
        if (!conflict) this.ownSaves.set(id, note);
        this.saved(note);
        if (current.pending === pending) {
          if (conflict)
            this.set(id, {
              status: 'saved',
              conflict,
              conflictBody: note.body,
            });
          else {
            this.drafts.delete(id);
            for (const listener of this.listeners) listener();
          }
        }
      })
      .catch((error: unknown) => {
        // The note was deleted or purged (here or on another device): there is
        // nothing left to save into, so retrying would keep it pending forever.
        if (error instanceof ApiError && error.status === 404) {
          console.warn('Dropped an edit to a note that no longer exists', id);
          this.forget(id);
          return;
        }
        this.set(id, {
          ...this.get(id),
          status: 'error',
          error: error instanceof Error ? error.message : 'Save failed',
        });
        if (!this.creations.has(id)) this.schedule(id, saveTiming.draftRetryMs);
      })
      .finally(() => {
        this.active.delete(id);
      });
    this.active.set(id, task);
    await task;
  }
}

/**
 * Before signing out: give pending edits a few seconds to save locally, then
 * ask before discarding any that still have not. True means sign out.
 */
export const settleDraftsForSignOut = async (
  drafts: Pick<Drafts, 'flushAll' | 'hasPending'>,
  confirm: (message: string) => boolean = (message) => window.confirm(message),
  timeoutMs = 3000,
): Promise<boolean> => {
  if (!drafts.hasPending()) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    drafts.flushAll().catch(() => undefined),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    }),
  ]);
  clearTimeout(timer);
  return (
    !drafts.hasPending() ||
    confirm(
      "Some edits on this device haven't saved yet. Sign out anyway? Those edits will be lost.",
    )
  );
};
