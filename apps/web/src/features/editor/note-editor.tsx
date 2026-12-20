import { noteBody } from '@note/shared';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import type { Note, NoteSummary } from '../../data/repository.js';
import { type Drafts } from './drafts.js';
import { extensions } from './extensions.js';
import { LinkDialog, type LinkTarget } from './toolbar/link-dialog.js';
import { pasteMarkdown } from './markdown/markdown-paste.js';
import { selectionToText } from './markdown/markdown-serialize.js';
import { cleanClipboard } from './markdown/sanitize-paste.js';
import { DraftNoteFooter, type SaveStatus } from './footer/note-footer.js';
import {
  defaultSpelling,
  spellChecker,
  type SpellingSettings,
} from '../spelling/checker.js';
import { EditorMenu, type EditorMenuTarget } from '../spelling/editor-menu.js';
import {
  bodyJSON,
  noteChecksSpelling,
  Spelling,
} from '../spelling/extension.js';
import {
  attachmentExtension,
  type AttachmentService,
} from '../attachments/index.js';
import { t } from '../../shared/i18n/i18n.js';
import { EditorToolbar } from './toolbar/editor-toolbar.js';
import { useEditorLifecycle } from './hooks/use-editor-lifecycle.js';
import { useRemoteBody } from './hooks/use-remote-body.js';
import { useCaretBelow } from './hooks/use-caret-below.js';
import {
  SOURCE_EDIT,
  useMarkdownSource,
} from './markdown/hooks/use-markdown-source.js';
import {
  applyLink,
  linkAtSelection,
  type LinkSelection,
} from './toolbar/link-editing.js';
import { followLink, openContextMenu } from './editor-events.js';

