import { useEffect, useRef, useState } from 'react';
import type { DesktopUpdate } from '../../../desktop/src/shared/contract.js';
import { desktop } from './desktop.js';
import type { Drafts } from '../features/editor/drafts.js';
import { t } from '../shared/i18n/i18n.js';

export const DesktopUpdateBanner = ({ drafts }: { drafts?: Drafts }) => {
  const [update, setUpdate] = useState<DesktopUpdate>({ status: 'idle' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    let received = false;
    const unsubscribe = desktop.onUpdate((next) => {
      received = true;
      setUpdate(next);
    });
    void desktop.updateStatus().then(
      (next) => {
        if (active && !received) setUpdate(next);
      },
      (error: unknown) =>
        console.warn('Could not read desktop update status.', error),
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  if (!desktop || update.status === 'idle') return null;
  const restart = desktop.restartForUpdate;
  const apply = async () => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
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
      await restart();
    } catch (error) {
      console.warn(
        t('Could not restart {app} for the update.', {
          app: branding.APP_NAME,
        }),
        error,
      );
      setError(t('Could not restart to update. Try again.'));
    } finally {
      setSaving(false);
      busy.current = false;
    }
  };
  const message = () => {
    if (update.status === 'failed')
      return t(
        'Could not install the update. Quit and reopen {app} to try again.',
        { app: branding.APP_NAME },
      );
    if (update.status === 'restarting')
      return t('Installing the update and restarting…');
    if (update.status === 'downloading')
      return t('Downloading {app} {version}…', {
        app: branding.APP_NAME,
        version: update.version,
      });
    return t('{app} {version} is ready to install.', {
      app: branding.APP_NAME,
      version: update.version,
    });
  };
  return (
    <aside className="desktop-update" aria-label={t('App update')}>
      <span role="status">{message()}</span>
      {update.status === 'ready' && (
        <button type="button" disabled={saving} onClick={() => void apply()}>
          {saving ? t('Saving edits…') : t('Install & Restart')}
        </button>
      )}
      {error && update.status === 'ready' && <span role="alert">{error}</span>}
    </aside>
  );
};
import branding from '../../../desktop/src/shared/branding.json' with { type: 'json' };
