// pnpm dist:desktop: builds the universal (Intel + Apple Silicon) DMG, checks
// it, writes its .sha256, and only then removes older builds from the release
// folder. If any step fails, nothing is deleted.
import console from 'node:console';
import { createHash } from 'node:crypto';
import { createReadStream, lstatSync, realpathSync } from 'node:fs';
import { readdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import {
  APP_NAME,
  command,
  desktopMain,
  dmgName,
  readVersion,
  releaseDir,
  root,
} from './desktop-common.mjs';

export const universalDmg = (version) => dmgName(version, 'universal');
export const universalApp = join(
  releaseDir,
  'mac-universal',
  `${APP_NAME}.app`,
);

export const sha256 = async (path) => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
};

/**
 * Removes older build output from `dir`, keeping `dmg` (a file name) and its
 * .sha256 and .blockmap. Only DMG files and the electron-builder `mac*`
 * folders directly inside `dir` are removed; symlinks are never followed.
 */
export const pruneOldBuilds = async (dir, dmg) => {
  const keep = new Set([dmg, `${dmg}.sha256`, `${dmg}.blockmap`]);
  const removed = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const old =
      (entry.isFile() &&
        /\.dmg(?:\.sha256|\.blockmap)?$/.test(entry.name) &&
        !keep.has(entry.name)) ||
      (entry.isDirectory() &&
        /^mac(?:-[\w-]+)?$/.test(entry.name) &&
        entry.name !== 'mac-universal');
    if (!old) continue;
    await rm(join(dir, entry.name), { recursive: entry.isDirectory() });
    removed.push(entry.name);
  }
  return removed.sort();
};

/** Checks the built app: both architectures, and a valid ad-hoc signature. */
export const verifyApp = (app) => {
  const executable = join(app, 'Contents', 'MacOS', APP_NAME);
  const archs = command('lipo', ['-archs', executable], {
    capture: true,
  }).out;
  if (archs.split(/\s+/).sort().join(' ') !== 'arm64 x86_64')
    throw new Error(
      `Expected x86_64 and arm64 in ${executable}, got ${archs}.`,
    );
  command('codesign', ['--verify', '--deep', '--verbose=1', app]);
  return archs;
};

export const distDesktop = async (args = []) => {
  const version = readVersion();
  const dir = join(root, releaseDir);
  command('pnpm', ['build:desktop']);
  command('pnpm', ['--filter', '@note/desktop', 'dist', ...args]);
  const dmg = join(dir, universalDmg(version));
  const info = lstatSync(dmg, { throwIfNoEntry: false });
  if (!info?.isFile() || !info.size)
    throw new Error(`Packaging did not produce the expected DMG: ${dmg}`);
  const archs = verifyApp(join(root, universalApp));
  const checksum = await sha256(dmg);
  await writeFile(`${dmg}.sha256`, `${checksum}  ${basename(dmg)}\n`);
  // Never prune anywhere but the release folder itself.
  if (realpathSync(dir) !== join(realpathSync(root), releaseDir))
    throw new Error(`Refusing to prune ${dir}.`);
  const removed = await pruneOldBuilds(dir, basename(dmg));
  console.log(
    `DMG: ${dmg}\nSize: ${info.size} bytes\nSHA-256: ${checksum}\n` +
      `Architectures: ${archs}\n` +
      (removed.length
        ? `Removed older builds: ${removed.join(', ')}`
        : 'No older builds to remove.'),
  );
  return { dmg, size: info.size, checksum };
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await desktopMain(distDesktop);
