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
export type SpellEngine = {
  load: (language: Language) => Promise<Dictionary>;
  loaded: Map<Language, Promise<Dictionary>>;
  dictionaries(languages: readonly Language[]): Promise<Dictionary[]>;
  check(
    words: readonly string[],
    languages: readonly Language[],
  ): Promise<boolean[]>;
  /** Each language's best guesses, in settings order; a word suggested by
   * an earlier language is not repeated, and empty groups are left out. */
  suggest(
    word: string,
    languages: readonly Language[],
    limit?: number,
  ): Promise<SuggestionGroup[]>;
};

// What every SpellEngine does; each one made by newSpellEngine() inherits it.
const spellEnginePrototype: ThisType<SpellEngine> &
  Pick<SpellEngine, 'dictionaries' | 'check' | 'suggest'> = {
  dictionaries(languages: readonly Language[]): Promise<Dictionary[]> {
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
  },

  async check(
    words: readonly string[],
    languages: readonly Language[],
  ): Promise<boolean[]> {
    const dictionaries = await this.dictionaries(languages);
    return words.map(
      (word) =>
        !dictionaries.length ||
        dictionaries.some((dictionary) => dictionary.testSpelling(word)),
    );
  },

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
  },
};

export const newSpellEngine = (
  load: (language: Language) => Promise<Dictionary>,
): SpellEngine => {
  const engine: SpellEngine = Object.create(spellEnginePrototype);
  engine.load = load;
  engine.loaded = new Map<Language, Promise<Dictionary>>();
  return engine;
};
