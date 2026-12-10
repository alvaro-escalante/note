import type { NoteBody } from '@note/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ApiRepository, type Note } from '../../data/repository.js';
import { Drafts, settleDraftsForSignOut } from './drafts.js';

const id = 'a0cb9ca6-9791-4934-9555-36b169e8cad8';
const time = '2026-01-03T00:00:00.000Z';
const body = (text: string): NoteBody => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
const note = (text: string): Note => ({
  id,
  body: body(text),
  bodyText: text,
  title: text,
  preview: text,
  bodyHash: '',
  tagIds: [],
  pinned: false,
  folderId: null,
  version: 1,
  serverSeq: '1',
  deletedAt: null,
  editedAt: time,
  createdAt: time,
  updatedAt: time,
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(time));
});
afterEach(() => vi.useRealTimers());

it('retries the same body and edit timestamp after connectivity fails', async () => {
  const repo = new ApiRepository();
  const update = vi
    .spyOn(repo, 'updateNote')
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValue(note('draft'));
  const drafts = new Drafts(repo, vi.fn());
  drafts.edit(id, body('draft'));
  await vi.advanceTimersByTimeAsync(999);
  expect(update).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(drafts.get(id)).toMatchObject({
    status: 'error',
    pending: { editedAt: time, body: body('draft') },
  });
  await vi.advanceTimersByTimeAsync(5000);
  expect(update.mock.calls[0]).toEqual(update.mock.calls[1]);
  expect(drafts.get(id).status).toBe('saved');
  expect(drafts.hasPending()).toBe(false);
});

it('serializes writes and preserves edits typed while a stale submission resolves', async () => {
  const repo = new ApiRepository();
  let resolve!: (note: Note) => void;
  const update = vi
    .spyOn(repo, 'updateNote')
    .mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    )
    .mockResolvedValue(note('latest typing'));
  const saved = vi.fn();
  const drafts = new Drafts(repo, saved);
  drafts.edit(id, body('old attempt'));
  await vi.advanceTimersByTimeAsync(1500);
  drafts.edit(id, body('latest typing'));
  await vi.advanceTimersByTimeAsync(1500);
  expect(update).toHaveBeenCalledTimes(1);
  resolve(note('server winner'));
  await vi.advanceTimersByTimeAsync(0);
  expect(update).toHaveBeenCalledTimes(2);
  expect(update.mock.calls[1]?.[1].body).toEqual(body('latest typing'));
  expect(saved).toHaveBeenLastCalledWith(note('latest typing'));
  expect(drafts.get(id).conflict).toBeUndefined();
});

it('reports when the server keeps its newer body', async () => {
  const repo = new ApiRepository();
  vi.spyOn(repo, 'updateNote').mockResolvedValue(note('server winner'));
  const saved = vi.fn();
  const drafts = new Drafts(repo, saved);
  drafts.edit(id, body('old attempt'));
  await drafts.flush(id);
  expect(saved).toHaveBeenCalledWith(note('server winner'));
  expect(drafts.get(id)).toEqual({
    status: 'saved',
    conflict: true,
    conflictBody: body('server winner'),
  });
});

it('recovers a closing-tab checkpoint and clears it after the local commit', async () => {
  const prefix = 'notex:recover:test:';
  const repo = new ApiRepository();
  const update = vi
    .spyOn(repo, 'updateNote')
    .mockResolvedValue(note('recovered'));
  const drafts = new Drafts(repo, vi.fn(), undefined, prefix);
  const serialize = vi.fn(() => body('recovered'));
  drafts.edit(id, serialize);
  expect(serialize).not.toHaveBeenCalled();
  expect(drafts.checkpoint()).toBe(true);
  const reopened = new Drafts(repo, vi.fn(), undefined, prefix);
  expect(reopened.get(id).pending).toEqual({
    body: body('recovered'),
    editedAt: time,
  });
  await reopened.flushAll();
  expect(update).toHaveBeenCalledWith(
    id,
    { body: body('recovered'), editedAt: time },
    { immediate: true },
  );
  expect(localStorage.getItem(prefix + id)).toBeNull();
});

it('drops a draft whose note no longer exists instead of retrying forever', async () => {
  const repo = new ApiRepository();
  const update = vi
    .spyOn(repo, 'updateNote')
    .mockRejectedValue(new ApiError(404, 'Note not found'));
  const drafts = new Drafts(repo, vi.fn());
  drafts.edit(id, body('draft'));
  await vi.advanceTimersByTimeAsync(1000);
  expect(update).toHaveBeenCalledOnce();
  expect(drafts.hasPending()).toBe(false);
  expect(drafts.get(id).status).toBe('saved');
  await vi.advanceTimersByTimeAsync(20_000);
  expect(update).toHaveBeenCalledOnce();
});

describe('settleDraftsForSignOut', () => {
  it('signs out straight away when nothing is pending', async () => {
    const confirm = vi.fn();
    const drafts = { hasPending: () => false, flushAll: vi.fn() };
    expect(await settleDraftsForSignOut(drafts, confirm)).toBe(true);
    expect(drafts.flushAll).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('saves pending edits first, then signs out without asking', async () => {
    let pending = true;
    const confirm = vi.fn();
    const drafts = {
      hasPending: () => pending,
      flushAll: vi.fn(async () => {
        pending = false;
      }),
    };
    expect(await settleDraftsForSignOut(drafts, confirm)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('asks after a short wait when edits stay stuck', async () => {
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const drafts = {
      hasPending: () => true,
      flushAll: () => new Promise<void>(() => undefined),
    };
    const first = settleDraftsForSignOut(drafts, confirm);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await first).toBe(false);
    expect(confirm).toHaveBeenCalledWith(
      "Some edits on this device haven't saved yet. Sign out anyway? Those edits will be lost.",
    );
    const second = settleDraftsForSignOut(drafts, confirm);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await second).toBe(true);
  });
});
