import { expect, it } from 'vitest';
import { createTextIndex, localTextSearch } from './localContent.js';

it('reuses token positions across queries without changing phrases, exclusions or ranking', () => {
  const index = createTextIndex();
  const text = 'Project notes. Project NOTEs again.';
  expect(index(text)).toBe(index(text));
  expect(localTextSearch('"project notes" -archive', index)(text)).toEqual({
    rank: 4,
    snippet: '[[Project]] [[notes]]. [[Project]] [[NOTEs]] again.',
  });
  expect(localTextSearch('"notes project" -again', index)(text)).toBeNull();
  expect(localTextSearch('-archive OR "launch date"', index)(text)?.rank).toBe(
    0,
  );
  expect(
    localTextSearch('"project notes"', index)('Project archive notes'),
  ).toBeNull();
});
