import type { SearchHit } from './repository.js';

export type SearchRequest = {
  id: number;
  database: string;
  revision: string;
  query: string;
  offset: number;
};
export type SearchReply =
  { id: number; hits: SearchHit[] } | { id: number; error: string };

let createWorker: (() => Worker) | undefined;
export const configureSearchWorker = (create: () => Worker) => {
  createWorker = create;
};

export const createBackgroundSearch = () => {
  if (!createWorker || typeof Worker !== 'function') return;
  const worker = createWorker();
  let next = 0;
  let closed = false;
  const pending = new Map<number, (reply: SearchReply) => void>();
  const close = () => {
    closed = true;
    worker.terminate();
    for (const [id, settle] of pending)
      settle({ id, error: 'The local search worker stopped.' });
  };
  worker.onmessage = ({ data }: MessageEvent<SearchReply>) =>
    pending.get(data.id)?.(data);
  worker.onerror = worker.onmessageerror = close;
  return {
    close,
    search(request: Omit<SearchRequest, 'id'>) {
      if (closed)
        return Promise.reject(new Error('The local search worker stopped.'));
      const id = ++next;
      return new Promise<SearchHit[]>((resolve, reject) => {
        pending.set(id, (reply) => {
          pending.delete(id);
          if ('hits' in reply) resolve(reply.hits);
          else reject(new Error(reply.error));
        });
        try {
          worker.postMessage({ ...request, id } satisfies SearchRequest);
        } catch (error) {
          pending.delete(id);
          reject(error);
        }
      });
    },
  };
};
