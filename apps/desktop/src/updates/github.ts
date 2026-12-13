// GitHub Releases over HTTPS. Public releases need no token. While the
// repository is private, the GitHub CLI's own token on this Mac is used, and
// only for api.github.com: asset downloads redirect to a signed URL that gets
// no token.
import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import type { ReleaseAsset } from './release-feed.js';

const exec = promisify(execFile);
const api = 'https://api.github.com';
const ghPaths = ['/opt/homebrew/bin/gh', '/usr/local/bin/gh'];

const ghToken = async () => {
  for (const gh of ghPaths) {
    try {
      const { stdout } = await exec(
        gh,
        ['auth', 'token', '--hostname', 'github.com'],
        { timeout: 10_000 },
      );
      if (stdout.trim()) return stdout.trim();
    } catch {
      // Not installed here or not signed in: try the next one.
    }
  }
  return undefined;
};

const headers = (token?: string, accept = 'application/vnd.github+json') => ({
  Accept: accept,
  'User-Agent': 'Note-desktop-updater',
  'X-GitHub-Api-Version': '2022-11-28',
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
});

const request = async (
  url: string,
  signal: AbortSignal,
  token?: string,
  accept?: string,
) => {
  let response = await fetch(url, {
    headers: headers(token, accept),
    redirect: 'manual',
    signal,
  });
  for (let hop = 0; hop < 5; hop++) {
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location) break;
    response = await fetch(new URL(location, url), {
      headers: headers(undefined, accept),
      redirect: 'manual',
      signal,
    });
  }
  return response;
};

const failed = (response: Response) =>
  new Error(`GitHub answered ${response.status}.`);

/**
 * The repository's latest release as JSON, or undefined when it has none (or
 * is private and no signed-in GitHub CLI can see it). Also returns the token
 * that was needed, for the downloads.
 */
export const latestRelease = async (repo: string, signal: AbortSignal) => {
  const url = `${api}/repos/${repo}/releases/latest`;
  let response = await request(url, signal);
  let token: string | undefined;
  if (response.status === 404) {
    token = await ghToken();
    if (token) response = await request(url, signal, token);
  }
  if (response.status === 404) return { json: undefined, token };
  if (!response.ok) throw failed(response);
  return { json: (await response.json()) as unknown, token };
};

export const assetText = async (
  asset: ReleaseAsset,
  signal: AbortSignal,
  token?: string,
) => {
  const response = await request(
    asset.url,
    signal,
    token,
    'application/octet-stream',
  );
  if (!response.ok) throw failed(response);
  return response.text();
};

/** A file of the repository at a tag, or undefined if it has none. */
export const repoFile = async (
  repo: string,
  path: string,
  ref: string,
  signal: AbortSignal,
  token?: string,
) => {
  const response = await request(
    `${api}/repos/${repo}/contents/${path}?ref=${encodeURIComponent(ref)}`,
    signal,
    token,
    'application/vnd.github.raw',
  );
  return response.ok ? response.text() : undefined;
};

/**
 * Streams the asset to `path` (no quarantine flag: the app writes it),
 * reporting bytes received and the total (0 when the server sends none).
 */
export const downloadAsset = async (
  asset: ReleaseAsset,
  path: string,
  signal: AbortSignal,
  token: string | undefined,
  onProgress: (received: number, total: number) => void,
) => {
  const response = await request(
    asset.url,
    signal,
    token,
    'application/octet-stream',
  );
  if (!response.ok || !response.body) throw failed(response);
  const total = Number(response.headers.get('content-length')) || 0;
  let received = 0;
  const count = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      received += chunk.length;
      onProgress(received, total);
      done(null, chunk);
    },
  });
  await pipeline(
    Readable.fromWeb(response.body as ReadableStream),
    count,
    createWriteStream(path, { flags: 'wx' }),
  );
};
