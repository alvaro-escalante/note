import {
  Check,
  CloudOff,
  HardDrive,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react';
import { useId, useRef } from 'react';
import type { Note, NoteSummary } from '../data/repository.js';
import type { Draft } from './drafts.js';

const date = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const time = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
});

export type SaveStatus = 'saved' | 'local' | 'offline' | 'saving' | 'error';
const states = {
  saved: [Check, 'Saved'],
  local: [HardDrive, 'Saved locally'],
  offline: [CloudOff, 'Offline'],
  saving: [LoaderCircle, 'Saving...'],
  error: [TriangleAlert, 'Error'],
} as const;

export function NoteFooter({
  note,
  draft,
  status,
  backlinks = [],
  openNote,
  retry,
}: {
  note: Note;
  draft: Draft;
  status: SaveStatus;
  backlinks?: NoteSummary[];
  openNote: (id: string) => void;
  retry: () => void;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [Icon, label] =
    draft.status === 'error' ? states.error : states[status];
  const edited = new Date(note.editedAt);
  const failed = draft.status === 'error' || status === 'error';
  return (
    <footer className="editor-footer">
      <span className="editor-footer-status">
        <span role="status" title={draft.error}>
          <Icon aria-hidden="true" />
          {note.deletedAt
            ? 'Recently deleted'
            : draft.status === 'pending' && status !== 'saving'
              ? 'Unsaved'
              : label}
        </span>
        {failed && (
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
      <time dateTime={note.editedAt}>
        Edited {date.format(edited)} at {time.format(edited)}
      </time>
    </footer>
  );
}
