import { describe, expect, it } from 'vitest';
import { canGo, emptyHistory, step, visit } from './note-history.js';

const open =
  (gone: string[] = []) =>
  (id: string) =>
    Promise.resolve(!gone.includes(id));

describe('note history', () => {
  it('goes back and forward through the notes shown', async () => {
    let history = ['a', 'b', 'c'].reduce(visit, emptyHistory);
    expect(canGo(history, -1)).toBe(true);
    expect(canGo(history, 1)).toBe(false);
    const back = await step(history, -1, open());
    expect(back?.id).toBe('b');
    history = back!.history;
    expect(canGo(history, 1)).toBe(true);
    expect((await step(history, 1, open()))?.id).toBe('c');
  });

  it('ignores showing the current note again', () => {
    const history = visit(visit(emptyHistory, 'a'), 'a');
    expect(history.entries).toEqual(['a']);
  });

  it('drops the notes ahead when another note opens after going back', async () => {
    const history = ['a', 'b', 'c'].reduce(visit, emptyHistory);
    const back = await step(history, -1, open());
    const next = visit(back!.history, 'd');
    expect(next.entries).toEqual(['a', 'b', 'd']);
    expect(canGo(next, 1)).toBe(false);
  });

  it('skips and forgets notes that are gone', async () => {
    const history = ['a', 'b', 'c', 'd'].reduce(visit, emptyHistory);
    const back = await step(history, -1, open(['b', 'c']));
    expect(back).toEqual({
      id: 'a',
      history: { entries: ['a', 'd'], index: 0 },
    });
    const forward = await step(back!.history, 1, open());
    expect(forward?.id).toBe('d');
    expect(await step(visit(emptyHistory, 'a'), -1, open())).toBeUndefined();
    const ahead = await step({ entries: ['a', 'b'], index: 0 }, 1, open(['b']));
    expect(ahead).toBeUndefined();
  });
});
