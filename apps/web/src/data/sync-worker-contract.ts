import type { SyncOperation } from '@notex/shared';
import type { ApiTarget } from './api.js';
import type { PullProgress, PushProgress } from './sync-engine.js';

export type WorkerBinding = {
  database: string;
  revision: string;
  account: string;
  api?: ApiTarget;
};

export type Job =
  | { kind: 'pull'; cursor: string }
  | { kind: 'push'; operations: SyncOperation[] }
  | { kind: 'applyPull' | 'applyPush'; receipt: number };

export type WorkerRequest = { id: number } & (
  { cancel: true } | { binding: WorkerBinding; job: Job }
);

export type WorkerReply = { id: number } & (
  | { value: BackgroundPull | BackgroundPush | undefined }
  | { message: string; status?: number }
);

export type BackgroundPull = PullProgress & { receipt: number };
export type BackgroundPush = PushProgress & { receipt: number };
