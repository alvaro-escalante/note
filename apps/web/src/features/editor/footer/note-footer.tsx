import { Cloud, CloudOff, TriangleAlert } from 'lucide-react';
import {
  useId,
  useRef,
  useSyncExternalStore,
  type ComponentProps,
} from 'react';
import { UploadIndicator } from '../../attachments/upload-indicator.js';
import type { Note, NoteSummary } from '../../../data/repository.js';
import type { Draft, Drafts } from '../drafts.js';
import { locale, t } from '../../../shared/i18n/i18n.js';

const date = new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const time = new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-GB', {
  hour: '2-digit',
  minute: '2-digit',
});
const compact = import.meta.env.MODE === 'mobile';

// The Android app's shorter stamp, local time: "Edited 01/12/26 @20:25".
const pad = (value: number) => String(value).padStart(2, '0');
export const editedLabel = (when: Date) =>
  t('Edited {date} @{time}', {
    date: `${pad(when.getDate())}/${pad(when.getMonth() + 1)}/${pad(
      when.getFullYear() % 100,
    )}`,
    time: `${pad(when.getHours())}:${pad(when.getMinutes())}`,
  });

export type SaveStatus = 'saved' | 'local' | 'offline' | 'saving' | 'error';
const states = {
  saved: [null, ''],
  local: [Cloud, t('Sync pending')],
  offline: [CloudOff, 'Offline'],
  saving: [Cloud, 'Syncing'],
  error: [CloudOff, t('Sync paused')],
} as const;

export const DraftNoteFooter = ({
  drafts,
  ...props
}: Omit<ComponentProps<typeof NoteFooter>, 'draft'> & { drafts: Drafts }) => {
  const error = useSyncExternalStore(drafts.subscribe, () => {
    const draft = drafts.get(props.note.id);
    return draft.status === 'error'
      ? (draft.error ?? t('Save failed'))
      : undefined;
  });
  return (
    <NoteFooter
      {...props}
      draft={error ? { status: 'error', error } : { status: 'saved' }}
    />
  );
};

export const NoteFooter = ({
  note,
  draft,
  status,
  statusDetail,
  backlinks = [],
  openNote,
  retry,
}: {
  note: Note;
  draft: Draft;
  status: SaveStatus;
  statusDetail?: string;
  backlinks?: NoteSummary[];
  openNote: (id: string) => void;
  retry: () => void;
}) => {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [Icon, label] =
    draft.status === 'error'
      ? ([TriangleAlert, t('Could not save on this device')] as const)
      : states[status];
  const edited = new Date(note.editedAt);
  // A stalled sync is only a small cloud here; clicking it retries.
  const syncFailed = status === 'error' && draft.status !== 'error';
  const detail = statusDetail ? `: ${statusDetail}` : '';
  const syncTitle = `${t('Sync paused')}${detail}. ${t('Click to retry.')}`;
  return (
    <footer className="editor-footer">
      <span className="editor-footer-status">
        {syncFailed ? (
          <button
            type="button"
            className="editor-footer-sync"
            title={syncTitle}
            aria-label={syncTitle}
            onClick={retry}
          >
            <CloudOff aria-hidden="true" />
          </button>
        ) : (
          <span
            role="status"
            title={draft.error ?? (label || undefined)}
            aria-label={note.deletedAt ? undefined : label || undefined}
          >
            {Icon && <Icon aria-hidden="true" />}
            {note.deletedAt
              ? t('Recently deleted')
              : draft.status === 'error'
                ? label
                : ''}
          </span>
        )}
        {draft.status === 'error' && (
          <button type="button" onClick={retry}>
            {t('Retry')}
          </button>
        )}
      </span>
      {backlinks.length > 0 && (
        <>
          <button
            type="button"
            popoverTarget={id}
            onClick={(event) => {
              const { left, top } = event.currentTarget.getBoundingClientRect();
              panel.current?.style.setProperty('--backlinks-left', `${left}px`);
              panel.current?.style.setProperty(
                '--backlinks-bottom',
                `${window.innerHeight - top}px`,
              );
            }}
          >
            Backlinks {backlinks.length}
          </button>
          <div
            id={id}
            ref={panel}
            popover="auto"
            role="group"
            aria-label="Backlinks"
            className="backlinks-popover"
          >
            <ul>
              {backlinks.map((link) => (
                <li key={link.id}>
                  <button
                    type="button"
                    onClick={() => {
                      panel.current?.hidePopover?.();
                      openNote(link.id);
                    }}
                  >
                    {link.title || t('Untitled note')}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      <UploadIndicator />
      <time dateTime={note.editedAt}>
        {compact
          ? editedLabel(edited)
          : t('Edited {date} at {time}', {
              date: date.format(edited),
              time: time.format(edited),
            })}
      </time>
    </footer>
  );
};
