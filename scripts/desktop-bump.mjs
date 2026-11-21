import { bumpVersion, desktopMain } from './desktop-common.mjs';

await desktopMain((args) => {
  if (args.length > 1)
    throw new Error('Usage: pnpm desktop:bump -- [patch|minor|major|x.y.z]');
  bumpVersion(args[0]);
});
