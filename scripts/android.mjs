// Android over USB: `check` makes sure a phone is connected, `install` puts
// the newest APK on it: the release one (Note-<version>-android.apk next to
// the DMG) or the last debug build, whichever is newer. Nothing is built here;
// pnpm android:build builds first.
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import console from 'node:console';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { APP_NAME, releaseDir, root } from './desktop-common.mjs';

export const noPhone =
  'No Android phone found over USB. Plug it in, unlock it and allow USB debugging, then retry.';
export const debugApk = join(
  root,
  'apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk',
);

const mtime = (path) => statSync(path, { throwIfNoEntry: false })?.mtimeMs;

/** The most recently built APK, release or debug; undefined if none. */
export const newestApk = (dir = join(root, releaseDir), debug = debugApk) => {
  let names = [];
  try {
    names = readdirSync(dir);
  } catch {
    // No release folder yet.
  }
  const found = [
    ...names
      .filter(
        (name) =>
          name.startsWith(`${APP_NAME}-`) && name.endsWith('-android.apk'),
      )
      .map((name) => join(dir, name)),
    debug,
  ]
    .map((path) => ({ path, time: mtime(path) }))
    .filter(({ time }) => time !== undefined)
    .sort((a, b) => b.time - a.time);
  return found[0]?.path;
};

/** adb from ANDROID_HOME, else the SDK Android Studio installs. */
export const adbPath = (env = process.env, home = homedir()) => {
  const sdk = env.ANDROID_HOME || join(home, 'Library/Android/sdk');
  return join(sdk, 'platform-tools', 'adb');
};

/** True when exactly one phone is ready over USB. */
export const phoneConnected = (run = spawnSync, adb = adbPath()) => {
  const result = run(adb, ['-d', 'get-state'], { encoding: 'utf8' });
  return result.status === 0 && result.stdout?.trim() === 'device';
};

export const main = (
  command,
  run = spawnSync,
  adb = adbPath(),
  apk = command === 'install' ? newestApk() : undefined,
) => {
  if (!phoneConnected(run, adb)) {
    console.error(noPhone);
    return 1;
  }
  if (command === 'check') return 0;
  if (command === 'install') {
    if (!apk) {
      console.error('No Android APK built yet. Run pnpm android:build first.');
      return 1;
    }
    console.log(`Installing ${apk}`);
    return run(adb, ['-d', 'install', '-r', apk], { stdio: 'inherit' })
      .status === 0
      ? 0
      : 1;
  }
  console.error('Usage: node scripts/android.mjs check|install');
  return 2;
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exitCode = main(process.argv[2]);
