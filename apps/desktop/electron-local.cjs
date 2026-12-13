/* global require, module, __dirname */
/* eslint-disable @typescript-eslint/no-require-imports */
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { build } = require('./package.json');
const { APP_NAME } = require('./src/shared/branding.json');

module.exports = {
  ...build,
  productName: APP_NAME,
  // Ad-hoc signed universal app: runs on Intel and Apple Silicon without a
  // developer account. Hardened runtime needs a real identity, so it is off.
  mac: { ...build.mac, identity: '-', hardenedRuntime: false },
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
