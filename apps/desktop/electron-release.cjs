/* global require, module, process, URL */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { build } = require('./package.json');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { APP_NAME } = require('./src/shared/branding.json');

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
  throw new Error(
    'NOTEX_UPDATE_URL must be an HTTPS directory URL ending in /.',
  );
}
const identity = process.env.NOTEX_SIGNING_IDENTITY;
const identityPrefix = 'Developer ID Application: ';
const signingName = identity?.startsWith(identityPrefix)
  ? identity.slice(identityPrefix.length).trim()
  : '';
if (!signingName) {
  throw new Error(
    'Set NOTEX_SIGNING_IDENTITY to a Developer ID Application identity.',
  );
}
for (const name of [
  'APPLE_ID',
  'APPLE_APP_SPECIFIC_PASSWORD',
  'APPLE_TEAM_ID',
]) {
  if (!process.env[name]) throw new Error(`Set ${name} to notarize the app.`);
}

const version = process.env.NOTEX_RELEASE_VERSION;
const artifactSuffix = process.env.NOTEX_RELEASE_ARTIFACT_SUFFIX;
if (
  version !== undefined &&
  !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)
) {
  throw new Error(
    'NOTEX_RELEASE_VERSION must be a stable major.minor.patch version.',
  );
}
if (artifactSuffix !== undefined && !/^\d+-\d+$/.test(artifactSuffix)) {
  throw new Error(
    'NOTEX_RELEASE_ARTIFACT_SUFFIX must be a run ID and attempt.',
  );
}

module.exports = {
  ...build,
  productName: APP_NAME,
  ...(version && { extraMetadata: { version } }),
  ...(artifactSuffix && {
    artifactName: `\${productName}-\${version}-\${arch}-${artifactSuffix}.\${ext}`,
  }),
  forceCodeSigning: true,
  publish: { provider: 'generic', url: url.href },
  mac: {
    ...build.mac,
    identity: signingName,
    hardenedRuntime: true,
    notarize: true,
    target: [
      { target: 'dmg', arch: ['universal'] },
      { target: 'zip', arch: ['universal'] },
    ],
  },
};
