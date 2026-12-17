import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { root } from './desktop-common.mjs';

// The app's What's new window reads these files (bundled at build time):
// English, and Spanish for apps set to Spanish.
export const releaseNotes = 'apps/web/src/features/whats-new/releases.md';
export const releaseNotesEs = 'apps/web/src/features/whats-new/releases.es.md';

const next = /^## Next[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m;

/**
 * Renames "## Next" to "## Note <version> · <date>" and starts an empty
 * "## Next" above it. Returns undefined when Next has no notes (nothing to stamp).
 */
export const stampReleaseNotes = (text, version, date) => {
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
};

/**
 * True when a release of `version` has its notes: written under "## Next", or
 * already stamped with that version by an earlier, unfinished release.
 */
export const hasReleaseNotes = (text, version) =>
  stampReleaseNotes(text, version, '') !== undefined ||
  text.includes(`\n## Note ${version} · `);

export const assertReleaseNotes = (version) => {
  const missing = [releaseNotes, releaseNotesEs].filter(
    (file) =>
      !hasReleaseNotes(readFileSync(resolve(root, file), 'utf8'), version),
  );
  if (missing.length)
    throw new Error(
      `Write the release notes under "## Next" and commit them first: ${missing.join(', ')}`,
    );
};

/** Stamps one release notes file in place; true when it changed. */
const stampFile = (file, version, date) => {
  const path = resolve(root, file);
  const stamped = stampReleaseNotes(readFileSync(path, 'utf8'), version, date);
  if (stamped === undefined) return false;
  writeFileSync(path, stamped);
  return true;
};

/**
 * Stamps the English and Spanish release notes in place. Returns which of
 * them had notes under "## Next".
 */
export const stampReleaseNotesFile = (
  version,
  date = new Date().toLocaleDateString('sv-SE'),
) => ({
  en: stampFile(releaseNotes, version, date),
  es: stampFile(releaseNotesEs, version, date),
});
