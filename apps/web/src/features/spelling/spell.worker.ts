/// <reference lib="webworker" />
// Hunspell (WebAssembly) with the bundled dictionaries, off the main thread.
// Dictionaries load on first use, so they never compete with first paint.
import { createHunspellFromStrings } from 'hunspell-wasm';
import { type Language, newSpellEngine } from './engine.js';
import type { SpellRequest, SpellResponse } from './protocol.js';

// Separate chunks, fetched by the module loader only when a language is used.
const files: Record<Language, () => Promise<[string, string]>> = {
  en: async () => [
    (await import('./dictionaries/en/en.aff?raw')).default,
    (await import('./dictionaries/en/en.dic?raw')).default,
  ],
  es: async () => [
    (await import('./dictionaries/es/es.aff?raw')).default,
    (await import('./dictionaries/es/es.dic?raw')).default,
  ],
};
const engine = newSpellEngine(async (language) =>
  createHunspellFromStrings(...(await files[language]())),
);

self.onmessage = async ({ data }: MessageEvent<SpellRequest>) => {
  let reply: SpellResponse;
  try {
    reply =
      data.type === 'check'
        ? {
            id: data.id,
            result: await engine.check(data.words, data.languages),
          }
        : {
            id: data.id,
            result: await engine.suggest(data.word, data.languages),
          };
  } catch (error) {
    reply = {
      id: data.id,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  self.postMessage(reply);
};
