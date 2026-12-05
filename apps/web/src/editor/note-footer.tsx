import { Cloud, CloudOff, TriangleAlert } from 'lucide-react';
import {
  useId,
  useRef,
  useSyncExternalStore,
  type ComponentProps,
} from 'react';
import { UploadIndicator } from '../attachments/upload-indicator.js';
import type { Note, NoteSummary } from '../data/repository.js';
import type { Draft, Drafts } from './drafts.js';

const date = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const time = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
});
const compact = import.meta.env.MODE === 'mobile';

// The Android app's shorter stamp, local time: "Edited 01/12/26 @20:25".
const pad = (value: number) => String(value).padStart(2, '0');
export const editedLabel = (when: Date) =>
  `Edited ${pad(when.getDate())}/${pad(when.getMonth() + 1)}/${pad(
    when.getFullYear() % 100,
  )} @${pad(when.getHours())}:${pad(when.getMinutes())}`;

export type SaveStatus = 'saved' | 'local' | 'offline' | 'saving' | 'error';
const states = {
  saved: [null, ''],
  local: [Cloud, 'Sync pending'],
  offline: [CloudOff, 'Offline'],
  saving: [Cloud, 'Syncing'],
  error: [CloudOff, 'Sync paused'],
} as const;

export function DraftNoteFooter({
  drafts,
  ...props
}: Omit<ComponentProps<typeof NoteFooter>, 'draft'> & { drafts: Drafts }) {
  const error = useSyncExternalStore(drafts.subscribe, () => {
    const draft = drafts.get(props.note.id);
    return draft.status === 'error'
      ? (draft.error ?? 'Save failed')
      : undefined;
  });
  return (
    <NoteFooter
      {...props}
      draft={error ? { status: 'error', error } : { status: 'saved' }}
    />
  );
}

export function NoteFooter({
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
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [Icon, label] =
    draft.status === 'error'
      ? ([TriangleAlert, 'Could not save on this device'] as const)
      : states[status];
  const edited = new Date(note.editedAt);
  // A stalled sync is only a small cloud here; clicking it retries.
  const syncFailed = status === 'error' && draft.status !== 'error';
  const syncTitle = `Sync paused${statusDetail ? `: ${statusDetail}` : ''}. Click to retry.`;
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
              ? 'Recently deleted'
              : draft.status === 'error'
                ? label
                : ''}
          </span>
        )}
        {draft.status === 'error' && (
          <button type="button" onClick={retry}>
            Retry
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
                    {link.title || 'Untitled note'}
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
          : `Edited ${date.format(edited)} at ${time.format(edited)}`}
      </time>
    </footer>
  );
}
