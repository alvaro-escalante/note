import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
} from 'node:fs/promises';
import { join } from 'node:path';
import { isMissing, writePrivate } from '../auth/token-store.js';

const storage = ['IndexedDB', 'Local Storage'];
const limit = 1_000_000_000;

export const backupProfile = async (
  profile: string,
  name: string,
  version: string,
  maxBytes = limit,
) => {
  const marker = join(profile, 'last-run.json');
  const current = JSON.stringify({ name, version });
  const previous = await readFile(marker, 'utf8').catch((error: unknown) => {
    if (!isMissing(error)) throw error;
  });
  if (current === previous) return;

  let bytes = 0;
  const measure = async (path: string): Promise<void> => {
    const info = await lstat(path);
    if (info.isDirectory()) {
      for (const entry of await readdir(path)) {
        await measure(join(path, entry));
        if (bytes > maxBytes) break;
      }
    } else if (info.isFile()) bytes += info.size;
    else
      throw new Error(
        'Unexpected non-regular entry in desktop profile storage.',
      );
  };

  const folders: string[] = [];
  for (const folder of storage) {
    const path = join(profile, folder);
    const info = await lstat(path).catch((error: unknown) => {
      if (!isMissing(error)) throw error;
    });
    if (!info) continue;
    if (!info.isDirectory())
      throw new Error('Unexpected desktop profile storage path.');
    folders.push(folder);
    await measure(path);
    if (bytes > maxBytes) break;
  }
  if (bytes > maxBytes) {
    console.warn(
      `${name}: skipping the pre-upgrade profile backup; local storage exceeds ${maxBytes} bytes.`,
    );
  } else if (folders.length) {
    const parent = `${profile}-backups`;
    await mkdir(parent, { recursive: true, mode: 0o700 });
    if (!(await lstat(parent)).isDirectory())
      throw new Error('Unexpected desktop profile backup path.');
    const stage = await mkdtemp(join(parent, '.copy-'));
    try {
      for (const folder of folders)
        await cp(join(profile, folder), join(stage, folder), {
          recursive: true,
          errorOnExist: true,
          force: false,
        });
      await rename(
        stage,
        join(parent, `backup-${Date.now()}-${stage.slice(-6)}`),
      );
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
    const backups = (await readdir(parent, { withFileTypes: true }))
      .filter(
        (entry) =>
          entry.isDirectory() && /^backup-\d+-[A-Za-z0-9]{6}$/.test(entry.name),
      )
      .map(({ name }) => name)
      .sort()
      .reverse();
    for (const backup of backups.slice(2))
      await rm(join(parent, backup), { recursive: true });
  }
  writePrivate(marker, current);
};
