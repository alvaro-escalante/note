/* global require, module */
/* eslint-disable @typescript-eslint/no-require-imports */
const { build } = require('./package.json');
const { APP_NAME } = require('./src/branding.json');

module.exports = {
  ...build,
  productName: APP_NAME,
  mac: { ...build.mac, identity: '-' },
};
