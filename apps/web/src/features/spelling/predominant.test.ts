import { describe, expect, it } from 'vitest';
import {
  dictionaryVote,
  predominantLanguage,
  preferFirst,
  votingWords,
} from './predominant.js';
import { noteLanguage } from './note-language.js';

describe('predominant language', () => {
  it('tells mostly English from mostly Spanish text', () => {
    expect(
      predominantLanguage('This is the plan for the week and what we need.'),
    ).toBe('en');
    expect(
      predominantLanguage(
        'Esta es la lista de la compra para el fin de semana.',
      ),
    ).toBe('es');
    expect(
      predominantLanguage('Canción, niño y corazón; the end of the note.'),
    ).toBe('es');
  });

  it('has no answer without words to tell by', () => {
    expect(predominantLanguage('')).toBeUndefined();
    expect(predominantLanguage('Docker Coolify 123')).toBeUndefined();
  });

  it("puts the note's language first, keeping the rest in order", () => {
    expect(preferFirst(['en', 'es'], 'es')).toEqual(['es', 'en']);
    expect(preferFirst(['en', 'es'], 'en')).toEqual(['en', 'es']);
    expect(preferFirst(['en'], 'es')).toEqual(['en']);
    expect(preferFirst(['en', 'es'], undefined)).toEqual(['en', 'es']);
  });

  it('counts only the words one dictionary alone knows', () => {
    // delegation, description, diligence: English only; "a": both.
    expect(
      dictionaryVote(
        ['es', 'en'],
        [
          [false, false, false, true, false],
          [true, true, true, true, false],
        ],
      ),
    ).toBe('en');
    expect(dictionaryVote(['en', 'es'], [[true], [true]])).toBeUndefined();
    expect(
      dictionaryVote(
        ['en', 'es'],
        [
          [true, false],
          [false, true],
        ],
      ),
    ).toBeUndefined();
  });

  it('votes on the words as written, leaving out single letters', () => {
    expect(votingWords('STUDY: delegation, a discerne!')).toEqual([
      'STUDY',
      'delegation',
      'discerne',
    ]);
  });

  it('lets the dictionaries decide a note with no common words', async () => {
    const text = 'Claude Certification INFO STUDY delegation description';
    expect(predominantLanguage(text)).toBeUndefined();
    expect(await noteLanguage({ predominant: async () => 'en' }, text)).toBe(
      'en',
    );
    expect(
      await noteLanguage(
        { predominant: async () => undefined },
        'Esta es la lista de la compra.',
      ),
    ).toBe('es');
  });
});
