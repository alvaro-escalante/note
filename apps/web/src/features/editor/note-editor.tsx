import { noteBody } from '@note/shared';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { NodeSelection, Selection } from '@tiptap/pm/state';
import {
  Bold,
  Check,
  Italic,
  Strikethrough,
  Underline,
  Code,
  CodeXml,
  Columns3,
  Minus,
  Pencil,
  Rows3,
  Trash2,
} from 'lucide-react';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { ToolbarPopover } from '../../app/toolbar.js';
import { MoreButton } from '../../shared/menu/menu.js';
import {
  AddLinkIcon,
  ChecklistIcon,
  CodeBlockIcon,
  MarkdownIcon,
  PdfIcon,
} from './toolbar/toolbar-icons.js';
import {
  downloadMarkdown,
  downloadPdf,
  exportFileName,
} from './markdown/export-note.js';
import { trackDownload } from '../downloads/toast.js';
import { desktop } from '../../platform/desktop.js';
import type { Note, NoteSummary } from '../../data/repository.js';
import { type Drafts } from './drafts.js';
import { extensions } from './extensions.js';
import {
  formatCommands,
  formatShortcuts,
  formatState,
  shortcutLabel,
  textStyles,
} from './toolbar/format-commands.js';
import { LinkDialog, type LinkTarget } from './toolbar/link-dialog.js';
import { TablePicker } from './tables/table-picker.js';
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
  AttachmentPicker,
  attachmentExtension,
  type AttachmentService,
} from '../attachments/index.js';
import { t } from '../../shared/i18n/i18n.js';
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
import {
  CopyNoteButton,
  RelockButton,
  FocusButton,
  FormatShortcut,
} from './toolbar/toolbar-buttons.js';

// The phone layout, which has no right-click menu.
const phoneLayout = () => !!window.matchMedia?.('(max-width: 760px)').matches;

