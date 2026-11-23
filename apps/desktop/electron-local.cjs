/* global require, module, __dirname */
/* eslint-disable @typescript-eslint/no-require-imports */
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { build } = require('./package.json');

module.exports = {
  ...build,
  afterPack({ appOutDir, packager }) {
    const app = join(appOutDir, `${packager.appInfo.productFilename}.app`);
    execFileSync(
      'xcrun',
      [
        'swift',
        join(__dirname, 'set-finder-icon.swift'),
        join(__dirname, build.mac.icon),
        app,
      ],
      { stdio: 'inherit' },
    );
  },
};
