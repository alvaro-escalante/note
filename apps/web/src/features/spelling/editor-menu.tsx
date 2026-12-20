import type { Editor } from '@tiptap/core';
import {
  Bold,
  ChevronDown,
  ClipboardCopy,
  CodeXml,
  Italic,
  Link,
  Strikethrough,
  Underline,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { desktop } from '../../platform/desktop.js';
import { NoteMenu } from '../notes/menu/note-menu.js';
import { MenuItem, MenuSeparator } from '../../shared/menu/menu.js';
import {
  formatAvailability,
  formatCommands,
  formatShortcuts,
  formatState,
  shortcutLabel,
  textStyles,
} from '../editor/toolbar/format-commands.js';
import { spellChecker, type SpellingSettings } from './checker.js';
import { LANGUAGE_NAMES, type SuggestionGroup } from './engine.js';
import { noteChecksSpelling } from './extension.js';
import { noteLanguage } from './note-language.js';
import { t } from '../../shared/i18n/i18n.js';
import {
  addAndEnter,
  fitsContent,
  tableAt,
  tableShortcuts,
  toggleFitColumns,
} from '../editor/tables/table-columns.js';

export type EditorMenuTarget = {
  point: { x: number; y: number };
  flag?: { from: number; to: number; word: string };
  /** Opened on a table cell: the menu offers the table's rows and columns. */
  table?: boolean;
};

const paste = async (editor: Editor) => {
  editor.view.focus();
  if (desktop?.paste) return desktop.paste();
  // Browsers only let pages read the clipboard through this API.
  const items = await navigator.clipboard.read();
  for (const item of items) {
    if (item.types.includes('text/html'))
      return editor.view.pasteHTML(
        await (await item.getType('text/html')).text(),
      );
    if (item.types.includes('text/plain'))
      return editor.view.pasteText(
        await (await item.getType('text/plain')).text(),
      );
  }
};

/**
 * The editor's right-click menu: spelling fixes, clipboard, formatting and
 * Spelling.
 */
export const EditorMenu = ({
  editor,
  target,
  spelling,
  onSpellingChange,
  onLink,
  close,
}: {
  editor: Editor;
  target: EditorMenuTarget;
  spelling: SpellingSettings;
  onSpellingChange: (next: SpellingSettings) => void;
  /** Opens the link dialog for the selection. */
  onLink?: () => unknown;
  close: () => void;
}) => {
  const { flag } = target;
  const [suggestions, setSuggestions] = useState<SuggestionGroup[]>();
  const [spellingOpen, setSpellingOpen] = useState(false);
  // Read once per opening: availability dry-runs commands.
  const format = useMemo(
    () => ({
      state: formatState(editor),
      available: formatAvailability(editor),
      run: formatCommands(editor),
    }),
    [editor, target],
  );
  const menuTarget = useMemo(() => {
    // Detached, so a click back in the editor counts as outside the menu;
    // Escape returns focus to the editor.
    const anchor = document.createElement('span');
    anchor.focus = () => editor.view.focus();
    return {
      id: 'editor',
      source: 'editor' as const,
      anchor,
      point: target.point,
    };
  }, [editor, target]);
  const editable = editor.isEditable;
  useEffect(() => {
    if (!flag) return;
    let current = true;
    const doc = editor.state.doc;
    const checker = spellChecker();
    void noteLanguage(checker, doc.textBetween(0, doc.content.size, ' '))
      .then((first) => checker.suggest(flag.word, first))
      .then((found) => current && setSuggestions(found));
    return () => {
      current = false;
    };
  }, [flag, editor]);
  const act = (action: () => unknown) => () => {
    close();
    void Promise.resolve()
      .then(action)
      .catch((error: unknown) => console.warn(t('Menu action failed'), error));
  };
  const flagStillThere = () =>
    flag && editor.state.doc.textBetween(flag.from, flag.to, '￼') === flag.word;
  const noteChecked = noteChecksSpelling(editor.state.doc);
  const menuTable = target.table ? tableAt(editor.state) : undefined;
  const fitting = !!menuTable && fitsContent(menuTable);
  const item = (
    label: string,
    action: () => unknown,
    disabled = false,
    shortcut?: string,
  ) => (
    <MenuItem
      key={label}
      disabled={disabled}
      shortcut={shortcut}
      onClick={act(action)}
    >
      {label}
    </MenuItem>
  );
  return (
    <NoteMenu target={menuTarget} label={t('Editor actions')} close={close}>
      {flag && (
        <>
          {suggestions === undefined && (
            <p className="menu-item spelling-pending">{t('Checking…')}</p>
          )}
          {suggestions &&
            (suggestions.length ? (
              suggestions.map(({ language, words }, index) => (
                <div
                  key={language}
                  className="spelling-suggestions"
                  role="group"
                  aria-label={LANGUAGE_NAMES[language]}
                >
                  {index > 0 && <MenuSeparator />}
                  {suggestions.length > 1 && (
                    <p className="spelling-language" aria-hidden="true">
                      {LANGUAGE_NAMES[language]}
                    </p>
                  )}
                  {words.map((suggestion) =>
                    item(
                      suggestion,
                      () => {
                        if (!flagStillThere()) return;
                        editor.view.dispatch(
                          editor.state.tr.insertText(
                            suggestion,
                            flag.from,
                            flag.to,
                          ),
                        );
                        editor.view.focus();
                      },
                      !editable,
                    ),
                  )}
                </div>
              ))
            ) : (
              <p className="menu-item spelling-pending">
                {t('No Guesses Found')}
              </p>
            ))}
          <MenuSeparator />
          {item(t('Add to Dictionary'), () =>
            onSpellingChange({
              ...spelling,
              words: [...new Set([...spelling.words, flag.word])],
            }),
          )}
          {item('Ignore', () => spellChecker().ignore(flag.word))}
          <MenuSeparator />
        </>
      )}
      {!flag && (
        <>
          {item(
            t('Cut'),
            () => {
              editor.view.focus();
              document.execCommand('cut');
            },
            !editable || editor.state.selection.empty,
          )}
          {item(
            t('Copy'),
            () => {
              editor.view.focus();
              document.execCommand('copy');
            },
            editor.state.selection.empty,
          )}
          {item(t('Paste'), () => paste(editor), !editable)}
          <MenuSeparator />
        </>
      )}
      {onLink && (
        <>
          <div className="menu-icons" role="group" aria-label={t('Text marks')}>
            {(
              [
                [t('Bold'), 'bold', Bold, format.run.bold],
                [t('Italic'), 'italic', Italic, format.run.italic],
                [t('Underline'), 'underline', Underline, format.run.underline],
                [
                  t('Strikethrough'),
                  'strike',
                  Strikethrough,
                  format.run.strike,
                ],
                [t('Inline code'), 'code', CodeXml, format.run.code],
                [
                  t('Copyable item'),
                  'copyable',
                  ClipboardCopy,
                  format.run.copyable,
                ],
                [t('Link…'), 'link', Link, onLink],
              ] as const
            ).map(([label, key, Icon, run]) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                title={
                  key === 'link' || key === 'copyable'
                    ? label
                    : `${label} ${shortcutLabel(formatShortcuts[key])}`
                }
                aria-pressed={format.state.active[key]}
                disabled={!format.available[key]}
                onClick={act(run)}
              >
                <Icon aria-hidden="true" />
              </button>
            ))}
          </div>
          <MenuSeparator />
        </>
      )}
      {target.table && editable && (
        <>
          {item(t('Add row above'), () =>
            editor.chain().focus().addRowBefore().run(),
          )}
          {item(
            t('Add row below'),
            () => editor.commands.focus() && addAndEnter(editor, 'row'),
            false,
            shortcutLabel(tableShortcuts.row),
          )}
          {item(t('Add column left'), () =>
            editor.chain().focus().addColumnBefore().run(),
          )}
          {item(
            t('Add column right'),
            () => editor.commands.focus() && addAndEnter(editor, 'column'),
            false,
            shortcutLabel(tableShortcuts.column),
          )}
          <MenuItem
            checked={fitting}
            aria-pressed={fitting}
            onClick={act(() => toggleFitColumns(editor.view))}
          >
            {t('Fit columns to content')}
          </MenuItem>
          <MenuSeparator />
          {item(t('Remove row'), () =>
            editor.chain().focus().deleteRow().run(),
          )}
          {item(t('Remove column'), () =>
            editor.chain().focus().deleteColumn().run(),
          )}
          {item(t('Remove table'), () =>
            editor.chain().focus().deleteTable().run(),
          )}
          <MenuSeparator />
        </>
      )}
      {/* In a table the rows and columns take the place of the block styles. */}
      {onLink && !target.table && (
        <>
          {textStyles.map(([label, level]) => (
            <MenuItem
              key={label}
              checked={format.state.style === label}
              aria-pressed={format.state.style === label}
              disabled={!format.available.blocks}
              shortcut={shortcutLabel(formatShortcuts[label])}
              onClick={act(() => format.run.style(level))}
            >
              {t(label)}
            </MenuItem>
          ))}
          <MenuItem
            checked={format.state.monostyled}
            aria-pressed={format.state.monostyled}
            disabled={!format.available.blocks}
            onClick={act(() => format.run.monostyled(!format.state.monostyled))}
          >
            {t('Monostyled')}
          </MenuItem>
          <MenuSeparator />
          {(
            [
              [t('Bulleted list'), 'bulletList', 'bulletList'],
              [t('Dashed list'), 'dashedList', 'bulletList'],
              [t('Numbered list'), 'orderedList', 'orderedList'],
              [t('Checklist'), 'taskList', 'taskList'],
              [t('Block quote'), 'blockquote', 'blockquote'],
            ] as const
          ).map(([label, key, availability]) => (
            <MenuItem
              key={label}
              checked={format.state.active[key]}
              aria-pressed={format.state.active[key]}
              shortcut={
                key in formatShortcuts
                  ? shortcutLabel(
                      formatShortcuts[key as keyof typeof formatShortcuts],
                    )
                  : undefined
              }
              disabled={!format.available[availability]}
              onClick={act(format.run[key])}
            >
              {label}
            </MenuItem>
          ))}
          <MenuItem
            checked={false}
            disabled={!format.available.clear}
            onClick={act(format.run.clear)}
          >
            {t('Clear formatting')}
          </MenuItem>
          <MenuSeparator />
        </>
      )}
      <MenuItem
        className="note-menu-tag-toggle"
        aria-expanded={spellingOpen}
        onClick={() => setSpellingOpen((open) => !open)}
        trailing={
          <ChevronDown className="note-menu-chevron" aria-hidden="true" />
        }
      >
        {t('Spelling')}
      </MenuItem>
      {spellingOpen && (
        <div
          className="spelling-submenu"
          role="group"
          aria-label={t('Spelling')}
        >
          {item(
            spelling.enabled
              ? t('Turn Off Spell Check')
              : t('Turn On Spell Check'),
            () => onSpellingChange({ ...spelling, enabled: !spelling.enabled }),
          )}
          {item(
            noteChecked ? "Don't Check This Note" : t('Check This Note'),
            () =>
              editor.view.dispatch(
                editor.state.tr.setDocAttribute('spellcheck', !noteChecked),
              ),
            !editable,
          )}
        </div>
      )}
    </NoteMenu>
  );
};
