import { setApiTarget } from './api.js';
import { LocalRepository } from './localRepository.js';
import { ApiError } from './repository.js';
import { syncTransport } from './sync-transport.js';
import type { PullPage, PushResult } from './sync-engine.js';
import type { WorkerRequest, WorkerReply } from './sync-worker-contract.js';

const active = new Map<number, AbortController>();
let local: LocalRepository | undefined;
let pull: { id: number; page: PullPage } | undefined;
let push: { id: number; result: PushResult } | undefined;
const reply = (message: WorkerReply) => globalThis.postMessage(message);

globalThis.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  if ('cancel' in data) {
    active.get(data.id)?.abort();
    if (pull?.id === data.id) pull = undefined;
    if (push?.id === data.id) push = undefined;
    return;
  }
  const { id, binding, job } = data;
  setApiTarget(binding.api);
  const repo = (local ??= new LocalRepository(undefined, binding.database));
  const control = new AbortController();
  active.set(id, control);
  const run = async () => {
    const transport = syncTransport(binding.account);
    switch (job.kind) {
      case 'pull': {
        pull = undefined;
        const page = await transport.pull(job.cursor, control.signal);
        control.signal.throwIfAborted();
        pull = { id, page };
        const { nextCursor, hasMore, remaining, changes } = page;
        return {
          receipt: id,
          nextCursor,
          hasMore,
          remaining,
          changes: { length: changes.length },
        };
      }
      case 'push': {
        push = undefined;
        const result = await transport.push(job.operations, control.signal);
        control.signal.throwIfAborted();
        push = { id, result };
        return {
          receipt: id,
          results: result.results.map(({ opId, status, message }) => ({
            opId,
            status,
            message,
          })),
        };
      }
      case 'applyPull': {
        if (!pull || pull.id !== job.receipt)
          throw new Error('Sync pull receipt expired.');
        const { page } = pull;
        pull = undefined;
        await repo.applyPull(page, binding.revision);
        return;
      }
      case 'applyPush': {
        if (!push || push.id !== job.receipt)
          throw new Error('Sync push receipt expired.');
        const { result } = push;
        push = undefined;
        await repo.applyPush(result, binding.revision);
        return;
      }
    }
  };
  void run()
    .then(
      (value) => reply({ id, value }),
      (error: unknown) =>
        reply({
          id,
          message:
            error instanceof Error ? error.message : 'Background sync failed.',
          status: error instanceof ApiError ? error.status : undefined,
        }),
    )
    .finally(() => active.delete(id));
};
