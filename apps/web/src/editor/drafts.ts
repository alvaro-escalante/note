import type { NoteBody } from '@notex/shared';
import type { Note, NotesRepository } from '../data/repository.js';

type Edit = { body: NoteBody; editedAt: string };
export type Draft = {
  pending?: Edit;
  conflict?: boolean;
  status: 'saved' | 'saving' | 'error';
  error?: string;
};
const idle: Draft = { status: 'saved' };

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
export const sameBody = (a: NoteBody, b: NoteBody) => stable(a) === stable(b);

export class Drafts {
  private drafts = new Map<string, Draft>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private active = new Map<string, Promise<void>>();
  private listeners = new Set<() => void>();

  constructor(
    private repository: NotesRepository,
    private saved: (note: Note) => void,
    private writeThrough = false,
  ) {}
  get = (id: string) => this.drafts.get(id) ?? idle;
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
        void this.flush(id);
      }, delay),
    );
  }
  edit(id: string, body: NoteBody) {
    const previous = this.get(id);
    const time = Math.max(
      Date.now(),
      previous.pending ? Date.parse(previous.pending.editedAt) + 1 : 0,
    );
    this.set(id, {
      ...previous,
      pending: { body, editedAt: new Date(time).toISOString() },
      status: 'saving',
      conflict: false,
    });
    if (this.writeThrough) {
      if (!this.active.has(id)) void this.flush(id);
    } else this.schedule(id, 600);
  }
  retry = () => {
    for (const [id, draft] of this.drafts)
      if (draft.pending) this.schedule(id, 0);
  };
  async flush(id: string): Promise<void> {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    const existing = this.active.get(id);
    if (existing) {
      await existing;
      if (this.get(id).status !== 'error') await this.flush(id);
      return;
    }
    const { pending } = this.get(id);
    if (!pending) return;
    this.set(id, { ...this.get(id), status: 'saving', error: undefined });
    const task = Promise.resolve()
      .then(() => this.repository.updateNote(id, pending))
      .then(
        (note) => {
          const current = this.get(id);
          this.saved(note);
          if (current.pending === pending) {
            const conflict = !sameBody(pending.body, note.body);
            if (conflict) this.set(id, { status: 'saved', conflict });
            else {
              this.drafts.delete(id);
              for (const listener of this.listeners) listener();
            }
          }
        },
        (error: unknown) => {
          this.set(id, {
            ...this.get(id),
            status: 'error',
            error: error instanceof Error ? error.message : 'Save failed',
          });
          this.schedule(id, 5000);
        },
      )
      .finally(() => {
        this.active.delete(id);
        const current = this.get(id);
        if (
          this.writeThrough &&
          current.pending &&
          current.pending !== pending &&
          current.status !== 'error'
        )
          void this.flush(id);
      });
    this.active.set(id, task);
    await task;
  }
}
