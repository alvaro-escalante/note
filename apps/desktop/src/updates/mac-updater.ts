// Self-updates for the ad-hoc signed Mac app, from the repository's GitHub
// Releases: find a newer release (with its What's new section), download and
// verify its DMG beside the installed app, then swap it in when the app quits.
import { join } from 'node:path';
import { isSpanish, t } from '../i18n/i18n.js';
import { assetText, downloadAsset, latestRelease, repoFile } from './github.js';
import {
  canReplace,
  extractApp,
  newStaging,
  removeStaleUpdates,
  sha256File,
  swapAfterExit,
  type StagedUpdate,
} from './mac-install.js';
import {
  isNewer,
  macRelease,
  parseChecksum,
  releaseSection,
  type MacRelease,
} from './release-feed.js';
import type { desktopUpdates } from './updates.js';

const notesPath = 'apps/web/src/features/whats-new/releases';

// Progress events at most this often, so the popup does not flood IPC.
const progressMs = 150;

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
  let found: MacRelease | undefined;
  let staged: StagedUpdate | undefined;
  let downloading: Promise<void> | undefined;

  const notes = async (release: MacRelease, signal: AbortSignal) => {
    const tag = `v${release.version}`;
    const read = (suffix: string) =>
      repoFile(repo, `${notesPath}${suffix}.md`, tag, signal, token)
        .then((text) => text && releaseSection(text, release.version))
        .catch(() => undefined);
    return (isSpanish() && (await read('.es'))) || (await read(''));
  };

  /**
   * Looks for a newer release. When there is one, the state becomes
   * available (unless it is already downloading or ready) and it is returned.
   */
  const find = async () => {
    const signal = AbortSignal.timeout(30_000);
    const latest = await latestRelease(repo, signal);
    token = latest.token;
    const release = macRelease(latest.json, appName);
    if (!release || !isNewer(release.version, version)) return undefined;
    if (found?.version !== release.version) {
      found = release;
      const current = updates.status();
      if (current.status === 'idle' || current.status === 'available')
        updates.available(
          { version: release.version, notes: await notes(release, signal) },
          version,
        );
    }
    return release;
  };

  const stage = async (release: MacRelease) => {
    const current = updates.status();
    if (current.status !== 'idle' && current.status !== 'available') return;
    if (!(await canReplace(bundle)))
      throw new Error(
        t('Move {app} to the Applications folder to update it.', {
          app: appName,
        }),
      );
    updates.downloading({
      version: release.version,
      notes: current.status === 'available' ? current.notes : undefined,
    });
    const staging = await newStaging(bundle);
    try {
      const signal = AbortSignal.timeout(30 * 60_000);
      const dmg = join(staging, release.dmg.name);
      const expected = parseChecksum(
        await assetText(release.checksum, signal, token),
        release.dmg.name,
      );
      if (!expected) throw new Error('The update has no valid checksum.');
      let last = 0;
      await downloadAsset(release.dmg, dmg, signal, token, (got, total) => {
        const now = Date.now();
        if (now - last < progressMs && got !== total) return;
        last = now;
        updates.progress(got, total);
      });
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
      updates.dropped(error instanceof Error ? error.message : String(error));
      await removeStaleUpdates(bundle);
      throw error;
    }
  };

  return {
    /** Clears update folders an earlier run left behind. */
    cleanUp: () => removeStaleUpdates(bundle),
    find,
    /** Downloads and checks the found release, once however often asked. */
    download: () =>
      found
        ? (downloading ??= stage(found).finally(() => {
            downloading = undefined;
          }))
        : Promise.reject(new Error('No update has been found yet.')),
    /**
     * From will-quit: swaps in a downloaded update. Restarting for it opens
     * the new app; an ordinary quit just leaves it installed for next time.
     */
    installOnExit: () => {
      const { status } = updates.status();
      if (staged && (status === 'restarting' || status === 'ready'))
        swapAfterExit(bundle, staged, status === 'restarting');
    },
  };
};
