import { useEditorState } from '@tiptap/react';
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
import { ToolbarPopover } from '../../../app/toolbar.js';
import { MoreButton } from '../../../shared/menu/menu.js';
import {
  AddLinkIcon,
  ChecklistIcon,
  CodeBlockIcon,
  MarkdownIcon,
  PdfIcon,
} from './toolbar-icons.js';
import { downloadMarkdown, downloadPdf } from '../markdown/export-note.js';
import type { Note } from '../../../data/repository.js';
import {
  formatCommands,
  formatShortcuts,
  formatState,
  textStyles,
} from './format-commands.js';
import { TablePicker } from '../tables/table-picker.js';
import {
  AttachmentPicker,
  type AttachmentService,
} from '../../attachments/index.js';
import { t } from '../../../shared/i18n/i18n.js';
import { blockItem, command, formatItem, tableItem } from './toolbar-items.js';
import { exportNote } from '../markdown/export-download.js';
import {
  CopyNoteButton,
  RelockButton,
  FocusButton,
  FormatShortcut,
} from './toolbar-buttons.js';
import type { Editor } from '@tiptap/react';

// The phone layout, which has no right-click menu.
const phoneLayout = () => !!window.matchMedia?.('(max-width: 760px)').matches;

const isTableNodeSelection = (selection: Selection) =>
  selection instanceof NodeSelection && selection.node.type.name === 'table';

/**
 * The editor's toolbar: the Aa format popover, checklist, tables, links,
 * attachments, code, downloads, the Markdown view and the note's menu.
 */
export const EditorToolbar = ({
  editor,
  note,
  attachments,
  locked,
  menuOpen,
  onNoteActions,
  richTools,
  sourceMode,
  toggleSource,
  openLink,
  setAttachmentError,
}: {
  editor: Editor;
  note: Note;
  attachments?: AttachmentService;
  locked: boolean;
  menuOpen: boolean;
  onNoteActions?: (anchor: HTMLButtonElement) => void;
  /** Formatting tools: editable, and not in the Markdown view. */
  richTools: boolean;
  sourceMode: boolean;
  toggleSource: () => void;
  openLink: () => boolean;
  setAttachmentError: (message: string) => void;
}) => {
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
  return (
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
              () =>
                exportNote(editor, note.title, downloadPdf, setAttachmentError),
              <PdfIcon />,
            )}
            {command(
              t('Download as Markdown'),
              () =>
                exportNote(
                  editor,
                  note.title,
                  downloadMarkdown,
                  setAttachmentError,
                ),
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
};
