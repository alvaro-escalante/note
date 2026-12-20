import { ChevronRight } from 'lucide-react';
import branding from '../../../../desktop/src/shared/branding.json' with { type: 'json' };
import { desktop } from '../../platform/desktop.js';
import { t } from '../../shared/i18n/i18n.js';
import { useMacSettings } from './mac-settings-context.js';

/** Settings > Updates, Mac app only; shown under What's new. */
export const MacUpdatesSection = () => {
  const mac = useMacSettings();
  if (!mac || !desktop?.chooseDownloadFolder) return null;
  const { settings, save } = mac;
  const autoUpdate = settings?.autoUpdate ?? false;
  return (
    <section className="spelling-section download-settings">
      <h3>{t('Updates')}</h3>
      <div className="spelling-group">
        <label className="spelling-row">
          <span>{t('Ask me first')}</span>
          <input
            type="radio"
            name="update-mode"
            checked={!autoUpdate}
            disabled={!settings}
            onChange={() => void save({ autoUpdate: false })}
          />
        </label>
        <label className="spelling-row">
          <span>{t('Install updates automatically')}</span>
          <input
            type="radio"
            name="update-mode"
            checked={autoUpdate}
            disabled={!settings}
            onChange={() => void save({ autoUpdate: true })}
          />
        </label>
        {desktop.checkForUpdates && (
          <button
            type="button"
            className="spelling-row settings-link"
            onClick={() => void desktop!.checkForUpdates!()}
          >
            <span>{t('Check for Updates…')}</span>
            <ChevronRight aria-hidden="true" />
          </button>
        )}
      </div>
      <p className="spelling-hint">
        {t(
          'Ask me first shows a notification when a new version is out. Automatically downloads it in the background and installs it the next time you quit {app}.',
          { app: branding.APP_NAME },
        )}
      </p>
    </section>
  );
};
