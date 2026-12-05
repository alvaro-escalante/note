// Android over USB: `check` makes sure a phone is connected, `install` puts
// the debug APK on it. Used by pnpm android:check, android:install and
// devices:install.
import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { root } from './desktop-common.mjs';

export const noPhone =
  'No Android phone found over USB. Plug it in, unlock it and allow USB debugging, then retry.';
export const apk = join(
  root,
  'apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk',
);

/** adb from ANDROID_HOME, else the SDK Android Studio installs. */
export function adbPath(env = process.env, home = homedir()) {
  const sdk = env.ANDROID_HOME || join(home, 'Library/Android/sdk');
  return join(sdk, 'platform-tools', 'adb');
}

/** True when exactly one phone is ready over USB. */
export function phoneConnected(run = spawnSync, adb = adbPath()) {
  const result = run(adb, ['-d', 'get-state'], { encoding: 'utf8' });
  return result.status === 0 && result.stdout?.trim() === 'device';
}

export function main(command, run = spawnSync, adb = adbPath()) {
  if (!phoneConnected(run, adb)) {
    console.error(noPhone);
    return 1;
  }
  if (command === 'check') return 0;
  if (command === 'install')
    return run(adb, ['-d', 'install', '-r', apk], { stdio: 'inherit' })
      .status === 0
      ? 0
      : 1;
  console.error('Usage: node scripts/android.mjs check|install');
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exitCode = main(process.argv[2]);
