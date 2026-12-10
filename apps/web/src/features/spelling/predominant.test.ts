import { describe, expect, it } from 'vitest';
import { predominantLanguage, preferFirst } from './predominant.js';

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
});
