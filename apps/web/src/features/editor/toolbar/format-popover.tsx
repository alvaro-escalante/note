import { NodeSelection, Selection } from '@tiptap/pm/state';
import {
  Bold,
  Check,
  ClipboardCopy,
  Italic,
  Strikethrough,
  Underline,
  Columns3,
  Minus,
  Rows3,
  Trash2,
} from 'lucide-react';
import { ToolbarPopover } from '../../../app/toolbar.js';
import {
  formatCommands,
  formatShortcuts,
  formatState,
  textStyles,
} from './format-commands.js';
import { TablePicker } from '../tables/table-picker.js';
import { t } from '../../../shared/i18n/i18n.js';
import { blockItem, formatItem, tableItem } from './toolbar-items.js';
import { FormatShortcut } from './toolbar-buttons.js';
import type { ChainedCommands } from '@tiptap/core';
import type { Editor } from '@tiptap/react';
// The phone layout, which has no right-click menu.
const phoneLayout = () => !!window.matchMedia?.('(max-width: 760px)').matches;

export const isTableNodeSelection = (selection: Selection) =>
  selection instanceof NodeSelection && selection.node.type.name === 'table';

type Formatting =
  (ReturnType<typeof formatState> & { canRemoveTable: boolean }) | null;

/** The Aa popover: marks, text styles, lists, alignment and table tools. */
export const FormatPopover = ({
  editor,
  formatting,
  format,
  focusChain,
}: {
  editor: Editor;
  formatting: Formatting;
  format: ReturnType<typeof formatCommands>;
  /** The command chain, focusing the editor unless focus is in the popover. */
  focusChain: () => ChainedCommands;
}) => {
  const { blockChain } = format;
  const setParagraphStyle = format.monostyled;
  const removeTable = () => {
    const chain = editor.chain().focus();
    return isTableNodeSelection(editor.state.selection)
      ? chain.deleteSelection().run()
      : chain.deleteTable().run();
  };
  return (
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
      <div className="format-marks" role="group" aria-label={t('Text marks')}>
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
        {formatItem(
          t('Copyable item'),
          formatting?.active.copyable,
          () => focusChain().toggleCopyable().run(),
          <ClipboardCopy aria-hidden="true" />,
        )}
      </div>
      <div className="format-styles" role="group" aria-label={t('Text style')}>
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
            {formatting?.style === label && <Check aria-hidden="true" />}
            <span>{t(label)}</span>
            <FormatShortcut binding={formatShortcuts[label]} />
          </button>
        ))}
        <button
          type="button"
          className="format-rule"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
        >
          <span>{t('Rule')}</span>
          <FormatShortcut binding={formatShortcuts.rule} />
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
        {blockItem(t('Dashed List'), '–', formatting?.active.dashedList, () =>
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
              {tableItem(t('Add row above'), <Rows3 aria-hidden="true" />, () =>
                editor.chain().focus().addRowBefore().run(),
              )}
              {tableItem(t('Add row below'), <Rows3 aria-hidden="true" />, () =>
                editor.chain().focus().addRowAfter().run(),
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
              {tableItem(t('Remove row'), <Minus aria-hidden="true" />, () =>
                editor.chain().focus().deleteRow().run(),
              )}
              {tableItem(t('Remove column'), <Minus aria-hidden="true" />, () =>
                editor.chain().focus().deleteColumn().run(),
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
  );
};
