/// <reference lib="webworker" />
// Hunspell (WebAssembly) with the bundled dictionaries, off the main thread.
// Dictionaries load on first use, so they never compete with first paint.
import { createHunspellFromStrings } from 'hunspell-wasm';
import enAff from './dictionaries/en/en.aff?url&no-inline';
import enDic from './dictionaries/en/en.dic?url&no-inline';
import esAff from './dictionaries/es/es.aff?url&no-inline';
import esDic from './dictionaries/es/es.dic?url&no-inline';
import { type Language, SpellEngine } from './engine.js';
import type { SpellRequest, SpellResponse } from './protocol.js';

const files: Record<Language, [string, string]> = {
  en: [enAff, enDic],
  es: [esAff, esDic],
};
const text = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url}`);
  return response.text();
};
const engine = new SpellEngine(async (language) => {
  const [aff, dic] = await Promise.all(files[language].map(text));
  return createHunspellFromStrings(aff!, dic!);
});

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
