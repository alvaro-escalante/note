import { useEffect, useRef, useState } from 'react';
import type { DesktopUpdate } from '../../desktop/src/contract.js';
import { desktop } from './desktop.js';
import type { Drafts } from './editor/drafts.js';

export function DesktopUpdateBanner({ drafts }: { drafts?: Drafts }) {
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
          'Some edits have not saved to this Mac. Save them before restarting.',
        );
        return;
      }
      await restart();
    } catch (error) {
      console.warn(
        `Could not restart ${branding.APP_NAME} for the update.`,
        error,
      );
      setError('Could not restart to update. Try again.');
    } finally {
      setSaving(false);
      busy.current = false;
    }
  };
  return (
    <aside className="desktop-update" aria-label="App update">
      <span role="status">
        {update.status === 'failed'
          ? `Could not install the update. Quit and reopen ${branding.APP_NAME} to try again.`
          : update.status === 'restarting'
            ? 'Installing the update and restarting…'
            : `${branding.APP_NAME} ${update.version} is ready to install.`}
      </span>
      {update.status === 'ready' && (
        <button type="button" disabled={saving} onClick={() => void apply()}>
          {saving ? 'Saving edits…' : 'Restart to update'}
        </button>
      )}
      {error && update.status === 'ready' && <span role="alert">{error}</span>}
    </aside>
  );
}
import branding from '../../desktop/src/branding.json' with { type: 'json' };
