import type { Language } from './engine.js';

// Which language a note is mostly written in, so its spelling suggestions
// come first. The dictionaries decide first (note-language.ts): each word
// only one of them knows is a vote for that language. Without a winner, the
// common words found only in one of the two languages decide, plus Spanish
// letters (ñ, accents, ¿ ¡). Runs when the menu opens, never while typing.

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

/** Words read when the dictionaries vote; enough to tell a note apart. */
const VOTERS = 600;

/** The note's words for the dictionaries to vote on, as written. */
export const votingWords = (text: string): string[] =>
  text
    .slice(0, SAMPLE)
    .split(/[^\p{L}]+/u)
    .filter((word) => word.length > 1)
    .slice(0, VOTERS);

/**
 * The language whose dictionary alone knows the most of a note's words.
 * `accepted[i][w]` says whether languages[i] knows word w. Words every
 * dictionary knows (or none does) don't count; a tie has no answer.
 */
export const dictionaryVote = (
  languages: readonly Language[],
  accepted: readonly (readonly boolean[])[],
): Language | undefined => {
  const votes = languages.map(() => 0);
  const words = accepted[0]?.length ?? 0;
  for (let word = 0; word < words; word++) {
    const knownBy = languages.filter((_, index) => accepted[index]?.[word]);
    if (knownBy.length === 1) votes[languages.indexOf(knownBy[0]!)]!++;
  }
  const most = Math.max(0, ...votes);
  const winners = languages.filter((_, index) => votes[index] === most);
  return most && winners.length === 1 ? winners[0] : undefined;
};

/** The languages in settings order, with the note's own language first. */
export const preferFirst = (
  languages: readonly Language[],
  first: Language | undefined,
): Language[] => {
  if (!first || !languages.includes(first)) return [...languages];
  return [first, ...languages.filter((language) => language !== first)];
};
