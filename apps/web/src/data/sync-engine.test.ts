import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createLeader } from './leader.js';
import { ApiError } from './repository.js';
import {
  SyncEngine,
  type Lead,
  type SyncStore,
  type SyncTransport,
} from './sync-engine.js';
import type { SyncOperation } from '@note/shared';

const id = '97cb9ca6-9791-4934-9555-36b169e8cad8';
const operation = {
  opId: id,
  kind: 'note',
  action: 'delete',
  id,
} satisfies SyncOperation;
const lead: Lead = async (work, signal) => {
  await work(signal);
  return true;
};

const fixture = () => {
  let queue = [operation] as SyncOperation[];
  let cursor = '0';
  let lastPulledAt: number | undefined;
  const store: SyncStore = {
    getCursor: async () => cursor,
    lastPulledAt: async () => lastPulledAt,
    takeBatch: async () => queue,
    applyPush: async () => {
      queue = [];
    },
    applyPull: async (page) => {
      cursor = page.nextCursor;
      if (!page.hasMore) lastPulledAt = Date.now();
    },
  };
  const transport: SyncTransport = {
    push: async () => ({
      results: [{ opId: operation.opId, status: 'applied' }],
    }),
    pull: async () => ({ changes: [], nextCursor: '1', hasMore: false }),
  };
  return { store, transport };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('retains the offline queue, replays a lost acknowledgement and backs off', async () => {
  const { store, transport } = fixture();
  const push = vi
    .spyOn(transport, 'push')
    .mockRejectedValueOnce(new Error('Connection interrupted'));
  let online = false;
  const engine = new SyncEngine(
    store,
    transport,
    lead,
    undefined,
    () => online,
    () => 0.5,
  );
  const stop = engine.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(engine.getSnapshot().status).toBe('offline');
  expect(push).not.toHaveBeenCalled();
  online = true;
  engine.wake(0);
  await vi.advanceTimersByTimeAsync(0);
  expect(engine.getSnapshot().status).toBe('error');
  engine.wake(0);
  await vi.advanceTimersByTimeAsync(999);
  expect(push).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(push).toHaveBeenCalledTimes(2);
  expect(push.mock.calls.map(([ops]) => ops)).toEqual([
    [operation],
    [operation],
  ]);
  expect(engine.getSnapshot().status).toBe('synced');
  stop();
});

it('stops network retries on 401 until reauthentication', async () => {
  const { store, transport } = fixture();
  const push = vi
    .spyOn(transport, 'push')
    .mockRejectedValueOnce(new ApiError(401, 'Expired'));
  const engine = new SyncEngine(store, transport, lead, undefined, () => true);
  const stop = engine.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(engine.getSnapshot().status).toBe('auth');
  expect(await store.takeBatch(10)).toEqual([operation]);
  engine.wake(0);
  await vi.advanceTimersByTimeAsync(60000);
  expect(push).toHaveBeenCalledTimes(1);
  engine.retry();
  await vi.advanceTimersByTimeAsync(0);
  expect(engine.getSnapshot().status).toBe('synced');
  stop();
});

it('applies each pull page before submitting its cursor again', async () => {
  const { store, transport } = fixture();
  const tombstone = {
    kind: 'purgedNote',
    row: { id, serverSeq: '1' },
  } as const;
  const pull = vi
    .spyOn(transport, 'pull')
    .mockResolvedValueOnce({
      changes: [tombstone],
      nextCursor: '1',
      hasMore: true,
    })
    .mockResolvedValueOnce({ changes: [], nextCursor: '2', hasMore: false });
  const apply = vi.spyOn(store, 'applyPull');
  const engine = new SyncEngine(store, transport, lead, undefined, () => true);
  const stop = engine.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(pull.mock.calls.map(([cursor]) => cursor)).toEqual(['0', '1']);
  expect(apply).toHaveBeenNthCalledWith(1, {
    changes: [tombstone],
    nextCursor: '1',
    hasMore: true,
  });
  expect(await store.getCursor()).toBe('2');
  expect(engine.getSnapshot()).toMatchObject({ initial: false, rows: 1 });
  stop();
});

it('pushes after the trailing quiet period even if a pull wakes it early', async () => {
  const { store, transport } = fixture();
  const take = vi.spyOn(store, 'takeBatch').mockResolvedValueOnce([]);
  const push = vi.spyOn(transport, 'push');
  const engine = new SyncEngine(store, transport, lead, undefined, () => true);
  const stop = engine.start();
  await vi.advanceTimersByTimeAsync(0);
  engine.localWrite();
  await vi.advanceTimersByTimeAsync(2000);
  engine.localWrite();
  engine.wake(0);
  await vi.advanceTimersByTimeAsync(9999);
  expect(take).toHaveBeenCalledTimes(1);
  expect(push).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(push).toHaveBeenCalledTimes(1);
  stop();
});

it('does not defer a pending push past sixty seconds of repeated writes', async () => {
  const { store, transport } = fixture();
  vi.spyOn(store, 'takeBatch').mockResolvedValueOnce([]);
  const push = vi.spyOn(transport, 'push');
  const engine = new SyncEngine(store, transport, lead, undefined, () => true);
  const stop = engine.start();
  await vi.advanceTimersByTimeAsync(0);
  engine.localWrite();
  for (let i = 0; i < 7; i++) {
    await vi.advanceTimersByTimeAsync(8000);
    engine.localWrite();
  }
  await vi.advanceTimersByTimeAsync(3999);
  expect(push).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(push).toHaveBeenCalledTimes(1);
  stop();
});

it('atomically excludes a second fallback tab until the first finishes', async () => {
  vi.useRealTimers();
  const name = crypto.randomUUID();
  const first = createLeader(name);
  const second = createLeader(name);
  let finish!: () => void;
  let entered!: () => void;
  const hold = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const signal = new AbortController().signal;
  const one = first(async () => {
    entered();
    await hold;
  }, signal);
  await ready;
  const work = vi.fn(async () => {});
  expect(await second(work, signal)).toBe(false);
  expect(work).not.toHaveBeenCalled();
  finish();
  expect(await one).toBe(true);
  expect(await second(work, signal)).toBe(true);
  expect(work).toHaveBeenCalledTimes(1);
});

it('holds list changes a server without lists rejects and keeps syncing notes', async () => {
  const listOp = {
    opId: '5e4a7c39-0d6b-4a46-9d4b-0b7d2b8a1f11',
    kind: 'list',
    action: 'delete',
    id: '6f1d2c3b-4a5e-4f60-8a71-92b3c4d5e6f7',
  } satisfies SyncOperation;
  let queue: SyncOperation[] = [listOp, operation];
  const store: SyncStore = {
    getCursor: async () => '0',
    lastPulledAt: async () => undefined,
    takeBatch: async (_limit, hold) =>
      queue.filter((op) => !hold?.has(op.kind)).slice(0, 1),
    applyPush: async (result) => {
      queue = queue.filter((op) => op.opId !== result.results[0]?.opId);
    },
    applyPull: async () => {},
  };
  const transport: SyncTransport = {
    push: vi.fn(async (ops: SyncOperation[]) => {
      if (ops[0]!.kind === 'list')
        throw new ApiError(400, 'operations.0.kind: Invalid discriminator');
      return { results: [{ opId: ops[0]!.opId, status: 'applied' as const }] };
    }),
    pull: async () => ({ changes: [], nextCursor: '1', hasMore: false }),
  };
  const engine = new SyncEngine(store, transport, lead, undefined, () => true);
  const stop = engine.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(queue).toEqual([listOp]);
  expect(engine.getSnapshot().status).toBe('synced');
  stop();
});
