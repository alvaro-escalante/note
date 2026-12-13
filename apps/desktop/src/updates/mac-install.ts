// Puts a downloaded release in place of the running app without a developer
// account: the DMG is verified and its app copied next to the installed one
// (same volume), then a small shell helper swaps the bundles once this
// process has exited, and opens the new app.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { access, mkdtemp, readdir, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const stagingPrefix = '.note-update-';

export type StagedUpdate = { staging: string; app: string };

/** …/Note.app/Contents/MacOS/Note → …/Note.app */
export const bundleOf = (executable: string) =>
  dirname(dirname(dirname(executable)));

/**
 * Whether the app can replace itself: it must run from a real folder it can
 * write to, not from the DMG or a translocated (quarantined) copy.
 */
export const canReplace = async (bundle: string) => {
  if (
    !bundle.endsWith('.app') ||
    bundle.startsWith('/Volumes/') ||
    bundle.includes('/AppTranslocation/')
  )
    return false;
  try {
    await access(dirname(bundle), constants.W_OK);
    await access(bundle, constants.W_OK);
    return true;
  } catch {
    return false;
  }
};

/** Removes update folders left beside the app by an earlier run. */
export const removeStaleUpdates = async (bundle: string) => {
  const folder = dirname(bundle);
  const names = await readdir(folder).catch(() => []);
  for (const name of names.filter((entry) => entry.startsWith(stagingPrefix)))
    await rm(join(folder, name), { recursive: true, force: true }).catch(
      () => undefined,
    );
};

export const newStaging = (bundle: string) =>
  mkdtemp(join(dirname(bundle), stagingPrefix));

export const sha256File = async (path: string) => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
};

const plistValue = async (app: string, key: string) =>
  (
    await exec('/usr/libexec/PlistBuddy', [
      '-c',
      `Print :${key}`,
      join(app, 'Contents', 'Info.plist'),
    ])
  ).stdout.trim();

/**
 * Copies `appName`.app out of the DMG into the staging folder and checks it
 * is the same app (bundle id), the expected version and validly signed.
 */
export const extractApp = async ({
  dmg,
  staging,
  appName,
  bundleId,
  version,
}: {
  dmg: string;
  staging: string;
  appName: string;
  bundleId: string;
  version: string;
}): Promise<StagedUpdate> => {
  const app = join(staging, `${appName}.app`);
  const mount = await mkdtemp(join(tmpdir(), 'note-update-dmg-'));
  try {
    await exec('/usr/bin/hdiutil', [
      'attach',
      '-readonly',
      '-nobrowse',
      '-noautoopen',
      '-mountpoint',
      mount,
      dmg,
    ]);
    try {
      // ditto keeps the bundle's signature and its Finder icon metadata.
      await exec('/usr/bin/ditto', [join(mount, `${appName}.app`), app]);
    } finally {
      await exec('/usr/bin/hdiutil', ['detach', mount, '-force']).catch(
        () => undefined,
      );
    }
  } finally {
    await rmdir(mount).catch(() => undefined);
  }
  await rm(dmg, { force: true });
  if ((await plistValue(app, 'CFBundleIdentifier')) !== bundleId)
    throw new Error(`The update is not ${appName}.`);
  if ((await plistValue(app, 'CFBundleShortVersionString')) !== version)
    throw new Error(`The update is not ${appName} ${version}.`);
  await exec('/usr/bin/codesign', ['--verify', '--deep', app]);
  await exec('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', app]).catch(
    () => undefined,
  );
  return { staging, app };
};

// $1 pid to wait for, $2 installed bundle, $3 new bundle, $4 staging folder,
// $5 "1" to open the app afterwards. Gives up after two minutes; on a failed
// swap it puts the old app back.
const swapScript = `
i=0
while kill -0 "$1" 2>/dev/null; do
  i=$((i + 1))
  [ "$i" -gt 600 ] && exit 1
  sleep 0.2
done
if mv "$2" "$4/previous.app"; then
  if mv "$3" "$2"; then
    rm -rf "$4"
  else
    mv "$4/previous.app" "$2"
  fi
fi
[ "$5" = 1 ] && open "$2"
`;

/** Starts the helper that swaps in the staged app after this process exits. */
export const swapAfterExit = (
  bundle: string,
  { staging, app }: StagedUpdate,
  relaunch: boolean,
) =>
  spawn(
    '/bin/sh',
    [
      '-c',
      swapScript,
      'note-update',
      String(process.pid),
      bundle,
      app,
      staging,
      relaunch ? '1' : '0',
    ],
    { detached: true, stdio: 'ignore' },
  ).unref();
