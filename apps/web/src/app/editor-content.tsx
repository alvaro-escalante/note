import { Suspense, type ComponentProps, type ReactNode } from 'react';
import type { Note } from '../data/repository.js';
import type { Drafts } from '../features/editor/drafts.js';
import { isLockedBody } from '../features/lock/crypto.js';
import { LockedNote } from '../features/lock/locked-note.js';
import { t } from '../shared/i18n/i18n.js';
import { errorText } from '../shared/errors.js';
import { AttachmentsView, ListView } from './lazy-views.js';
import { EditorSkeleton } from './note-skeleton.js';

/**
 * What the editor pane shows: the selection panel, a list, Attachments, the
 * open note (locked or not) or why there is none.
 */
export const EditorContent = ({
  panel,
  list,
  attachments,
  invalidLink,
  error,
  note,
  loading,
  lock,
  drafts,
  renderEditor,
}: {
  /** Several notes picked (computers): acts on all of them. */
  panel?: ReactNode;
  list?: ComponentProps<typeof ListView>;
  attachments?: ComponentProps<typeof AttachmentsView>;
  invalidLink: boolean;
  /** The open note could not be read. */
  error?: unknown;
  note?: Note;
  /** A note is being opened. */
  loading: boolean;
  /** For a locked note; a new `key` locks it again. */
  lock: Omit<ComponentProps<typeof LockedNote>, 'note' | 'children'> & {
    key: string;
  };
  drafts: Drafts;
  renderEditor: (note: Note, drafts: Drafts) => ReactNode;
}) => {
  if (panel) return panel;
  if (list)
    return (
      <Suspense fallback={<EditorSkeleton />}>
        <ListView key={list.id} {...list} />
      </Suspense>
    );
  if (attachments)
    return (
      <Suspense fallback={<EditorSkeleton />}>
        <AttachmentsView {...attachments} />
      </Suspense>
    );
  if (invalidLink) return <p role="alert">{t('Invalid note link.')}</p>;
  if (error && !note) return <p role="alert">{errorText(error)}</p>;
  if (!note)
    return loading ? (
      <EditorSkeleton />
    ) : (
      <p className="empty-editor">{t('Select or create a note.')}</p>
    );
  const { key, ...locked } = lock;
  return (
    <article key={note.id}>
      <Suspense fallback={<EditorSkeleton />}>
        {isLockedBody(note.body) ? (
          <LockedNote key={key} note={note} {...locked}>
            {renderEditor}
          </LockedNote>
        ) : (
          renderEditor(note, drafts)
        )}
      </Suspense>
    </article>
  );
};
