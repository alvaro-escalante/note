// Writes dist/shared/default-server.json: the server a new install of the Mac
// app starts with. It comes from NOTE_SERVER in the environment or in the
// repository's .env (git-ignored), so the code holds no one's server. Without
// one the file is empty and the sign-in screen asks for the server.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { parseEnv } from 'node:util';

const desktop = join(import.meta.dirname, '..');

const fromDotEnv = () => {
  try {
    return parseEnv(readFileSync(join(desktop, '../../.env'), 'utf8'))
      .NOTE_SERVER;
  } catch {
    return undefined;
  }
};

const origin = (process.env.NOTE_SERVER ?? fromDotEnv() ?? '').trim();
mkdirSync(join(desktop, 'dist/shared'), { recursive: true });
writeFileSync(
  join(desktop, 'dist/shared/default-server.json'),
  `${JSON.stringify({ origin })}\n`,
);
