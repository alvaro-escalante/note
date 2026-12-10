export const LANGUAGES = ['en', 'es'] as const;
export type Language = (typeof LANGUAGES)[number];
export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  es: 'Spanish',
};
/** One language's guesses for a misspelt word. */
export type SuggestionGroup = { language: Language; words: string[] };

/** What the engine needs from a Hunspell instance. */
export interface Dictionary {
  testSpelling(word: string): boolean;
  getSpellingSuggestions(word: string): string[];
}

/**
 * Several dictionaries checked as one: a word is correct if any of them
 * accepts it, and suggestions come from each of them, grouped.
 */
export class SpellEngine {
  constructor(
    private readonly load: (language: Language) => Promise<Dictionary>,
  ) {}
  private readonly loaded = new Map<Language, Promise<Dictionary>>();

  private dictionaries(languages: readonly Language[]) {
    return Promise.all(
      languages.map((language) => {
        let dictionary = this.loaded.get(language);
        if (!dictionary) {
          dictionary = this.load(language);
          this.loaded.set(language, dictionary);
          dictionary.catch(() => this.loaded.delete(language));
        }
        return dictionary;
      }),
    );
  }

  async check(words: readonly string[], languages: readonly Language[]) {
    const dictionaries = await this.dictionaries(languages);
    return words.map(
      (word) =>
        !dictionaries.length ||
        dictionaries.some((dictionary) => dictionary.testSpelling(word)),
    );
  }

  /** Each language's best guesses, in settings order; a word suggested by
   * an earlier language is not repeated, and empty groups are left out. */
  async suggest(
    word: string,
    languages: readonly Language[],
    limit = 4,
  ): Promise<SuggestionGroup[]> {
    const dictionaries = await this.dictionaries(languages);
    const seen = new Set([word.toLowerCase()]);
    const groups: SuggestionGroup[] = [];
    dictionaries.forEach((dictionary, index) => {
      const words: string[] = [];
      for (const suggestion of dictionary.getSpellingSuggestions(word)) {
        const key = suggestion.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        words.push(suggestion);
        if (words.length === limit) break;
      }
      if (words.length) groups.push({ language: languages[index]!, words });
    });
    return groups;
  }
}
