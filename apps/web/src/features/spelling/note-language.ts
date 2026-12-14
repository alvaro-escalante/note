import type { SpellChecker } from './checker.js';
import type { Language } from './engine.js';
import { predominantLanguage, votingWords } from './predominant.js';

/**
 * The language a note is mostly written in: the dictionaries' vote, or the
 * common-word count when they can't tell (one language on, or a tie).
 */
export const noteLanguage = async (
  checker: Pick<SpellChecker, 'predominant'>,
  text: string,
): Promise<Language | undefined> =>
  (await checker.predominant(votingWords(text))) ?? predominantLanguage(text);
