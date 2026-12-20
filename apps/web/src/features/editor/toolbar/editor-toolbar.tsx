import { useEditorState } from '@tiptap/react';
import { ClipboardCopy, Code, CodeXml, Pencil, Trash2 } from 'lucide-react';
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
import { formatCommands, formatState } from './format-commands.js';
import {
  AttachmentPicker,
  type AttachmentService,
} from '../../attachments/index.js';
import { t } from '../../../shared/i18n/i18n.js';
import { command } from './toolbar-items.js';
import { exportNote } from '../markdown/export-download.js';
import {
  CopyNoteButton,
  LockNoteButton,
  RelockButton,
  FocusButton,
} from './toolbar-buttons.js';
import type { Editor } from '@tiptap/react';
import { FormatPopover, isTableNodeSelection } from './format-popover.js';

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
  onLock,
  onDelete,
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
  onLock?: () => void;
  onDelete?: () => void;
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
  return (
    <div
      className="editor-toolbar"
      role="group"
      aria-label={t('Note editing tools')}
    >
      {richTools && (
        <>
          <div className="toolbar-group" role="group" aria-label="Formatting">
            <FormatPopover
              editor={editor}
              formatting={formatting}
              format={format}
              focusChain={focusChain}
            />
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
              () => format.monostyled(!formatting?.monostyled),
              <Code aria-hidden="true" />,
            )}
            {command(
              t('Inline code'),
              format.code,
              <CodeXml aria-hidden="true" />,
            )}
            {command(
              t('Copyable item'),
              format.copyable,
              <ClipboardCopy aria-hidden="true" />,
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
          {onLock && <LockNoteButton noteId={note.id} lock={onLock} />}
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
          {onDelete && (
            <button
              type="button"
              className="toolbar-icon note-delete desktop-toggle"
              aria-label={t('Delete Note')}
              title={t('Delete Note')}
              onClick={onDelete}
            >
              <Trash2 aria-hidden="true" />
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
