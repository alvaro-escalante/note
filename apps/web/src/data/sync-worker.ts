import { ApiError } from './repository.js';
import type { SyncStore, SyncTransport } from './sync-engine.js';
import type {
  BackgroundPull,
  BackgroundPush,
  Job,
  WorkerBinding,
  WorkerReply,
  WorkerRequest,
} from './sync-worker-contract.js';

export const backgroundSync = (binding: WorkerBinding, store: SyncStore) => {
  let worker: Worker | undefined;
  let next = 0;
  const jobs = new Map<number, (result: WorkerReply) => void>();
  const stop = () => {
    worker?.terminate();
    worker = undefined;
    for (const [id, settle] of jobs)
      settle({ id, message: 'Background sync worker stopped.' });
  };
  const request = (job: Job, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    if (!worker) {
      const target = new Worker(new URL('./sync.worker.ts', import.meta.url), {
        type: 'module',
      });
      target.onmessage = ({ data }: MessageEvent<WorkerReply>) =>
        jobs.get(data.id)?.(data);
      target.onerror = target.onmessageerror = () => {
        if (worker === target) stop();
      };
      worker = target;
    }
    const target = worker;
    const id = ++next;
    return new Promise<BackgroundPull | BackgroundPush | undefined>(
      (resolve, reject) => {
        const send = (message: WorkerRequest) => target.postMessage(message);
        const cancel = () => {
          reject(signal?.reason);
          jobs.delete(id);
          send({ id, cancel: true });
        };
        jobs.set(id, (result) => {
          jobs.delete(id);
          signal?.removeEventListener('abort', cancel);
          if ('value' in result) resolve(result.value);
          else
            reject(
              result.status === undefined
                ? new Error(result.message)
                : new ApiError(result.status, result.message),
            );
        });
        signal?.addEventListener('abort', cancel, { once: true });
        try {
          send({ id, binding, job });
        } catch (error) {
          jobs.delete(id);
          signal?.removeEventListener('abort', cancel);
          reject(error);
        }
      },
    );
  };
  return {
    stop,
    store: {
      ...store,
      async applyPull({ receipt }) {
        await request({ kind: 'applyPull', receipt });
      },
      async applyPush({ receipt }) {
        await request({ kind: 'applyPush', receipt });
      },
    } satisfies SyncStore<BackgroundPull, BackgroundPush>,
    transport: {
      async pull(cursor, signal) {
        const page = await request({ kind: 'pull', cursor }, signal);
        if (!page || !('nextCursor' in page))
          throw new Error('Invalid background pull response.');
        return page;
      },
      async push(operations, signal) {
        const result = await request({ kind: 'push', operations }, signal);
        if (!result || !('results' in result))
          throw new Error('Invalid background push response.');
        return result;
      },
    } satisfies SyncTransport<BackgroundPull, BackgroundPush>,
  };
};
