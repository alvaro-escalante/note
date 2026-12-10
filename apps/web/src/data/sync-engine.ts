import type {
  SyncOperation,
  syncPullResponse,
  syncPushResponse,
} from '@note/shared';
import type { output } from 'zod';
import { ApiError } from './repository.js';
import { saveTiming } from './save-config.js';
import { t } from '../shared/i18n/i18n.js';

export type PullPage = output<typeof syncPullResponse>;
export type PushResult = output<typeof syncPushResponse>;
export type PullProgress = Pick<
  PullPage,
  'nextCursor' | 'hasMore' | 'remaining'
> & {
  changes: { length: number };
};
export type PushProgress = {
  results: Pick<PushResult['results'][number], 'opId' | 'status' | 'message'>[];
};
/** Kinds an older server may not know yet (lists came after v1.6). */
const newerKinds: ReadonlySet<SyncOperation['kind']> = new Set([
  'list',
  'listItem',
]);
/** How long such changes wait before the server is asked again. */
const holdMs = 10 * 60 * 1000;

export interface SyncStore<
  Pull extends PullProgress = PullPage,
  Push extends PushProgress = PushResult,
> {
  getCursor(): Promise<string>;
  lastPulledAt(): Promise<number | undefined>;
  takeBatch(
    limit: number,
    hold?: ReadonlySet<SyncOperation['kind']>,
  ): Promise<SyncOperation[]>;
  applyPush(result: Push): Promise<void>;
  applyPull(result: Pull): Promise<void>;
}
export interface SyncTransport<
  Pull extends PullProgress = PullPage,
  Push extends PushProgress = PushResult,
> {
  pull(since: string, signal: AbortSignal): Promise<Pull>;
  push(operations: SyncOperation[], signal: AbortSignal): Promise<Push>;
}
export type SyncState = {
  status: 'synced' | 'syncing' | 'offline' | 'error' | 'auth';
  lastSynced?: number;
  message?: string;
  initial: boolean;
  rows: number;
  total?: number;
  pushingNoteId?: string;
};
export type Lead = (
  work: (signal: AbortSignal) => Promise<void>,
  signal: AbortSignal,
) => Promise<boolean>;

export class SyncEngine<
  Pull extends PullProgress = PullPage,
  Push extends PushProgress = PushResult,
