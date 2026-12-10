import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import branding from '../../../../desktop/src/shared/branding.json' with { type: 'json' };
import { locale, t } from '../../shared/i18n/i18n.js';
import notes from './releases.md?raw';
import notesEs from './releases.es.md?raw';
import { localized, markSeen, parseReleases } from './releases.js';

/** Newest first, in the app's language; loaded with this chunk, never at
 * startup. */
export const releases = localized(
  parseReleases(notes),
  locale === 'es' ? parseReleases(notesEs) : [],
);
export const latestVersion = releases[0]?.version;

const dates = new Intl.DateTimeFormat(locale === 'es' ? 'es' : 'en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const formatDate = (date: string) => {
  const time = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(time) ? date : dates.format(time);
};

// Decorative sparkles in the header, as [left %, top %, size rem, glyph].
const sparkles: [number, number, number, string][] = [
  [6, 30, 1.15, '✻'],
  [17, 14, 0.85, '+'],
  [27, 22, 0.9, '✻'],
  [23, 62, 0.3, '•'],
  [73, 18, 0.85, '+'],
  [78, 50, 0.95, '✻'],
  [88, 62, 1, '✻'],
  [84, 26, 0.3, '•'],
  [93, 36, 0.3, '•'],
];

/**
 * What's new: the release notes, newest first. The arrows (and the Left and
 * Right keys) page to older and newer releases. Closing marks the newest
 * release as seen on this device.
 */
export const WhatsNewDialog = ({ close }: { close: () => void }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [index, setIndex] = useState(0);
  const release = releases[index];
  const done = () => {
    if (latestVersion) markSeen(latestVersion);
    close();
  };
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement;
    if (typeof element.showModal === 'function') element.showModal();
    else element.setAttribute('open', '');
    element.focus();
    return () => {
      if (element.open && typeof element.close === 'function') element.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  const page = (step: number) =>
    setIndex((current) =>
      Math.min(Math.max(current + step, 0), releases.length - 1),
    );
  return (
    <dialog
      ref={dialog}
      className="whats-new"
      aria-labelledby={heading}
      tabIndex={-1}
      onCancel={(event) => {
        event.preventDefault();
        done();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          done();
        } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault();
          page(event.key === 'ArrowRight' ? 1 : -1);
        }
      }}
      // A click on the backdrop lands on the dialog itself.
      onClick={(event) => {
        if (event.target === event.currentTarget) done();
      }}
    >
      <div className="whats-new-panel">
        <header className="whats-new-hero">
          <div className="whats-new-sparkles" aria-hidden="true">
            {sparkles.map(([left, top, size, glyph], i) => (
              <span
                key={i}
                style={{
                  left: `${left}%`,
                  top: `${top}%`,
                  fontSize: `${size}rem`,
                  animationDelay: `${(i % 4) * 0.7}s`,
                }}
              >
                {glyph}
              </span>
            ))}
          </div>
          <button
            type="button"
            className="whats-new-close"
            aria-label={t('Close')}
            onClick={done}
          >
            <X aria-hidden="true" />
          </button>
          <p className="whats-new-brand">
            <img
              className="whats-new-icon"
              src="/icon-192.png"
              alt=""
              width={56}
              height={56}
            />
            {branding.APP_NAME}
          </p>
          <h2 id={heading}>{t("What's new")}</h2>
          {release && (
            <p className="whats-new-meta">
              <span className="whats-new-version">Note {release.version}</span>
              <time dateTime={release.date}>{formatDate(release.date)}</time>
            </p>
          )}
        </header>
        <div className="whats-new-body">
          <button
            type="button"
            className="whats-new-page"
            aria-label={t('Newer release')}
            disabled={index === 0}
            onClick={() => page(-1)}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <section aria-live="polite">
            {release ? (
              <>
                {release.headline && <h3>{release.headline}</h3>}
                <ul>
                  {release.changes.map((change, i) => (
                    <li key={i}>{change}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p>{t('No release notes yet.')}</p>
            )}
          </section>
          <button
            type="button"
            className="whats-new-page"
            aria-label={t('Older release')}
            disabled={index >= releases.length - 1}
            onClick={() => page(1)}
          >
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      </div>
    </dialog>
  );
};