const isTableNodeSelection = (selection: Selection) =>
  selection instanceof NodeSelection && selection.node.type.name === 'table';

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
  const exportNote = (run: typeof downloadPdf) => {
    if (!editor) return false;
    const pdf = run === downloadPdf;
    const fail = (error: unknown) =>
      setAttachmentError(
        error instanceof Error ? error.message : t('Could not export note.'),
      );
    // A browser prints the PDF through its own dialog: no card for that.
    if (pdf && !desktop?.printPdf) {
      void run(editor, note.title).catch(fail);
      return true;
    }
    void trackDownload(exportFileName(note.title, pdf ? 'pdf' : 'md'), () =>
      run(editor, note.title),
    ).catch(() => undefined);
    return true;
  };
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
  const formatting = useEditorState({
    editor,
    selector: ({ editor }) => {
      if (!editor) return null;
      return {
        ...formatState(editor),
        canRemoveTable:
          isTableNodeSelection(editor.state.selection) ||
          editor.can().deleteTable(),
      };
    },
  });
  const noteChecked = useEditorState({
    editor,
    selector: ({ editor }) => !editor || noteChecksSpelling(editor.state.doc),
  });
  if (!editor) return null;
  // Keep keyboard focus in the format popover while choosing items there.
  const focusChain = () =>
    document.activeElement?.closest('.toolbar-popover')
      ? editor.chain()
      : editor.chain().focus();
  const format = formatCommands(editor, focusChain);
  const { blockChain } = format;
  const setParagraphStyle = format.monostyled;
  const removeTable = () => {
    const chain = editor.chain().focus();
    return isTableNodeSelection(editor.state.selection)
      ? chain.deleteSelection().run()
      : chain.deleteTable().run();
  };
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
  const command = (
    label: string,
    run: () => boolean,
    icon?: React.ReactNode,
  ) => (
    <button
      type="button"
      key={label}
      className={icon ? 'toolbar-icon' : undefined}
      title={icon ? label : undefined}
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      {icon ?? label}
    </button>
  );
  const formatItem = (
    label: string,
    pressed: boolean | undefined,
    run: () => boolean,
    icon?: React.ReactNode,
    shortcut?: string,
  ) => (
    <button
      type="button"
      key={label}
      aria-label={label}
      title={
        icon
          ? shortcut
            ? `${label} (${shortcutLabel(shortcut)})`
            : label
          : undefined
      }
      aria-pressed={!!pressed}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      {icon ?? label}
    </button>
  );
  const blockItem = (
    label: string,
    marker: React.ReactNode,
    pressed: boolean | undefined,
    run: () => boolean,
    shortcut?: string,
  ) => (
    <button
      type="button"
      key={label}
      aria-label={label}
      aria-pressed={!!pressed}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      {pressed && <Check aria-hidden="true" />}
      <span>
        <span className="format-marker" aria-hidden="true">
          {marker}
        </span>
        {label}
      </span>
      {shortcut && <FormatShortcut binding={shortcut} />}
    </button>
  );
  // A table command closes the format popover: the table it changes is
  // under the popover on small screens.
  const tableItem = (
    label: string,
    marker: React.ReactNode,
    run: () => boolean,
  ) => (
    <button
      type="button"
      key={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover?.();
        run();
      }}
    >
      <span>
        <span className="format-marker" aria-hidden="true">
          {marker}
        </span>
        {label}
      </span>
    </button>
  );
  const toolbar = !note.deletedAt && (
    <div
      className="editor-toolbar"
      role="group"
      aria-label={t('Note editing tools')}
    >
      {richTools && (
        <>
          <div className="toolbar-group" role="group" aria-label="Formatting">
            <ToolbarPopover
              label={t('Text formatting')}
              icon={
                <span className="toolbar-aa" aria-hidden="true">
                  Aɑ
                </span>
              }
              persistent
              onDismiss={() => editor.view.focus()}
            >
              <div
                className="format-marks"
                role="group"
                aria-label={t('Text marks')}
              >
                {formatItem(
                  t('Bold'),
                  formatting?.active.bold,
                  () => focusChain().toggleBold().run(),
                  <Bold aria-hidden="true" />,
                  formatShortcuts.bold,
                )}
                {formatItem(
                  t('Italic'),
                  formatting?.active.italic,
                  () => focusChain().toggleItalic().run(),
                  <Italic aria-hidden="true" />,
                  formatShortcuts.italic,
                )}
                {formatItem(
                  t('Underline'),
                  formatting?.active.underline,
                  () => focusChain().toggleUnderline().run(),
                  <Underline aria-hidden="true" />,
                  formatShortcuts.underline,
                )}
                {formatItem(
                  t('Strikethrough'),
                  formatting?.active.strike,
                  () => focusChain().toggleStrike().run(),
                  <Strikethrough aria-hidden="true" />,
                  formatShortcuts.strike,
                )}
              </div>
              <div
                className="format-styles"
                role="group"
                aria-label={t('Text style')}
              >
                {textStyles.map(([label, level]) => (
                  <button
                    type="button"
                    key={label}
                    aria-pressed={formatting?.style === label}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      if (level) blockChain().setHeading({ level }).run();
                      else setParagraphStyle(false);
                    }}
                  >
                    {formatting?.style === label && (
                      <Check aria-hidden="true" />
                    )}
                    <span>{t(label)}</span>
                    <FormatShortcut binding={formatShortcuts[label]} />
                  </button>
                ))}
                <button
                  type="button"
                  className="format-rule"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() =>
                    editor.chain().focus().setHorizontalRule().run()
                  }
                >
                  <span>{t('Rule')}</span>
                </button>
              </div>
              <div className="format-lists" role="group" aria-label="Lists">
                {blockItem(
                  t('Bulleted List'),
                  '•',
                  formatting?.active.bulletList,
                  () =>
                    blockChain()
                      .toggleBulletList()
                      .updateAttributes('bulletList', { dashed: false })
                      .run(),
                  formatShortcuts.bulletList,
                )}
                {blockItem(
                  t('Dashed List'),
                  '–',
                  formatting?.active.dashedList,
                  () =>
                    blockChain()
                      .toggleBulletList()
                      .updateAttributes('bulletList', { dashed: true })
                      .run(),
                )}
                {blockItem(
                  t('Numbered List'),
                  '1.',
                  formatting?.active.orderedList,
                  () => blockChain().toggleOrderedList().run(),
                  formatShortcuts.orderedList,
                )}
              </div>
              <div
                className="format-lists format-quote"
                role="group"
                aria-label="Quote"
              >
                {blockItem(
                  t('Block Quote'),
                  <span className="format-quote-bar" />,
                  formatting?.active.blockquote,
                  () => blockChain().toggleBlockquote().run(),
                  formatShortcuts.blockquote,
                )}
              </div>
              {/* A new table's size is picked here. A table's rows and
                  columns are in its right-click menu; a phone has none, so
                  they show here inside a table on a phone. */}
              {(!formatting?.canRemoveTable || phoneLayout()) && (
                <div
                  className="format-lists format-table"
                  role="group"
                  aria-label={t('Table')}
                >
                  {formatting?.canRemoveTable ? (
                    <>
                      {tableItem(
                        t('Add row above'),
                        <Rows3 aria-hidden="true" />,
                        () => editor.chain().focus().addRowBefore().run(),
                      )}
                      {tableItem(
                        t('Add row below'),
                        <Rows3 aria-hidden="true" />,
                        () => editor.chain().focus().addRowAfter().run(),
                      )}
                      {tableItem(
                        t('Add column left'),
                        <Columns3 aria-hidden="true" />,
                        () => editor.chain().focus().addColumnBefore().run(),
                      )}
                      {tableItem(
                        t('Add column right'),
                        <Columns3 aria-hidden="true" />,
                        () => editor.chain().focus().addColumnAfter().run(),
                      )}
                      {tableItem(
                        t('Remove row'),
                        <Minus aria-hidden="true" />,
                        () => editor.chain().focus().deleteRow().run(),
                      )}
                      {tableItem(
                        t('Remove column'),
                        <Minus aria-hidden="true" />,
                        () => editor.chain().focus().deleteColumn().run(),
                      )}
                      {tableItem(
                        t('Remove table'),
                        <Trash2 aria-hidden="true" />,
                        removeTable,
                      )}
                    </>
                  ) : (
                    <TablePicker
                      insert={({ rows, cols }) =>
                        editor
                          .chain()
                          .focus()
                          .insertTable({ rows, cols, withHeaderRow: true })
                          .run()
                      }
                    />
                  )}
                </div>
              )}
            </ToolbarPopover>
            {command(
              t('Checklist'),
              () => {
                editor.commands.isolateLines();
                return editor.chain().focus().toggleTaskList().run();
              },
              <ChecklistIcon />,
            )}
          </div>
          <div
            className="toolbar-group"
            role="group"
            aria-label={t('Links and attachments')}
          >
            {command(t('Add Link'), openLink, <AddLinkIcon />)}
            {attachments && <AttachmentPicker editor={editor} />}
          </div>
          <div className="toolbar-group" role="group" aria-label="Code">
            {command(
              t('Monostyled paragraph'),
              () => setParagraphStyle(!formatting?.monostyled),
              <Code aria-hidden="true" />,
            )}
            {command(
              t('Inline code'),
              format.code,
              <CodeXml aria-hidden="true" />,
            )}
            {command(t('Code block'), format.codeBlock, <CodeBlockIcon />)}
          </div>
          <div
            className="toolbar-group"
            role="group"
            aria-label={t('Download')}
          >
            {command(
              t('Download as PDF'),
              () => exportNote(downloadPdf),
              <PdfIcon />,
            )}
            {command(
              t('Download as Markdown'),
              () => exportNote(downloadMarkdown),
              <MarkdownIcon />,
            )}
          </div>
          <RelockButton noteId={note.id} />
          <div className="toolbar-group" role="group" aria-label="View">
            <FocusButton />
          </div>
        </>
      )}
      {sourceMode ? (
        // Markdown editing: a small header in the toolbar row, which keeps
        // its height, so the note text does not move when toggling.
        <div
          className="markdown-header"
          role="group"
          aria-label={t('Markdown editor')}
        >
          <span className="markdown-header-title">{t('Markdown editor')}</span>
          <button
            type="button"
            className="markdown-back"
            onClick={toggleSource}
          >
            {t('Back to note')}
          </button>
        </div>
      ) : (
        <>
          {locked && (
            <span className="note-lock-label">
              {t('Read only on this device')}
            </span>
          )}
          <CopyNoteButton editor={editor} />
          {!locked && (
            <button
              type="button"
              className="toolbar-icon note-view-toggle"
              aria-label={t('Edit Markdown')}
              title={t('Edit Markdown')}
              aria-pressed={false}
              onClick={toggleSource}
            >
              <Pencil aria-hidden="true" />
            </button>
          )}
        </>
      )}
      {onNoteActions && (
        <MoreButton
          className="editor-note-actions"
          aria-label={t('Note actions')}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          onClick={(event) => onNoteActions(event.currentTarget)}
        />
      )}
    </div>
  );
  return (
    <div className="document-frame">
      {toolbar}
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