export const NoteEditor = ({
  note,
  drafts,
  sortTasks,
  openNote,
  attachments,
  focusOnOpen,
  saveStatus = 'saved',
  syncMessage,
  backlinks,
  retry,
  scrollPositions,
  locked = false,
  menuOpen = false,
  onNoteActions,
  onLock,
  onDelete,
  spelling = defaultSpelling,
  onSpellingChange,
}: {
  note: Note;
  drafts: Drafts;
  sortTasks: boolean;
  openNote: (id: string) => void;
  attachments?: AttachmentService;
  focusOnOpen?: boolean;
  saveStatus?: SaveStatus;
  /** Why sync stopped, shown on the footer's cloud. */
  syncMessage?: string;
  backlinks?: NoteSummary[];
  retry?: () => void;
  scrollPositions?: Map<string, number>;
  locked?: boolean;
  menuOpen?: boolean;
  onNoteActions?: (anchor: HTMLButtonElement) => void;
  /** Locks the note with the lock password (the toolbar's padlock). */
  onLock?: () => void;
  /** Deletes the note, asked first (the toolbar's bin). */
  onDelete?: () => void;
  spelling?: SpellingSettings;
  onSpellingChange?: (next: SpellingSettings) => void;
}) => {
  const hasConflict = useSyncExternalStore(
    drafts.subscribe,
    () => !!drafts.get(note.id).conflict,
  );
  const sorted = useRef(sortTasks);
  sorted.current = sortTasks;
  const navigate = useRef(openNote);
  navigate.current = openNote;
  const [linkSelection, setLinkSelection] = useState<LinkSelection>();
  const linkOpen = useRef(false);
  linkOpen.current = !!linkSelection;
  const [attachmentError, setAttachmentError] = useState('');
  const [editorMenu, setEditorMenu] = useState<EditorMenuTarget>();
  const closeEditorMenu = useCallback(() => setEditorMenu(undefined), []);
  const editable = !note.deletedAt && !locked;
  const restoreScroll = useCallback(
    (element: HTMLDivElement | null) => {
      if (element) element.scrollTop = scrollPositions?.get(note.id) ?? 0;
    },
    [note.id, scrollPositions],
  );
  // The workspace keys this editor subtree by note id, not by revision.
  const [initialBody] = useState(() => {
    const pending = drafts.get(note.id).pending?.body;
    return typeof pending === 'function'
      ? noteBody.parse(pending())
      : (pending ?? note.body);
  });
  const lastEdit = useRef(-Infinity);
  const editor = useEditor({
    // Suspense can delay committing this component after its initial render.
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    enablePasteRules: false,
    extensions: [
      cleanClipboard,
      ...extensions(() => sorted.current, note.id),
      Spelling.configure({ checker: spellChecker() }),
      attachmentExtension(
        attachments
          ? {
              service: attachments,
              noteId: note.id,
              onError: (error) =>
                setAttachmentError(
                  error instanceof Error
                    ? error.message
                    : t('Attachment could not be added.'),
                ),
            }
          : undefined,
      ),
    ],
    content: initialBody,
    editable,
    editorProps: {
      attributes: {
        'aria-label': t('Note body'),
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-readonly': String(!editable),
      },
      handlePaste: pasteMarkdown,
      clipboardTextSerializer: (_slice, view) =>
        selectionToText(view.state.selection),
      handleDOMEvents: {
        contextmenu: (view, event) =>
          openContextMenu(view, event, setEditorMenu),
        click: (view, event) => followLink(view, event, navigate.current),
      },
    },
    onUpdate: ({ editor, transaction }) => {
      lastEdit.current = Date.now();
      const doc = editor.state.doc;
      drafts.edit(note.id, () => bodyJSON(doc));
      if (transaction.getMeta(SOURCE_EDIT)) return;
      const { $from, empty } = editor.state.selection;
      if (
        empty &&
        !$from.parent.type.spec.code &&
        $from.parentOffset >= 2 &&
        $from.parent.textBetween($from.parentOffset - 2, $from.parentOffset) ===
          '>>'
      ) {
        setLinkSelection({
          from: $from.pos - 2,
          to: $from.pos,
          doc: editor.state.doc,
          name: '',
          href: '',
          shortcut: true,
        });
      } else if (linkOpen.current) setLinkSelection(undefined);
    },
  });
  useEditorLifecycle({ editor, editable, focusOnOpen });
  useRemoteBody({ editor, drafts, note, lastEdit });
  const { sourceMode, sourceRef, sourceBase, toggleSource } =
    useMarkdownSource(editor);
  const richTools = editable && !sourceMode;
  useCaretBelow(editor, sourceMode);
  const noteChecked = useEditorState({
    editor,
    selector: ({ editor }) => !editor || noteChecksSpelling(editor.state.doc),
  });
  if (!editor) return null;
  const openLink = () => {
    setLinkSelection(linkAtSelection(editor));
    return true;
  };
  const dismissLink = () => {
    setLinkSelection(undefined);
    editor.commands.focus();
  };
  const insertLink = (target: LinkTarget, name: string) =>
    !!linkSelection && applyLink(editor, linkSelection, target, name);
  return (
    <div className="document-frame">
      {!note.deletedAt && (
        <EditorToolbar
          editor={editor}
          note={note}
          attachments={attachments}
          locked={locked}
          menuOpen={menuOpen}
          onNoteActions={onNoteActions}
          onLock={onLock}
          onDelete={onDelete}
          richTools={richTools}
          sourceMode={sourceMode}
          toggleSource={toggleSource}
          openLink={openLink}
          setAttachmentError={setAttachmentError}
        />
      )}
      {attachmentError && (
        <p className="notice" role="alert">
          {attachmentError}
        </p>
      )}
      {hasConflict && (
        <div className="notice" role="status">
          {t('A newer edit won. Your submitted text is in revision history.')}
        </div>
      )}
      {linkSelection && richTools && (
        <LinkDialog
          noteId={note.id}
          initialUrl={linkSelection.href}
          initialName={linkSelection.name}
          onApply={insertLink}
          onDismiss={dismissLink}
          onRemove={
            linkSelection.href
              ? () => {
                  if (
                    !editor.isEditable ||
                    editor.state.doc !== linkSelection.doc
                  )
                    return false;
                  const { state, view } = editor;
                  const link = state.schema.marks.link;
                  if (!link) return false;
                  view.dispatch(
                    state.tr.removeMark(
                      linkSelection.from,
                      linkSelection.to,
                      link,
                    ),
                  );
                  return true;
                }
              : undefined
          }
        />
      )}
      <div
        className="editor-scroll"
        ref={restoreScroll}
        onScroll={(event) =>
          scrollPositions?.set(note.id, event.currentTarget.scrollTop)
        }
      >
        {spelling.enabled && !noteChecked && !sourceMode && (
          <p className="spelling-note-off" role="status">
            Spell check is off for this note.{' '}
            {editable && (
              <button
                type="button"
                onClick={() =>
                  editor.view.dispatch(
                    editor.state.tr.setDocAttribute('spellcheck', true),
                  )
                }
              >
                {t('Check This Note')}
              </button>
            )}
          </p>
        )}
        {sourceMode && (
          <textarea
            ref={sourceRef}
            className="markdown-source"
            aria-label={t('Markdown source')}
            defaultValue={sourceBase.current}
            readOnly={!editable}
            spellCheck={false}
            autoFocus
          />
        )}
        <EditorContent
          editor={editor}
          className="editor-content"
          hidden={sourceMode}
        />
      </div>
      {editorMenu && (
        <EditorMenu
          editor={editor}
          target={editorMenu}
          spelling={spelling}
          onLink={openLink}
          onSpellingChange={(next) => {
            spellChecker().configure(next);
            onSpellingChange?.(next);
          }}
          close={closeEditorMenu}
        />
      )}
      <DraftNoteFooter
        note={note}
        drafts={drafts}
        status={saveStatus}
        statusDetail={syncMessage}
        backlinks={backlinks}
        openNote={openNote}
        retry={retry ?? (() => void drafts.flush(note.id))}
      />
    </div>
  );
};
