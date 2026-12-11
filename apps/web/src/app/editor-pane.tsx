import type { ComponentProps, RefObject } from 'react';
import type { Note } from '../data/repository.js';
import type { Drafts } from '../features/editor/drafts.js';
import {
  DropOverlay,
  attachDroppedFiles,
} from '../features/attachments/drop-overlay.js';
import type { NoteMenuTarget } from '../features/notes/note-menu.js';
import { t } from '../shared/i18n/i18n.js';
import { EditorContent } from './editor-content.js';
import { NoteEditor } from './lazy-views.js';

type EditorProps = ComponentProps<typeof NoteEditor>;

/**
 * The editor pane: the open note, list, Attachments or the picked notes'
 * panel. Files dropped on it are attached to the open note, or a new one.
 */
export const EditorPane = ({
  paneRef,
  content,
  editor,
  focusNote,
  lockedNotes,
  menu,
  setMenu,
  noteMenu,
  newNote,
  report,
}: {
  paneRef: RefObject<HTMLElement | null>;
  content: Omit<ComponentProps<typeof EditorContent>, 'renderEditor'>;
  /** What every note's editor shares. */
  editor: Omit<
    EditorProps,
    'note' | 'drafts' | 'focusOnOpen' | 'locked' | 'menuOpen' | 'onNoteActions'
  >;
  /** A new note to put the cursor in. */
  focusNote?: string;
  /** Read only on this device. */
  lockedNotes: ReadonlySet<string>;
  menu?: NoteMenuTarget;
  setMenu: (target?: NoteMenuTarget) => void;
  /** A note still being saved has no menu yet. */
  noteMenu: boolean;
  newNote: () => void;
  report: (message: string) => void;
}) => {
  const renderEditor = (note: Note, drafts: Drafts) => (
    <NoteEditor
      {...editor}
      note={note}
      drafts={drafts}
      focusOnOpen={focusNote === note.id}
      locked={lockedNotes.has(note.id)}
      menuOpen={menu?.id === note.id && menu.source === 'editor'}
      onNoteActions={
        noteMenu
          ? (anchor) =>
              setMenu(
                menu?.anchor === anchor
                  ? undefined
                  : { id: note.id, anchor, source: 'editor' },
              )
          : undefined
      }
    />
  );
  const { note } = content;
  return (
    <main ref={paneRef} className="pane editor-pane" aria-label="Editor">
      <EditorContent {...content} renderEditor={renderEditor} />
      <DropOverlay
        title={note ? note.title || t('Untitled note') : undefined}
        onFiles={(files) =>
          attachDroppedFiles(files, { noteOpen: !!note, newNote, report })
        }
      />
    </main>
  );
};
