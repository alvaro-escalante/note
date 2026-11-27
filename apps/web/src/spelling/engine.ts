export const LANGUAGES = ['en', 'es'] as const;
export type Language = (typeof LANGUAGES)[number];

/** What the engine needs from a Hunspell instance. */
export interface Dictionary {
  testSpelling(word: string): boolean;
  getSpellingSuggestions(word: string): string[];
}

/**
 * Several dictionaries checked as one: a word is correct if any of them
 * accepts it, and suggestions come from all of them.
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

  async suggest(word: string, languages: readonly Language[], limit = 6) {
    const lists = (await this.dictionaries(languages)).map((dictionary) =>
      dictionary.getSpellingSuggestions(word),
    );
    const seen = new Set<string>();
    const merged: string[] = [];
    // Alternate between languages so each one's best guesses come first.
    for (let rank = 0; merged.length < limit; rank++) {
      const row = lists.map((list) => list[rank]);
      if (row.every((suggestion) => suggestion === undefined)) break;
      for (const suggestion of row) {
        if (suggestion === undefined) continue;
        const key = suggestion.toLowerCase();
        if (seen.has(key) || key === word.toLowerCase()) continue;
        seen.add(key);
        merged.push(suggestion);
        if (merged.length === limit) break;
      }
    }
    return merged;
  }
}
