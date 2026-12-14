import { useEffect, useId, useRef, useState } from 'react';
import branding from '../../../../desktop/src/shared/branding.json' with { type: 'json' };
import type { DesktopUpdate } from '../../../../desktop/src/shared/contract.js';
import { desktop } from '../../platform/desktop.js';
import type { Drafts } from '../editor/drafts.js';
import { t } from '../../shared/i18n/i18n.js';
import { parseReleases } from '../whats-new/releases.js';
import {
  useDesktopUpdate,
  useUpdateDialogOpen,
} from './hooks/use-desktop-update.js';

const app = branding.APP_NAME;
const megabytes = (bytes: number) => Math.round(bytes / 1_000_000);

const title = (update: Exclude<DesktopUpdate, { status: 'idle' }>) => {
  const values = { app, version: update.version };
  if (update.status === 'available')
    return t('{app} {version} is available', values);
  if (update.status === 'downloading')
    return t('Downloading {app} {version}…', values);
  if (update.status === 'restarting')
    return t('Installing {app} {version}…', values);
  if (update.status === 'failed')
    return t('Could not install {app} {version}', values);
  return t('{app} {version} is ready to install', values);
};

const subtitle = (update: Exclude<DesktopUpdate, { status: 'idle' }>) => {
  if (update.status === 'available' && update.installed)
    return t('You have {version}', { version: update.installed });
  if (update.status === 'available') return '';
  if (update.status === 'downloading')
    return t('You can keep working while it downloads');
  if (update.status === 'failed')
    return t('Quit and reopen {app} to try again.', { app });
  return t('{app} restarts to finish. Your notes and settings are kept.', {
    app,
  });
};

/** The release's headline and changes, from its What's new section. */
const ReleaseNotes = ({ notes }: { notes?: string }) => {
  const release = notes ? parseReleases(notes)[0] : undefined;
  if (!release) return null;
  return (
    <div className="update-dialog-notes">
      {release.headline && <h3>{release.headline}</h3>}
      {release.changes.length > 0 && (
        <ul>
          {release.changes.map((change) => (
            <li key={change}>{change}</li>
          ))}
        </ul>
      )}
    </div>
  );
};

const Progress = ({ received, total }: { received: number; total: number }) => {
  const percent = total
    ? Math.min(100, Math.round((received / total) * 100))
    : 0;
  return (
    <div className="update-progress">
      <div
        className="update-progress-track"
        role="progressbar"
        aria-label={t('Download progress')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div
          className="update-progress-fill"
          style={{ inlineSize: `${percent}%` }}
        />
      </div>
      <div className="update-progress-text">
        <span>{percent}%</span>
        <span>
          {total
            ? t('{received} of {total} MB', {
                received: megabytes(received),
                total: megabytes(total),
              })
            : t('{received} MB', { received: megabytes(received) })}
        </span>
      </div>
    </div>
  );
};

/**
 * The Mac app's update popup: the new version and what changed, Download &
 * Install, a progress bar while it downloads, then Install & Restart. Later
 * (or Hide) closes it; a downloaded update then installs on the next quit.
 */
const UpdatePopup = ({
  update,
  drafts,
  close,
}: {
  update: Exclude<DesktopUpdate, { status: 'idle' }>;
  drafts?: Drafts;
  close: () => void;
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement;
    if (typeof element.showModal === 'function') element.showModal();
    else element.setAttribute('open', '');
    primary.current?.focus();
    return () => {
      if (element.open && typeof element.close === 'function') element.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  const install = async () => {
    if (busy || !desktop) return;
    setBusy(true);
    setError('');
    try {
      await drafts?.flushAll();
      if (drafts?.hasPending()) {
        setError(
          t(
            'Some edits have not saved to this Mac. Save them before restarting.',
          ),
        );
        return;
      }
      await desktop.restartForUpdate();
    } catch (reason) {
      console.warn(`Could not restart ${app} for the update.`, reason);
      setError(t('Could not restart to update. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  const subline = subtitle(update);
  const shownError =
    error || (update.status === 'available' ? update.error : undefined);
  let action: { label: string; run?: () => void } | undefined;
  if (update.status === 'available')
    action = {
      label: shownError ? t('Try Again') : t('Download & Install'),
      run: () => void desktop?.downloadUpdate?.(),
    };
  else if (update.status === 'downloading' || update.status === 'restarting')
    action = { label: t('Install & Restart') };
  else if (update.status === 'ready')
    action = {
      label: busy ? t('Saving edits…') : t('Install & Restart'),
      run: () => void install(),
    };
  return (
    <dialog
      ref={dialog}
      className="update-dialog"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="update-dialog-head">
        <img
          className="update-dialog-icon"
          src="/icon-192.png"
          alt=""
          width={52}
          height={52}
        />
        <div>
          <h2 id={heading}>{title(update)}</h2>
          {subline && <p className="update-dialog-sub">{subline}</p>}
        </div>
      </div>
      <ReleaseNotes notes={update.notes} />
      {update.status === 'downloading' && (
        <Progress received={update.received} total={update.total} />
      )}
      {shownError && (
        <p className="update-dialog-error" role="alert">
          {shownError}
        </p>
      )}
      <div className="update-dialog-actions">
        <button type="button" onClick={close}>
          {update.status === 'downloading' ? t('Hide') : t('Later')}
        </button>
        {action && (
          <button
            ref={primary}
            type="button"
            className="update-dialog-primary"
            disabled={!action.run || busy}
            onClick={action.run}
          >
            {action.label}
          </button>
        )}
      </div>
    </dialog>
  );
};

/** Mounted once on the Mac app's screens; shows the popup when asked. */
export const UpdateDialog = ({ drafts }: { drafts?: Drafts }) => {
  const update = useDesktopUpdate();
  const [open, setOpen] = useUpdateDialogOpen();
  if (!desktop || !open || update.status === 'idle') return null;
  return (
    <UpdatePopup update={update} drafts={drafts} close={() => setOpen(false)} />
  );
};
