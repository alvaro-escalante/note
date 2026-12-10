import type { Language } from './engine.js';

// Which language a note is mostly written in, so its spelling suggestions
// come first. Counts common words found only in one of the two languages,
// plus Spanish letters (ñ, accents, ¿ ¡). Runs when the menu opens, never
// while typing.

const COMMON: Record<Language, ReadonlySet<string>> = {
  en: new Set(
    'the and is are was were to of in that it you for with on this have has be not but what my we they from at as can will if do an or there his her she he would should could about which when your our just been than then them these those'.split(
      ' ',
    ),
  ),
  es: new Set(
    'el la los las de que y en un una es por para con se lo al del como pero más está están son mi si ya muy también hay esto este esta cuando yo tu su sus le les nos fue ser hacer tiene puede porque donde sobre entre hasta desde todo todos'.split(
      ' ',
    ),
  ),
};
const SPANISH_LETTERS = /[ñáéíóúü¿¡]/i;
/** Enough of a note to tell; long notes don't need reading to the end. */
const SAMPLE = 20_000;

export const predominantLanguage = (text: string): Language | undefined => {
  let en = 0;
  let es = 0;
  for (const word of text
    .slice(0, SAMPLE)
    .toLowerCase()
    .split(/[^\p{L}]+/u)) {
    if (!word) continue;
    if (COMMON.en.has(word)) en++;
    else if (COMMON.es.has(word) || SPANISH_LETTERS.test(word)) es++;
  }
  if (en === es) return undefined;
  return en > es ? 'en' : 'es';
};

/** The languages in settings order, with the note's own language first. */
export const preferFirst = (
  languages: readonly Language[],
  first: Language | undefined,
): Language[] => {
  if (!first || !languages.includes(first)) return [...languages];
  return [first, ...languages.filter((language) => language !== first)];
};
