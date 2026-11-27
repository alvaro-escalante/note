import { execFile } from 'node:child_process';
import console from 'node:console';
import {
  lstat,
  mkdtemp,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { APP_NAME, desktopMain, releaseDir, root } from './desktop-common.mjs';

const exec = promisify(execFile);
const applications = '/Applications';
const bundleName = `${APP_NAME}.app`;
const installed = join(applications, bundleName);
const bundleId = 'net.alvaro-naves.notex';
export const candidates = async (directory) =>
  (await readdir(directory))
    .filter((name) =>
      // Also replace the app from before its rename to Note.
      [bundleName, 'Notex.app'].some(
        (known) => name.toLowerCase() === known.toLowerCase(),
      ),
    )
    .sort();

async function exists(path) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function newestDmg(dir) {
  let latest;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (
      !entry.isFile() ||
      !entry.name.startsWith(`${APP_NAME}-`) ||
      !entry.name.endsWith(`-${process.arch}.dmg`)
    )
      continue;
    const path = join(dir, entry.name);
    const { mtimeMs } = await stat(path);
    if (
      !latest ||
      mtimeMs > latest.mtimeMs ||
      (mtimeMs === latest.mtimeMs && path > latest.path)
    )
      latest = { path, mtimeMs };
  }
  if (!latest)
    throw new Error(
      `No ${APP_NAME} ${process.arch} DMG in ${releaseDir}. Build it first.`,
    );
  return latest.path;
}

async function confirmReplacement() {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw new Error(`Use an interactive terminal to replace ${installed}.`);
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return /^(y|yes)$/i.test(
      (await prompt.question(`Replace ${installed}? [y/N] `)).trim(),
    );
  } finally {
    prompt.close();
  }
}

async function quitNotex(checkInterrupted) {
  const running = async () => {
    const { stdout } = await exec('/usr/bin/lsappinfo', [
      'find',
      `bundleID=${bundleId}`,
    ]);
    return stdout.trim() !== '';
  };
  if (!(await running())) return;
  await exec(
    '/usr/bin/osascript',
    ['-e', `tell application id "${bundleId}" to quit`],
    { timeout: 30_000 },
  );
  for (let i = 0; i < 50; i++) {
    checkInterrupted();
    if (!(await running())) return;
    await sleep(200);
  }
  throw new Error(`${APP_NAME} is still running. Quit it before installing.`);
}

export async function copyApp(source, directory, replacing, checkInterrupted) {
  const staging = await mkdtemp(join(directory, '.notex-install-'));
  const stagedApp = join(staging, 'incoming.app');
  const backups = [];
  let preserveBackup = false;
  try {
    await exec('/usr/bin/ditto', [source, stagedApp]);
    checkInterrupted();
    const current = await candidates(directory);
    if (current.join('\0') !== replacing.join('\0'))
      throw new Error(
        `The installed ${APP_NAME} bundles changed during installation.`,
      );
    for (const name of current) {
      const path = join(directory, name);
      const { stdout } = await exec('/usr/libexec/PlistBuddy', [
        '-c',
        'Print :CFBundleIdentifier',
        join(path, 'Contents', 'Info.plist'),
      ]);
      if (!(await lstat(path)).isDirectory() || stdout.trim() !== bundleId)
        throw new Error(`Refusing to replace an unexpected bundle at ${path}.`);
    }
    try {
      for (const name of current) {
        const path = join(directory, name);
        const backup = join(staging, `previous-${backups.length}.app`);
        await rename(path, backup);
        backups.push({ path, backup });
      }
      checkInterrupted();
      await rename(stagedApp, join(directory, bundleName));
    } catch (error) {
      for (const { path, backup } of backups.reverse()) {
        try {
          await rename(backup, path);
        } catch (restoreError) {
          preserveBackup = true;
          throw new Error(
            `Installation failed and could not restore all old apps. Remaining bundles are in ${staging}: ${restoreError.message}`,
            { cause: error },
          );
        }
      }
      throw error;
    }
  } finally {
    if (!preserveBackup) await rm(staging, { recursive: true });
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await desktopMain(async (args) => {
    if (args.length) throw new Error('Usage: pnpm desktop:install');
    const dir = join(root, releaseDir);
    if (!(await exists(dir)))
      throw new Error(
        `No ${APP_NAME} DMG in ${releaseDir}. Run pnpm dist:desktop first.`,
      );
    const dmg = await newestDmg(dir);
    const replacing = await candidates(applications);
    if (replacing.length && !(await confirmReplacement())) {
      console.log('Installation cancelled.');
      return;
    }
    console.log(`Installing from ${dmg}`);
    const mount = await mkdtemp(join(tmpdir(), 'notex-dmg-'));
    let mounted = false;
    let interrupted = false;
    const interrupt = () => {
      interrupted = true;
    };
    const checkInterrupted = () => {
      if (interrupted) throw new Error('Installation interrupted.');
    };
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', interrupt);
    try {
      const device = (await stat(mount)).dev;
      await quitNotex(checkInterrupted);
      checkInterrupted();
      try {
        await exec('/usr/bin/hdiutil', [
          'attach',
          '-readonly',
          '-nobrowse',
          '-mountpoint',
          mount,
          dmg,
        ]);
        mounted = true;
        checkInterrupted();
        const source = join(mount, bundleName);
        const { stdout } = await exec('/usr/libexec/PlistBuddy', [
          '-c',
          'Print :CFBundleIdentifier',
          join(source, 'Contents', 'Info.plist'),
        ]);
        if (stdout.trim() !== bundleId)
          throw new Error(
            `The DMG does not contain the expected ${APP_NAME} app.`,
          );
        checkInterrupted();
        await copyApp(source, applications, replacing, checkInterrupted);
      } finally {
        // Attach may have mounted the volume before being interrupted.
        if (mounted || (await stat(mount)).dev !== device)
          await exec('/usr/bin/hdiutil', ['detach', mount]);
      }
    } finally {
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', interrupt);
      // Never recursively remove a mount point, even when detach fails.
      await rmdir(mount).catch((error) => {
        console.error(
          `Could not remove mount directory ${mount}: ${error.message}`,
        );
      });
    }
    checkInterrupted();
    await exec('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', installed]);
    await exec('/usr/bin/open', [installed]);
  });
