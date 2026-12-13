// Writes dist/shared/update-feed.json: the GitHub repository whose releases
// the Mac app checks for updates. NOTE_UPDATE_REPO ("owner/name") in the
// environment or the repository's .env wins; otherwise the origin remote,
// so a fork's own builds update from the fork. Empty: no self-update.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { parseEnv } from 'node:util';

const desktop = join(import.meta.dirname, '..');

const fromDotEnv = () => {
  try {
    return parseEnv(readFileSync(join(desktop, '../../.env'), 'utf8'))
      .NOTE_UPDATE_REPO;
  } catch {
    return undefined;
  }
};

const fromOrigin = () => {
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], {
      cwd: desktop,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/i.exec(url)?.[1];
  } catch {
    return undefined;
  }
};

const value = (
  process.env.NOTE_UPDATE_REPO ??
  fromDotEnv() ??
  fromOrigin() ??
  ''
).trim();
const repo = /^[\w.-]+\/[\w.-]+$/.test(value) ? value : '';
mkdirSync(join(desktop, 'dist/shared'), { recursive: true });
writeFileSync(
  join(desktop, 'dist/shared/update-feed.json'),
  `${JSON.stringify({ repo })}\n`,
);
