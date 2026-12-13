/* global require, module, console, process, __dirname */
/* eslint-disable @typescript-eslint/no-require-imports */
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { build } = require('./package.json');
const { APP_NAME } = require('./src/shared/branding.json');

// A self-signed "Note Local" code-signing certificate in the login keychain
// gives every build the same signature, so macOS keeps Keychain and privacy
// grants across updates. An ad-hoc signature changes with each build. Without
// the certificate (or off macOS) the build falls back to ad-hoc signing.
const LOCAL_IDENTITY = 'Note Local';
const hasLocalIdentity = () => {
  try {
    return execFileSync(
      'security',
      ['find-identity', '-v', '-p', 'codesigning'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).includes(`"${LOCAL_IDENTITY}"`);
  } catch {
    return false;
  }
};
// NOTE_ADHOC=1 signs ad-hoc even when the certificate is there.
const identity =
  process.env.NOTE_ADHOC !== '1' && hasLocalIdentity() ? LOCAL_IDENTITY : '-';
if (identity === '-')
  console.warn(
    `No trusted "${LOCAL_IDENTITY}" code-signing certificate: signing ad-hoc.`,
  );

module.exports = {
  ...build,
  productName: APP_NAME,
  // Universal app without a developer account: runs on Intel and Apple
  // Silicon. Hardened runtime would need extra Electron entitlements and adds
  // nothing for a personal build, so it stays off.
  // No secure timestamp: codesign would ask Apple's timestamp server once per
  // file, which can stall the build for a self-signed certificate. A
  // timestamp only matters for Developer ID notarization.
  mac: { ...build.mac, identity, hardenedRuntime: false, timestamp: 'none' },
  // macOS 26 draws a plain .icns on a grey plate. A custom Finder icon is
  // shown as is, so give the app the transparent notebook itself. It runs
  // after signing (codesign rejects Finder metadata) and before the DMG.
  afterSign({ appOutDir, packager }) {
    const app = join(appOutDir, `${packager.appInfo.productFilename}.app`);
    execFileSync(
      'xcrun',
      [
        'swift',
        join(__dirname, 'set-finder-icon.swift'),
        join(__dirname, 'icon', 'notebook.png'),
        app,
      ],
      { stdio: 'inherit' },
    );
  },
};
