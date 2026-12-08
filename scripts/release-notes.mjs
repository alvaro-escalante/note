import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { root } from './desktop-common.mjs';

// The app's What's new window reads this file (bundled at build time).
export const releaseNotes = 'apps/web/src/whats-new/releases.md';

const next = /^## Next[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m;

/**
 * Renames "## Next" to "## Note <version> · <date>" and starts an empty
 * "## Next" above it. Returns undefined when Next has no notes (nothing to stamp).
 */
export function stampReleaseNotes(text, version, date) {
  const match = next.exec(text);
  const body = match?.[1].replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!match || !body) return undefined;
  return (
    text.slice(0, match.index) +
    `## Next\n\n## Note ${version} · ${date}\n\n${body}\n\n` +
    text.slice(match.index + match[0].length)
  )
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n*$/, '\n');
}

/** Stamps the release notes file in place; true when it changed. */
export function stampReleaseNotesFile(
  version,
  date = new Date().toLocaleDateString('sv-SE'),
) {
  const path = resolve(root, releaseNotes);
  const stamped = stampReleaseNotes(readFileSync(path, 'utf8'), version, date);
  if (stamped === undefined) return false;
  writeFileSync(path, stamped);
  return true;
}