> {
  private state: SyncState = { status: 'syncing', initial: true, rows: 0 };
  private listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  private active?: AbortController;
  private enabled = false;
  private failures = 0;
  private again = false;
  private nextRetry = 0;
  private pushWindow?: { start: number; due: number };
  // A server from before lists rejects list changes outright. They wait on
  // this device (and are tried again now and then) while notes keep syncing.
  private held: { kinds: ReadonlySet<SyncOperation['kind']>; until: number } = {
    kinds: new Set(),
    until: 0,
  };
  private urgent = false;
  private lastEdit = -Infinity;
  private flushWaiters: (() => void)[] = [];
  preparePush?: () => Promise<void>;

  constructor(
    private store: SyncStore<Pull, Push>,
    private transport: SyncTransport<Pull, Push>,
    private lead: Lead,
    private uploads?: (signal: AbortSignal) => Promise<void>,
    private online = () => navigator.onLine,
    private random = Math.random,
  ) {}

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish(change: Partial<SyncState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
  start() {
    this.enabled = true;
    this.wake(0);
    return () => this.stop();
  }
  stop() {
    this.enabled = false;
    clearTimeout(this.timer);
    this.active?.abort();
    for (const resolve of this.flushWaiters.splice(0)) resolve();
  }
  flush = () => {
    if (!this.enabled || this.state.status === 'auth' || !this.online())
      return Promise.resolve();
    this.urgent = true;
    const done = new Promise<void>((resolve) =>
      this.flushWaiters.push(resolve),
    );
    this.retry();
    return done;
  };
  retry = () => {
    this.nextRetry = 0;
    this.failures = 0;
    this.pushWindow = undefined;
    if (this.state.status === 'auth')
      this.publish({ status: 'syncing', message: undefined });
    this.wake(0);
  };
  offline = () => {
    if (this.state.status === 'auth') return;
    this.active?.abort();
    this.publish({ status: 'offline' });
  };
  wake = (delay = 750) => {
    if (!this.enabled || this.state.status === 'auth') return;
    if (this.active) {
      this.again = true;
      return;
    }
    this.schedule(Math.max(delay, this.nextRetry - Date.now()));
  };
  localWrite = (editedAt = Date.now()) => {
    if (!this.enabled || this.state.status === 'auth') return;
    const now = Date.now();
    const start = this.pushWindow?.start ?? editedAt;
    const due = Math.min(
      Math.max(editedAt + saveTiming.pushIdleMs, this.pushWindow?.due ?? 0),
      start + saveTiming.pushMaxWaitMs,
    );
    this.pushWindow = { start, due };
    if (!this.active) this.schedule(Math.max(due, this.nextRetry) - now);
  };
  userEdit = (editedAt: number) => {
    this.lastEdit = Math.min(Date.now(), Math.max(this.lastEdit, editedAt));
    this.localWrite(editedAt);
  };
  private pushIsDeferred() {
    return this.pushWindow !== undefined && Date.now() < this.pushWindow.due;
  }
  private schedule(delay: number) {
    clearTimeout(this.timer);
    if (this.enabled)
      this.timer = setTimeout(
        () => void this.run(),
        this.pushWindow
          ? Math.min(
              delay,
              Math.max(this.pushWindow.due, this.nextRetry) - Date.now(),
            )
          : delay,
      );
  }
  private async run() {
    if (!this.enabled || this.active || this.state.status === 'auth') return;
    if (!this.online()) {
      this.publish({ status: 'offline' });
      for (const resolve of this.flushWaiters.splice(0)) resolve();
      this.schedule(15000);
      return;
    }
    const active = new AbortController();
    this.active = active;
    const forced = this.urgent;
    this.urgent = false;
    const waiters = this.flushWaiters.splice(0);
    let delay = 30000;
    try {
      const led = await this.lead(async (signal) => {
        signal.throwIfAborted();
        let cursor = await this.store.getCursor();
        const lastSynced = await this.store.lastPulledAt();
        this.publish({
          status: 'syncing',
          initial: lastSynced === undefined,
          lastSynced,
          message: undefined,
        });
        const rejected: string[] = [];
        for (let batch = 0; batch < 12; batch++) {
          signal.throwIfAborted();
          if (!forced && this.pushIsDeferred()) break;
          if (batch === 0) await this.preparePush?.();
          if (!forced && this.pushIsDeferred()) break;
          this.pushWindow = undefined;
          // One operation per request keeps combined bodies below the API JSON envelope limit.
          const hold =
            Date.now() < this.held.until ? this.held.kinds : undefined;
          const operations = await this.store.takeBatch(1, hold);
          if (!operations.length || (!forced && this.pushIsDeferred())) break;
          const operation = operations[0]!;
          this.publish({
            pushingNoteId: operation.kind === 'note' ? operation.id : undefined,
          });
          let result: Push;
          try {
            result = await this.transport.push(operations, signal);
          } catch (error) {
            if (
              error instanceof ApiError &&
              error.status === 400 &&
              newerKinds.has(operation.kind)
            ) {
              this.held = { kinds: newerKinds, until: Date.now() + holdMs };
              continue;
            }
            throw error;
          } finally {
            this.publish({ pushingNoteId: undefined });
          }
          signal.throwIfAborted();
          if (
            result.results.length !== operations.length ||
            result.results.some(
              (item, index) => item.opId !== operations[index]?.opId,
            )
          ) {
            throw new Error(
              'Sync response did not acknowledge the submitted operation.',
            );
          }
          await this.store.applyPush(result);
          for (const item of result.results)
            if (item.status === 'rejected' && item.message)
              rejected.push(item.message);
          if (batch === 11) this.again = true;
        }
        let more = true;
        while (more) {
          signal.throwIfAborted();
          const idle = () =>
            Date.now() >= this.lastEdit + saveTiming.pullEditIdleMs;
          if (!idle()) {
            delay = saveTiming.pullEditIdleMs;
            return;
          }
          const page = await this.transport.pull(cursor, signal);
          signal.throwIfAborted();
          if (!idle()) {
            // Leave the durable cursor unchanged; retry this page after idle.
            delay = saveTiming.pullEditIdleMs;
            return;
          }
          if (
            BigInt(page.nextCursor) < BigInt(cursor) ||
            (page.hasMore && BigInt(page.nextCursor) <= BigInt(cursor))
          )
            throw new Error('Sync cursor did not advance.');
          await this.store.applyPull(page);
          cursor = page.nextCursor;
          if (this.state.initial) {
            const rows = this.state.rows + page.changes.length;
            this.publish({
              rows,
              total:
                page.remaining === undefined
                  ? this.state.total
                  : rows + page.remaining,
            });
          }
          more = page.hasMore;
        }
        this.publish({
          status: rejected.length ? 'error' : 'synced',
          initial: false,
          lastSynced: Date.now(),
          message: rejected.join('; ') || undefined,
        });
        await this.uploads?.(signal);
        signal.throwIfAborted();
      }, active.signal);
      this.failures = 0;
      this.nextRetry = 0;
      if (!led) {
        delay = 3500;
        const lastSynced = await this.store.lastPulledAt();
        if (lastSynced !== undefined)
          this.publish({ status: 'synced', initial: false, lastSynced });
      }
    } catch (error) {
      if (active.signal.aborted) {
        delay = 1000;
      } else if (
        error instanceof ApiError &&
        [401, 403].includes(error.status)
      ) {
        this.publish({
          status: 'auth',
          message: t('Sign in again to sync. Local changes are safe.'),
        });
      } else {
        delay = Math.round(
          Math.min(60000, 1000 * 2 ** Math.min(this.failures++, 6)) *
            (0.75 + this.random() * 0.5),
        );
        this.nextRetry = Date.now() + delay;
        this.publish({
          status: this.online() ? 'error' : 'offline',
          message: error instanceof Error ? error.message : t('Sync failed.'),
        });
      }
    } finally {
      this.active = undefined;
      const needsAuth = this.getSnapshot().status === 'auth';
      if (this.again && !needsAuth && this.nextRetry === 0) delay = 750;
      this.again = false;
      for (const resolve of waiters) resolve();
      if (!needsAuth) this.schedule(this.urgent ? 0 : delay);
      else for (const resolve of this.flushWaiters.splice(0)) resolve();
    }
  }
}
