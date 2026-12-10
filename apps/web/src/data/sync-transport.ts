import { syncPullResponse, syncPushResponse } from '@note/shared';
import type { ZodType } from 'zod';
import { apiFetch } from './api.js';
import { ApiError } from './repository.js';
import type { SyncTransport } from './sync-engine.js';

const request = async <T>(
  path: string,
  schema: ZodType<T>,
  signal: AbortSignal,
  account: string,
  body?: unknown,
) => {
  const response = await apiFetch(path, {
    credentials: 'include',
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'X-Notex-Account': account,
      // Rows may carry manual-order positions (older apps get none).
      'X-Notex-Manual-Order': '1',
      ...(body === undefined ? { 'X-Notex-Sync-Progress': '1' } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const message =
      payload &&
      typeof payload === 'object' &&
      'message' in payload &&
      typeof payload.message === 'string'
        ? payload.message
        : `Sync request failed (${response.status}).`;
    throw new ApiError(response.status, message);
  }
  return schema.parse(payload);
};

export const syncTransport = (account: string): SyncTransport => ({
  pull: (cursor, signal) =>
    request(
      `/sync/pull?${new URLSearchParams({ since: cursor, limit: '20' })}`,
      syncPullResponse,
      signal,
      account,
    ),
  push: (operations, signal) =>
    request('/sync/push', syncPushResponse, signal, account, { operations }),
});
