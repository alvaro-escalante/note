/* global require, module, process, URL */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { build } = require('./package.json');

const feed = process.env.NOTEX_UPDATE_URL;
const url = feed && URL.parse(feed);
if (
  !url ||
  url.protocol !== 'https:' ||
  url.username ||
  url.password ||
  url.search ||
  url.hash ||
  !url.pathname.endsWith('/')
) {
  throw new Error('NOTEX_UPDATE_URL must be an HTTPS directory URL ending in /.');
}
const identity = process.env.NOTEX_SIGNING_IDENTITY;
if (!identity?.startsWith('Developer ID Application: ')) {
  throw new Error('Set NOTEX_SIGNING_IDENTITY to a Developer ID Application identity.');
}
for (const name of ['APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID']) {
  if (!process.env[name]) throw new Error(`Set ${name} to notarize the app.`);
}

module.exports = {
  ...build,
  forceCodeSigning: true,
  publish: { provider: 'generic', url: url.href },
  mac: {
    ...build.mac,
    identity,
    hardenedRuntime: true,
    notarize: true,
    target: [
      { target: 'dmg', arch: ['x64'] },
      { target: 'zip', arch: ['x64'] },
    ],
  },
};
