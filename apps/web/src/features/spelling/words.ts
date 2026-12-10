// Which words in a run of text get spell checked. Conservative on purpose:
// anything that looks like a name, code, a URL or an abbreviation is skipped.

export type Token = { word: string; from: number; to: number };

/** Stands in for inline content that is not prose (code, note links, images). */
export const OBJECT = '￼';

/** Words every note may use. Compared without case. */
export const TECH_WORDS = new Set(
  [
    'api',
    'apis',
    'async',
    'backend',
    'bool',
    'boolean',
    'cli',
    'codemirror',
    'config',
    'coolify',
    'css',
    'dev',
    'devops',
    'docker',
    'dockerfile',
    'electron',
    'email',
    'emails',
    'env',
    'frontend',
    'git',
    'github',
    'gitlab',
    'html',
    'http',
    'https',
    'ios',
    'javascript',
    'json',
    'kubernetes',
    'linux',
    'localhost',
    'macos',
    'markdown',
    'middleware',
    'namespace',
    'nginx',
    'node',
    'nodejs',
    'npm',
    'oauth',
    'pnpm',
    'postgres',
    'postgresql',
    'react',
    'redis',
    'repo',
    'repos',
    'sql',
    'sqlite',
    'ssh',
    'tiptap',
    'typescript',
    'ui',
    'url',
    'urls',
    'ux',
    'vite',
    'vitest',
    'webpack',
    'wifi',
    'yaml',
    'yarn',
  ].map((word) => word.toLowerCase()),
);

const LEADING = /^[("'“‘¿¡[{«*~]+/u;
const TRAILING = /[)"'”’.,;:!?…\]}»*~]+$/u;
// Digits, dots, underscores, slashes, @ and other code-like characters.
const CODE_LIKE = /[\p{N}._/\\@:#&+=<>|$%^`]/u;
const HYPHEN = /[-‐–—]/u;
const LETTERS = /^[\p{L}\p{M}']+$/u;
const UPPER = /\p{Lu}/u;

const startsSentence = (text: string, index: number) => {
  for (let i = index - 1; i >= 0; i--) {
    const char = text[i]!;
    if (char === '\n') return true;
    if (/\s/u.test(char)) continue;
    if (char === OBJECT) return false;
    if (/[.!?…]/u.test(char)) return true;
    // Opening quotes and brackets before the word don't end a sentence.
    if (LEADING.test(char)) continue;
    return false;
  }
  return true;
};

const checkable = (word: string, sentenceStart: boolean) => {
  if ([...word.replaceAll("'", '')].length < 3) return false;
  if (word === word.toUpperCase()) return false;
  if (UPPER.test(word.slice(1))) return false;
  if (UPPER.test(word[0]!) && !sentenceStart) return false;
  return true;
};

/** The words worth checking in `text`, with their offsets. */
export const candidates = (text: string): Token[] => {
  const tokens: Token[] = [];
  for (const match of text.matchAll(/[^\s￼]+/gu)) {
    let chunk = match[0];
    let start = match.index;
    const lead = LEADING.exec(chunk)?.[0].length ?? 0;
    chunk = chunk.slice(lead);
    start += lead;
    chunk = chunk.replace(TRAILING, '');
    if (!chunk || CODE_LIKE.test(chunk)) continue;
    const sentenceStart = startsSentence(text, start);
    let offset = 0;
    for (const [index, part] of chunk.split(HYPHEN).entries()) {
      const from = start + offset;
      offset += part.length + 1;
      const word = part.replaceAll('’', "'");
      const trimmed = word.replace(/^'+/, '');
      const at = from + word.length - trimmed.length;
      const clean = trimmed.replace(/'+$/, '');
      if (!LETTERS.test(clean)) continue;
      if (!checkable(clean, sentenceStart && index === 0)) continue;
      if (TECH_WORDS.has(clean.toLowerCase())) continue;
      tokens.push({ word: clean, from: at, to: at + clean.length });
    }
  }
  return tokens;
};
