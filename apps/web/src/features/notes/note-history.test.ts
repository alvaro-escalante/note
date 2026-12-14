import { describe, expect, it } from 'vitest';
import {
  canGo,
  emptyHistory,
  leave,
  step,
  visit,
  type HistoryEntry,
  type NoteHistory,
} from './note-history.js';

const note = (id: string, column = 'notes'): HistoryEntry<string> => ({
  kind: 'note',
  id,
  column,
});
const ids = (history: NoteHistory<string>) =>
  history.entries.map((entry) => entry.id);
const visitAll = (...entries: string[]) =>
  entries.map((id) => note(id)).reduce(visit<string>, emptyHistory);

const open =
  (gone: string[] = []) =>
  (entry: HistoryEntry) =>
    Promise.resolve(!gone.includes(entry.id));

describe('note history', () => {
  it('goes back and forward through the notes shown', async () => {
    let history = visitAll('a', 'b', 'c');
    expect(canGo(history, -1)).toBe(true);
    expect(canGo(history, 1)).toBe(false);
    const back = await step(history, -1, open());
    expect(back?.entry.id).toBe('b');
    history = back!.history;
    expect(canGo(history, 1)).toBe(true);
    expect((await step(history, 1, open()))?.entry.id).toBe('c');
  });

  it('ignores showing the current note again', () => {
    const history = visitAll('a', 'a');
    expect(ids(history)).toEqual(['a']);
  });

  it('tells a note from a list and keeps the column each was opened from', async () => {
    let history = visit(emptyHistory, note('a', 'notes'));
    history = visit(history, { kind: 'list', id: 'a', column: 'lists' });
    expect(history.entries).toHaveLength(2);
    const back = await step(history, -1, open());
    expect(back?.entry).toEqual({ kind: 'note', id: 'a', column: 'notes' });
  });

  it('drops the notes ahead when another note opens after going back', async () => {
    const history = visitAll('a', 'b', 'c');
    const back = await step(history, -1, open());
    const next = visit(back!.history, note('d'));
    expect(ids(next)).toEqual(['a', 'b', 'd']);
    expect(canGo(next, 1)).toBe(false);
  });

  it('skips and forgets notes that are gone', async () => {
    const history = visitAll('a', 'b', 'c', 'd');
    const back = await step(history, -1, open(['b', 'c']));
    expect(back?.entry.id).toBe('a');
    expect(ids(back!.history)).toEqual(['a', 'd']);
    expect(back!.history.index).toBe(0);
    const forward = await step(back!.history, 1, open());
    expect(forward?.entry.id).toBe('d');
    expect(await step(visitAll('a'), -1, open())).toBeUndefined();
    const ahead = await step(
      { entries: [note('a'), note('b')], index: 0 },
      1,
      open(['b']),
    );
    expect(ahead).toBeUndefined();
  });

  it("leaves a folder's first note out until it is opened on purpose", async () => {
    // A, then a folder whose first note B opens by itself, then C.
    const away = leave(visitAll('a'));
    expect(canGo(away, -1)).toBe(true);
    const next = visit(away, note('c'));
    expect(ids(next)).toEqual(['a', 'c']);
    const back = await step(next, -1, open());
    expect(back?.entry.id).toBe('a');
    expect((await step(back!.history, 1, open()))?.entry.id).toBe('c');
    // Back from B itself returns to A.
    expect((await step(away, -1, open()))?.entry.id).toBe('a');
    // Clicking B, already open, records it.
    expect(ids(visit(away, note('b')))).toEqual(['a', 'b']);
    // Nothing recorded yet: nothing to go back to.
    expect(canGo(leave(emptyHistory), -1)).toBe(false);
  });
});
