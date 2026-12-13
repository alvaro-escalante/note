// Self-updates for the ad-hoc signed Mac app, from the repository's GitHub
// Releases: find a newer release, download and verify its DMG beside the
// installed app, then swap it in when the app quits for the update.
import { join } from 'node:path';
import { t } from '../i18n/i18n.js';
import { assetText, downloadAsset, latestRelease } from './github.js';
import {
  canReplace,
  extractApp,
  newStaging,
  removeStaleUpdates,
  sha256File,
  swapAfterExit,
  type StagedUpdate,
} from './mac-install.js';
import { isNewer, macRelease, parseChecksum } from './release-feed.js';
import type { MacRelease } from './release-feed.js';
import type { desktopUpdates } from './updates.js';

export const macUpdater = ({
  appName,
  bundleId,
  version,
  bundle,
  repo,
  updates,
}: {
  appName: string;
  bundleId: string;
  version: string;
  bundle: string;
  repo: string;
  updates: ReturnType<typeof desktopUpdates>;
}) => {
  let token: string | undefined;
  let staged: StagedUpdate | undefined;
  let preparing: Promise<void> | undefined;

  /** The newer release, or undefined when this is the newest. */
  const newer = async (): Promise<MacRelease | undefined> => {
    const latest = await latestRelease(repo, AbortSignal.timeout(30_000));
    token = latest.token;
    const release = macRelease(latest.json, appName);
    return release && isNewer(release.version, version) ? release : undefined;
  };

  const stage = async (release: MacRelease) => {
    if (updates.status().status !== 'idle') return;
    if (!(await canReplace(bundle)))
      throw new Error(
        t('Move {app} to the Applications folder to update it.', {
          app: appName,
        }),
      );
    updates.downloading(release.version);
    const staging = await newStaging(bundle);
    try {
      const signal = AbortSignal.timeout(15 * 60_000);
      const dmg = join(staging, release.dmg.name);
      const expected = parseChecksum(
        await assetText(release.checksum, signal, token),
        release.dmg.name,
      );
      if (!expected) throw new Error('The update has no valid checksum.');
      await downloadAsset(release.dmg, dmg, signal, token);
      if ((await sha256File(dmg)) !== expected)
        throw new Error('The downloaded update does not match its checksum.');
      staged = await extractApp({
        dmg,
        staging,
        appName,
        bundleId,
        version: release.version,
      });
      updates.downloaded(release.version);
    } catch (error) {
      updates.dropped();
      await removeStaleUpdates(bundle);
      throw error;
    }
  };

  return {
    /** Clears update folders an earlier run left behind. */
    cleanUp: () => removeStaleUpdates(bundle),
    newer,
    /** Downloads and checks the release once, however often it is asked. */
    prepare: (release: MacRelease) =>
      (preparing ??= stage(release).finally(() => {
        preparing = undefined;
      })),
    /** From will-quit: swaps in the staged app if this quit is the update. */
    installOnExit: () => {
      if (staged && updates.status().status === 'restarting')
        swapAfterExit(bundle, staged);
    },
  };
};
