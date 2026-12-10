// @vitest-environment node
import { createHunspellFromStrings } from 'hunspell-wasm';
import { describe, expect, it } from 'vitest';
import enAff from './dictionaries/en/en.aff?raw';
import enDic from './dictionaries/en/en.dic?raw';
import esAff from './dictionaries/es/es.aff?raw';
import esDic from './dictionaries/es/es.dic?raw';
import { type Language, LANGUAGES, newSpellEngine } from './engine.js';
import { candidates } from './words.js';

const files: Record<Language, [string, string]> = {
  en: [enAff, enDic],
  es: [esAff, esDic],
};
const dictionary = (language: Language) =>
  createHunspellFromStrings(...files[language]);
const engine = newSpellEngine(dictionary);
const both = [...LANGUAGES];

describe('spell engine', () => {
  it('accepts English and Spanish at the same time and flags typos in each', async () => {
    expect(
      await engine.check(
        ['house', "wasn't", 'canción', 'niño', 'wrold', 'escrbir'],
        both,
      ),
    ).toEqual([true, true, true, true, false, false]);
    // Only the enabled languages count.
    expect(await engine.check(['canción', 'house'], ['en'])).toEqual([
      false,
      true,
    ]);
  });

  it('groups suggestions by language without repeating a word', async () => {
    const groups = await engine.suggest('teh', both);
    expect(groups[0]!.language).toBe('en');
    expect(groups.every(({ words }) => words.length <= 4)).toBe(true);
    expect(groups[0]!.words).toContain('the');
    const all = groups.flatMap(({ words }) =>
      words.map((w) => w.toLowerCase()),
    );
    expect(all).toContain('te');
    expect(new Set(all).size).toBe(all.length);
    const spanish = await engine.suggest('escrbir', both);
    expect(spanish.find(({ language }) => language === 'es')?.words).toContain(
      'escribir',
    );
  });
});

describe('words to check', () => {
  const words = (text: string) => candidates(text).map(({ word }) => word);

  it('checks plain words, the first word of a sentence and Spanish words', () => {
    expect(words('Teh cat. Recieve it! ¿Qué tal? año')).toEqual([
      'Teh',
      'cat',
      'Recieve',
      'Qué',
      'tal',
      'año',
    ]);
    expect(candidates('ab wrold')).toEqual([{ word: 'wrold', from: 3, to: 8 }]);
  });

  it('never flags names, code, links, abbreviations or short words', () => {
    expect(
      words(
        [
          'see Mid Sentence Capitals', // capitalised, not first in a sentence
          'useState iPhone McDonald', // mixed case
          'v2 abc123', // digits
          'file.txt snake_case src/app C:\\x @here', // dots, _, slashes, @
          'https://example.com/path me@example.com',
          'NASA HTTP', // all caps
          'of an', // shorter than 3 letters
          'npm pnpm github', // built-in tech words
        ].join(' '),
      ),
    ).toEqual(['see']);
  });

  it('splits hyphenated words and keeps apostrophes', () => {
    expect(words('well-known don’t')).toEqual(['well', 'known', "don't"]);
  });
});
