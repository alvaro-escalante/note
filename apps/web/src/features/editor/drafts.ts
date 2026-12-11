import { noteBody, type NoteBody } from '@note/shared';
import {
  isApiError,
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
  if (value && typeof value === 'object') {
    const fields = Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`)
      .join(',');
    return `{${fields}}`;
  }
  return JSON.stringify(value);
};
export const sameBody = (a: NoteBody, b: NoteBody) =>
  a === b || stable(a) === stable(b);

export type Drafts = {
  recoveryPrefix?: string;
  edited?: (at: number) => void;
  saved: (note: Note) => void;
  repository: NotesRepository;
  drafts: Map<string, Draft>;
  timers: Map<string, ReturnType<typeof setTimeout>>;
  active: Map<string, Promise<void>>;
  creations: Map<string, Promise<Note>>;
  ownSaves: Map<string, Pick<Note, 'body' | 'bodyHash' | 'editedAt'>>;
  listeners: Set<() => void>;
  checkpoint(): boolean;
  get: (id: string) => Draft;
  isOwnBody(note: Note): boolean;
  hasPending: () => boolean;
  subscribe: (listener: () => void) => () => void;
  set(id: string, draft: Draft): void;
  schedule(id: string, delay: number): void;
  edit(id: string, body: Edit['body']): void;
  retry: () => void;
  flushAll: () => Promise<void>;
  trackCreation(id: string, creation: Promise<Note>): void;
  forget(id: string): void;
  flush(id: string, immediate?: boolean): Promise<void>;
};

// What every Drafts does; each one made by newDrafts() inherits it.
const draftsPrototype: ThisType<Drafts> &
  Pick<
    Drafts,
    | 'checkpoint'
    | 'isOwnBody'
    | 'set'
    | 'schedule'
    | 'edit'
    | 'trackCreation'
    | 'forget'
    | 'flush'
  > = {
  checkpoint(): boolean {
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
  },

  isOwnBody(note: Note): boolean {
    const saved = this.ownSaves.get(note.id);
    return (
      saved?.body === note.body ||
      !!(
        note.bodyHash &&
        saved?.bodyHash === note.bodyHash &&
        saved.editedAt === note.editedAt
      )
    );
  },

  set(id: string, draft: Draft): void {
    this.drafts.set(id, draft);
    for (const listener of this.listeners) listener();
  },

  schedule(id: string, delay: number): void {
    clearTimeout(this.timers.get(id));
    this.timers.set(
      id,
      setTimeout(() => {
        void this.flush(id, false);
      }, delay),
    );
  },

  edit(id: string, body: Edit['body']): void {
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
  },

  trackCreation(id: string, creation: Promise<Note>): void {
    this.creations.set(id, creation);
    void creation.then(
      () => {
        if (this.creations.get(id) === creation) this.creations.delete(id);
        if (this.get(id).status === 'error') this.schedule(id, 0);
      },
      // Keep a failed creation as a gate until explicitly retried.
      () => {},
    );
  },

  forget(id: string): void {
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
  },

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
        if (isApiError(error) && error.status === 404) {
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
  },
};

export const newDrafts = (
  repository: NotesRepository,
  saved: (note: Note) => void,
  edited?: (at: number) => void,
  recoveryPrefix?: string,
): Drafts => {
  const drafts: Drafts = Object.create(draftsPrototype);
  drafts.repository = repository;
  drafts.saved = saved;
  drafts.edited = edited;
  drafts.recoveryPrefix = recoveryPrefix;
  drafts.drafts = new Map<string, Draft>();
  drafts.timers = new Map<string, ReturnType<typeof setTimeout>>();
  drafts.active = new Map<string, Promise<void>>();
  drafts.creations = new Map<string, Promise<Note>>();
  drafts.ownSaves = new Map<
    string,
    Pick<Note, 'body' | 'bodyHash' | 'editedAt'>
  >();
  drafts.listeners = new Set<() => void>();
  drafts.get = (id: string) => drafts.drafts.get(id) ?? idle;
  drafts.hasPending = () =>
    [...drafts.drafts.values()].some((draft) => draft.pending);
  drafts.subscribe = (listener: () => void) => {
    drafts.listeners.add(listener);
    return () => {
      drafts.listeners.delete(listener);
    };
  };
  drafts.retry = () => {
    for (const [id, draft] of drafts.drafts)
      if (draft.pending) drafts.schedule(id, 0);
  };
  drafts.flushAll = async (): Promise<void> => {
    await Promise.allSettled([
      ...drafts.creations.values(),
      ...[...drafts.drafts.keys()].map((id) => drafts.flush(id)),
    ]);
  };
  if (!recoveryPrefix) return drafts;
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(recoveryPrefix)) continue;
      const id = noteId.safeParse(key.slice(recoveryPrefix.length));
      const entry = localStorage.getItem(key);
      if (!id.success || !entry) continue;
      const editedAt = instant.parse(entry.slice(0, 24));
      const body = noteBody.parse(JSON.parse(entry.slice(24)));
      drafts.drafts.set(id.data, {
        status: 'pending',
        pending: { body, editedAt },
      });
    }
  } catch (error) {
    console.error('Could not recover a closing-tab draft', error);
  }
  return drafts;
};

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
