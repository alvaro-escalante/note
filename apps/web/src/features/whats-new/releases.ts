/** One release in releases.md, as the What's new window shows it. */
export type Release = {
  version: string;
  /** YYYY-MM-DD. */
  date: string;
  headline: string;
  changes: string[];
};

const heading =
  /^(?:Note\s+)?(\d+\.\d+\.\d+)\s*[·•—–-]\s*(\d{4}-\d{2}-\d{2})\s*$/;

/**
 * Reads releases.md: a "## Note 1.2.3 · YYYY-MM-DD" heading per release
 * ("Note " is optional, so older "## 1.2.3 · …" headings still read), a
 * headline line, then "- " bullets. "## Next" (not released yet), comments
 * and anything that is not a versioned heading are left out.
 */
export const parseReleases = (markdown: string): Release[] => {
  const releases: Release[] = [];
  const text = markdown.replace(/<!--[\s\S]*?-->/g, '');
  for (const block of text.split(/^## /m).slice(1)) {
    const [title = '', ...lines] = block.split('\n');
    const match = heading.exec(title.trim());
    if (!match) continue;
    const headline: string[] = [];
    const changes: string[] = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const bullet = /^[-*]\s+(.*)$/.exec(line);
      if (bullet) changes.push(bullet[1]!);
      else if (changes.length && /^\s/.test(raw))
        changes[changes.length - 1] += ` ${line}`;
      else if (!changes.length) headline.push(line);
    }
    if (!headline.length && !changes.length) continue;
    releases.push({
      version: match[1]!,
      date: match[2]!,
      headline: headline.join(' '),
      changes,
    });
  }
  return releases;
};

/**
 * The English releases, each swapped for its translation where there is
 * one with the same version. English decides which releases exist.
 */
export const localized = (
  releases: Release[],
  translated: Release[],
): Release[] => {
  const byVersion = new Map(translated.map((item) => [item.version, item]));
  return releases.map((release) => {
    const other = byVersion.get(release.version);
    return other ? { ...other, date: release.date } : release;
  });
};

export const whatsNewKey = 'notex-whats-new-seen';

const storage = (): Storage | undefined => {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
};

/** The newest release this device has shown, or null if none yet. */
export const readSeen = (): string | null => {
  return storage()?.getItem(whatsNewKey) ?? null;
};

export const markSeen = (version: string) => {
  try {
    storage()?.setItem(whatsNewKey, version);
  } catch {
    // Storage full or unavailable: it shows again next launch.
  }
};

/**
 * True when this device used the app before What's new existed: it already
 * remembers a last viewed note. A fresh install has nothing yet.
 */
export const usedBefore = (): boolean => {
  const store = storage();
  if (!store) return false;
  for (let i = 0; i < store.length; i++)
    if (store.key(i)?.startsWith('notex-last-view:')) return true;
  return false;
};

/**
 * What to do at startup: show the newest release once per device, but not on
 * a fresh install's first run (it is only marked as seen).
 */
export const startupAction = (
  latest: string | undefined,
  seen: string | null,
  firstRun: boolean,
): 'show' | 'mark' | 'none' => {
  if (!latest || seen === latest) return 'none';
  if (seen === null && firstRun) return 'mark';
  return 'show';
};
