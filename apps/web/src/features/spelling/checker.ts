import { LANGUAGES, type Language, type SuggestionGroup } from './engine.js';
import type { SpellRequest, SpellResponse } from './protocol.js';
import { TECH_WORDS } from './words.js';
import { dictionaryVote, preferFirst } from './predominant.js';

export interface SpellBackend {
  check(words: string[], languages: Language[]): Promise<boolean[]>;
  suggest(word: string, languages: Language[]): Promise<SuggestionGroup[]>;
}

/** The synced spelling preferences (user settings `spelling`). */
export type SpellingSettings = {
  enabled: boolean;
  languages: Language[];
  words: string[];
};
export const defaultSpelling: SpellingSettings = {
  enabled: true,
  languages: [...LANGUAGES],
  words: [],
};

export const readSpelling = (data: unknown): SpellingSettings => {
  const value =
    data && typeof data === 'object' && 'spelling' in data
      ? (data.spelling as Partial<Record<keyof SpellingSettings, unknown>>)
      : undefined;
  if (!value || typeof value !== 'object') return defaultSpelling;
  return {
    enabled: value.enabled !== false,
    languages: Array.isArray(value.languages)
      ? LANGUAGES.filter((language) =>
          (value.languages as unknown[]).includes(language),
        )
      : defaultSpelling.languages,
    words: Array.isArray(value.words)
      ? value.words.filter((word): word is string => typeof word === 'string')
      : [],
  };
};

/**
 * Main-thread side of spell checking. Lookups are synchronous against a
 * cache; unknown words are checked in the worker in batches.
 */
export type SpellChecker = {
  createBackend: () => SpellBackend;
  cache: Map<string, boolean>;
  settings: SpellingSettings;
  personal: Set<string>;
  ignored: Set<string>;
  listeners: Set<() => void>;
  backendInstance: SpellBackend | undefined;
  readonly backend: SpellBackend;
  readonly enabled: boolean;
  readonly current: SpellingSettings;
  subscribe(listener: () => void): () => undefined;
  notify(): void;
  configure(next: SpellingSettings): void;
  /** Accepted for this session only. */
  ignore(word: string): void;
  /** true or false once checked, undefined while unknown. */
  known(word: string): boolean | undefined;
  request(words: Iterable<string>): Promise<void>;
  /** Suggestions grouped by language, the note's own language first. */
  suggest(word: string, first?: Language): Promise<SuggestionGroup[]>;
  /** The language whose dictionary alone knows most of these words. */
  predominant(words: string[]): Promise<Language | undefined>;
};

// What every SpellChecker does; each one made by newSpellChecker() inherits it.
const spellCheckerPrototype: ThisType<SpellChecker> &
  Pick<
    SpellChecker,
    | 'backend'
    | 'enabled'
    | 'current'
    | 'subscribe'
    | 'notify'
    | 'configure'
    | 'ignore'
    | 'known'
    | 'request'
    | 'suggest'
    | 'predominant'
  > = {
  get backend(): SpellBackend {
    return (this.backendInstance ??= this.createBackend());
  },

  get enabled(): boolean {
    return this.settings.enabled;
  },

  get current(): SpellingSettings {
    return this.settings;
  },

  subscribe(listener: () => void): () => undefined {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  },

  notify(): void {
    for (const listener of this.listeners) listener();
  },

  configure(next: SpellingSettings): void {
    const previous = this.settings;
    if (
      previous.enabled === next.enabled &&
      previous.languages.join() === next.languages.join() &&
      previous.words.join('\n') === next.words.join('\n')
    )
      return;
    this.settings = next;
    this.personal = new Set(next.words.map((word) => word.toLowerCase()));
    if (previous.languages.join() !== next.languages.join())
      this.cache = new Map();
    this.notify();
  },

  ignore(word: string): void {
    this.ignored.add(word.toLowerCase());
    this.notify();
  },

  known(word: string): boolean | undefined {
    const lower = word.toLowerCase();
    if (TECH_WORDS.has(lower) || this.personal.has(lower)) return true;
    if (this.ignored.has(lower)) return true;
    return this.cache.get(word);
  },

  async request(words: Iterable<string>): Promise<void> {
    const cache = this.cache;
    const missing = [...new Set(words)].filter(
      (word) => this.known(word) === undefined,
    );
    if (!missing.length) return;
    let results: boolean[];
    try {
      results = await this.backend.check(missing, this.settings.languages);
    } catch (error) {
      console.warn('Spell check is unavailable', error);
      results = missing.map(() => true);
    }
    missing.forEach((word, index) => cache.set(word, results[index]!));
  },

  async suggest(word: string, first?: Language): Promise<SuggestionGroup[]> {
    try {
      return await this.backend.suggest(
        word,
        preferFirst(this.settings.languages, first),
      );
    } catch {
      return [];
    }
  },

  async predominant(words: string[]): Promise<Language | undefined> {
    const { languages } = this.settings;
    if (languages.length < 2 || !words.length) return undefined;
    try {
      const accepted = await Promise.all(
        languages.map((language) => this.backend.check(words, [language])),
      );
      return dictionaryVote(languages, accepted);
    } catch {
      return undefined;
    }
  },
};

export const newSpellChecker = (
  createBackend: () => SpellBackend,
): SpellChecker => {
  const checker: SpellChecker = Object.create(spellCheckerPrototype);
  checker.createBackend = createBackend;
  checker.cache = new Map<string, boolean>();
  checker.settings = defaultSpelling;
  checker.personal = new Set<string>();
  checker.ignored = new Set<string>();
  checker.listeners = new Set<() => void>();
  return checker;
};

const workerBackend = (): SpellBackend => {
  // No Web Workers (tests, very old webviews): every word passes, quietly.
  if (typeof Worker === 'undefined')
    return {
      check: async (words) => words.map(() => true),
      suggest: async () => [],
    };
  const worker = new Worker(new URL('./spell.worker.ts', import.meta.url), {
    type: 'module',
    name: 'spelling',
  });
  let next = 0;
  const pending = new Map<
    number,
    { resolve: (value: never) => void; reject: (error: Error) => void }
  >();
  worker.onmessage = ({ data }: MessageEvent<SpellResponse>) => {
    const request = pending.get(data.id);
    pending.delete(data.id);
    if ('error' in data) request?.reject(new Error(data.error));
    else request?.resolve(data.result as never);
  };
  type Message = SpellRequest extends infer R
    ? R extends unknown
      ? Omit<R, 'id'>
      : never
    : never;
  const send = <T>(message: Message) =>
    new Promise<T>((resolve, reject) => {
      const id = ++next;
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...message, id });
    });
  return {
    check: (words, languages) => send({ type: 'check', words, languages }),
    suggest: (word, languages) => send({ type: 'suggest', word, languages }),
  };
};

let shared: SpellChecker | undefined;
/** The app-wide checker. Its worker starts on the first check. */
export const spellChecker = () => (shared ??= newSpellChecker(workerBackend));
