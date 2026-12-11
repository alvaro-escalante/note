import { describe, expect, it } from 'vitest';
import type { NoteSummary } from '../../../data/repository.js';
import { noteAfter } from './bulk.js';

const rows = ['a', 'b', 'c', 'd'].map((id) => ({ id }) as NoteSummary);

describe('noteAfter', () => {
  it('picks the next note down', () => {
    expect(noteAfter(rows, 'b', new Set(['b']))?.id).toBe('c');
  });
  it('skips notes removed with it', () => {
    expect(noteAfter(rows, 'b', new Set(['b', 'c']))?.id).toBe('d');
  });
  it('falls back to the one above at the end', () => {
    expect(noteAfter(rows, 'd', new Set(['d']))?.id).toBe('c');
  });
  it('gives nothing for a note not in the list', () => {
    expect(noteAfter(rows, 'x', new Set(['x']))).toBeUndefined();
  });
});
