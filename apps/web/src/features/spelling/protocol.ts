import type { Language, SuggestionGroup } from './engine.js';

export type SpellRequest =
  | { id: number; type: 'check'; words: string[]; languages: Language[] }
  | { id: number; type: 'suggest'; word: string; languages: Language[] };
export type SpellResponse =
  | { id: number; result: boolean[] | SuggestionGroup[] }
  | { id: number; error: string };
