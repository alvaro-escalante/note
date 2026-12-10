// pnpm dist:android: builds the Android APK (debug-signed, for sideloading)
// with the desktop version, copies it next to the DMG as
// Note-<version>-android.apk with its .sha256, then removes older APKs from
// the release folder. If any step fails, nothing is deleted.
import console from 'node:console';
import { copyFile, readdir, rm, writeFile } from 'node:fs/promises';
import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import {
  APP_NAME,
  command,
  desktopMain,
  readVersion,
  releaseDir,
  root,
} from './desktop-common.mjs';
import { sha256 } from './desktop-dist.mjs';

export const androidApk = (version) => `${APP_NAME}-${version}-android.apk`;
const builtApk =
  'apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk';

/** Removes APKs (and their .sha256) other than `apk` from `dir`. */
export const pruneOldApks = async (dir, apk) => {
  const keep = new Set([apk, `${apk}.sha256`]);
  const removed = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (
      !entry.isFile() ||
      !/\.apk(?:\.sha256)?$/.test(entry.name) ||
      keep.has(entry.name)
    )
      continue;
    await rm(join(dir, entry.name));
    removed.push(entry.name);
  }
  return removed.sort();
};

export const distAndroid = async () => {
  const version = readVersion();
  const dir = join(root, releaseDir);
  const source = join(root, builtApk);
  // Stale output must not pass for this build.
  await rm(source, { force: true });
  command('pnpm', ['--filter', '@note/mobile', 'apk']);
  if (!lstatSync(source, { throwIfNoEntry: false })?.size)
    throw new Error(`The Android build did not produce ${source}`);
  mkdirSync(dir, { recursive: true });
  const apk = join(dir, androidApk(version));
  await copyFile(source, apk);
  const { size } = lstatSync(apk);
  const checksum = await sha256(apk);
  await writeFile(`${apk}.sha256`, `${checksum}  ${basename(apk)}\n`);
  if (realpathSync(dir) !== join(realpathSync(root), releaseDir))
    throw new Error(`Refusing to prune ${dir}.`);
  const removed = await pruneOldApks(dir, basename(apk));
  console.log(
    `APK: ${apk}\nSize: ${size} bytes\nSHA-256: ${checksum}\n` +
      (removed.length
        ? `Removed older APKs: ${removed.join(', ')}`
        : 'No older APKs to remove.'),
  );
  return { apk, size, checksum };
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await desktopMain(distAndroid);
