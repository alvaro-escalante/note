// What the Mac app reads from GitHub Releases: the newest stable release and
// its universal DMG plus .sha256, as pnpm desktop:release:* publishes them.
import { readFileSync } from 'node:fs';

export type ReleaseAsset = { name: string; url: string };
export type MacRelease = {
  version: string;
  dmg: ReleaseAsset;
  checksum: ReleaseAsset;
};

const versionPattern = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const repoPattern = /^[\w.-]+\/[\w.-]+$/;

const versionParts = (version: string) =>
  versionPattern.exec(version)?.slice(1).map(Number);

/** True when `candidate` is a higher x.y.z version than `current`. */
export const isNewer = (candidate: string, current: string) => {
  const next = versionParts(candidate);
  const now = versionParts(current);
  if (!next || !now) return false;
  const index = next.findIndex((part, i) => part !== now[i]);
  return index >= 0 && (next[index] ?? 0) > (now[index] ?? 0);
};

/** An "owner/name" repository, or '' when unset or malformed. */
export const parseRepo = (value: unknown) =>
  typeof value === 'string' && repoPattern.test(value.trim())
    ? value.trim()
    : '';

/**
 * The repository the app checks for updates, written at build time by
 * scripts/update-feed.mjs. Empty when the build has none: no self-update.
 */
export const builtInRepo = () => {
  try {
    const { repo } = JSON.parse(
      readFileSync(
        new URL('../shared/update-feed.json', import.meta.url),
        'utf8',
      ),
    ) as { repo?: unknown };
    return parseRepo(repo);
  } catch {
    return '';
  }
};

const record = (value: unknown) =>
  typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;

/**
 * The release's universal DMG and checksum, from a GitHub "latest release"
 * answer. Undefined for drafts, prereleases, odd tags or missing assets.
 */
export const macRelease = (
  json: unknown,
  appName: string,
): MacRelease | undefined => {
  const release = record(json);
  const tag = release?.tag_name;
  if (
    !release ||
    release.draft ||
    release.prerelease ||
    typeof tag !== 'string' ||
    !versionPattern.test(tag)
  )
    return undefined;
  const version = tag.replace(/^v/, '');
  const assets = Array.isArray(release.assets)
    ? release.assets.map(record)
    : [];
  const asset = (name: string): ReleaseAsset | undefined => {
    const url = assets.find((entry) => entry?.name === name)?.url;
    return typeof url === 'string' && url.startsWith('https://api.github.com/')
      ? { name, url }
      : undefined;
  };
  const dmgName = `${appName}-${version}-universal.dmg`;
  const dmg = asset(dmgName);
  const checksum = asset(`${dmgName}.sha256`);
  return dmg && checksum ? { version, dmg, checksum } : undefined;
};

/** The SHA-256 in a "<hash>  <file>" line, if it names `fileName`. */
export const parseChecksum = (text: string, fileName: string) => {
  const match = /^([a-f\d]{64}) {2}(\S.*)\n?$/.exec(text);
  return match?.[2] === fileName ? match[1] : undefined;
};

/**
 * The "## Note x.y.z · date" section of a releases.md, heading included, so
 * the app can show what is new in a version before installing it.
 */
export const releaseSection = (markdown: string, version: string) => {
  const text = markdown.replace(/<!--[\s\S]*?-->/g, '');
  const escaped = version.replaceAll('.', '\\.');
  const heading = new RegExp(String.raw`^## (?:Note\s+)?${escaped}\s*[·•—–-]`);
  const block = text.split(/^(?=## )/m).find((part) => heading.test(part));
  return block?.trim() || undefined;
};
