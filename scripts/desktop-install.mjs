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
import { promisify } from 'node:util';
import { desktopMain, releaseDir, root } from './desktop-common.mjs';

const exec = promisify(execFile);
const applications = '/Applications';
const installed = join(applications, 'notex.app');
const bundleId = 'net.alvaro-naves.notex';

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
    if (!entry.isFile() || !/^notex-.*\.dmg$/.test(entry.name)) continue;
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
      `No notex DMG in ${releaseDir}. Run pnpm dist:desktop first.`,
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
  throw new Error('notex is still running. Quit it before installing.');
}

async function copyApp(source, replacing, checkInterrupted) {
  const staging = await mkdtemp(join(applications, '.notex-install-'));
  const stagedApp = join(staging, 'notex.app');
  const backup = join(staging, 'previous.app');
  let preserveBackup = false;
  try {
    await exec('/usr/bin/ditto', [source, stagedApp]);
    checkInterrupted();
    if (await exists(installed)) {
      if (!replacing)
        throw new Error(
          `${installed} appeared during installation; nothing was replaced.`,
        );
      await rename(installed, backup);
    }
    try {
      await rename(stagedApp, installed);
    } catch (error) {
      if (await exists(backup)) {
        try {
          await rename(backup, installed);
        } catch (restoreError) {
          preserveBackup = true;
          throw new Error(
            `Installation failed and could not restore the old app. It is at ${backup}: ${restoreError.message}`,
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

await desktopMain(async (args) => {
  if (args.length) throw new Error('Usage: pnpm desktop:install');
  const dir = join(root, releaseDir);
  if (!(await exists(dir)))
    throw new Error(
      `No notex DMG in ${releaseDir}. Run pnpm dist:desktop first.`,
    );
  const dmg = await newestDmg(dir);
  const replacing = await exists(installed);
  if (replacing && !(await confirmReplacement())) {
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
      const source = join(mount, 'notex.app');
      const { stdout } = await exec('/usr/libexec/PlistBuddy', [
        '-c',
        'Print :CFBundleIdentifier',
        join(source, 'Contents', 'Info.plist'),
      ]);
      if (stdout.trim() !== bundleId)
        throw new Error('The DMG does not contain the expected notex app.');
      checkInterrupted();
      await copyApp(source, replacing, checkInterrupted);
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
