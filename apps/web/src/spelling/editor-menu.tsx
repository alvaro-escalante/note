import type { Editor } from '@tiptap/core';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { desktop } from '../desktop.js';
import { NoteMenu } from '../note-menu.js';
import { MenuFlyout, MenuItem, MenuSeparator } from '../menu.js';
import {
  formatAvailability,
  formatCommands,
  formatShortcuts,
  formatState,
  shortcutLabel,
  textStyles,
} from '../editor/format-commands.js';
import { spellChecker, type SpellingSettings } from './checker.js';
import { noteChecksSpelling } from './extension.js';

export type EditorMenuTarget = {
  point: { x: number; y: number };
  flag?: { from: number; to: number; word: string };
};

async function paste(editor: Editor) {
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
}

/**
 * The editor's right-click menu: spelling fixes, clipboard, formatting and
 * Spelling.
 */
export function EditorMenu({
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
}) {
  const { flag } = target;
  const [suggestions, setSuggestions] = useState<string[]>();
  const [spellingOpen, setSpellingOpen] = useState(false);
  // The Format flyout: open state, and whether to move focus into it.
  const [formatOpen, setFormatOpen] = useState<{ focus: boolean }>();
  const formatTrigger = useRef<HTMLButtonElement>(null);
  const openFormat = (focus: boolean) =>
    format.available.blocks && setFormatOpen({ focus });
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
    void spellChecker()
      .suggest(flag.word)
      .then((found) => current && setSuggestions(found.slice(0, 6)));
    return () => {
      current = false;
    };
  }, [flag]);
  const act = (action: () => unknown) => () => {
    close();
    void Promise.resolve()
      .then(action)
      .catch((error: unknown) => console.warn('Menu action failed', error));
  };
  const flagStillThere = () =>
    flag && editor.state.doc.textBetween(flag.from, flag.to, '￼') === flag.word;
  const noteChecked = noteChecksSpelling(editor.state.doc);
  const item = (label: string, action: () => unknown, disabled = false) => (
    <MenuItem key={label} disabled={disabled} onClick={act(action)}>
      {label}
    </MenuItem>
  );
  return (
    <NoteMenu target={menuTarget} label="Editor actions" close={close}>
      <div
        className="menu-contents"
        onPointerOver={(event) => {
          // Pointing at another row of the main menu closes the flyout.
          const row =
            event.target instanceof Element &&
            event.target.closest('.menu-item');
          if (
            formatOpen &&
            row &&
            row !== formatTrigger.current &&
            !row.closest('.menu-flyout')
          )
            setFormatOpen(undefined);
        }}
      >
        {flag && (
          <>
            {suggestions === undefined ? (
              <p className="menu-item spelling-pending">Checking…</p>
            ) : suggestions.length ? (
              suggestions.map((suggestion) =>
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
              )
            ) : (
              <p className="menu-item spelling-pending">No Guesses Found</p>
            )}
            <MenuSeparator />
            {item('Add to Dictionary', () =>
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
              'Cut',
              () => {
                editor.view.focus();
                document.execCommand('cut');
              },
              !editable || editor.state.selection.empty,
            )}
            {item(
              'Copy',
              () => {
                editor.view.focus();
                document.execCommand('copy');
              },
              editor.state.selection.empty,
            )}
            {item('Paste', () => paste(editor), !editable)}
            <MenuSeparator />
          </>
        )}
        {onLink && (
          <>
            {(
              [
                ['Bold', 'bold'],
                ['Italic', 'italic'],
                ['Underline', 'underline'],
                ['Strikethrough', 'strike'],
                ['Inline code', 'code'],
              ] as const
            ).map(([label, key]) => (
              <MenuItem
                key={label}
                checked={format.state.active[key]}
                aria-pressed={format.state.active[key]}
                shortcut={shortcutLabel(formatShortcuts[key])}
                disabled={!format.available[key]}
                onClick={act(format.run[key])}
              >
                {label}
              </MenuItem>
            ))}
            <MenuItem
              checked={format.state.active.link}
              aria-pressed={format.state.active.link}
              disabled={!format.available.link}
              onClick={act(onLink)}
            >
              Link…
            </MenuItem>
            <MenuItem
              ref={formatTrigger}
              className="menu-submenu-trigger"
              checked={false}
              aria-haspopup="true"
              aria-expanded={!!formatOpen}
              disabled={!format.available.blocks}
              onPointerEnter={() => openFormat(false)}
              onClick={() => openFormat(true)}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowRight') return;
                event.preventDefault();
                openFormat(true);
              }}
              trailing={
                <ChevronRight
                  className="note-menu-chevron"
                  aria-hidden="true"
                />
              }
            >
              Format
            </MenuItem>
            {formatOpen && formatTrigger.current && (
              <MenuFlyout
                anchor={formatTrigger.current}
                label="Format"
                focusFirst={formatOpen.focus}
                close={(refocus) => {
                  setFormatOpen(undefined);
                  if (refocus) formatTrigger.current?.focus();
                }}
              >
                {textStyles.map(([label, level]) => (
                  <MenuItem
                    key={label}
                    checked={format.state.style === label}
                    aria-pressed={format.state.style === label}
                    shortcut={shortcutLabel(formatShortcuts[label])}
                    onClick={act(() => format.run.style(level))}
                  >
                    {label}
                  </MenuItem>
                ))}
                <MenuItem
                  checked={format.state.monostyled}
                  aria-pressed={format.state.monostyled}
                  onClick={act(() =>
                    format.run.monostyled(!format.state.monostyled),
                  )}
                >
                  Monostyled
                </MenuItem>
                {(
                  [
                    ['Bulleted list', 'bulletList', 'bulletList'],
                    ['Dashed list', 'dashedList', 'bulletList'],
                    ['Numbered list', 'orderedList', 'orderedList'],
                    ['Checklist', 'taskList', 'taskList'],
                    ['Block quote', 'blockquote', 'blockquote'],
                  ] as const
                ).map(([label, key, availability]) => (
                  <MenuItem
                    key={label}
                    checked={format.state.active[key]}
                    aria-pressed={format.state.active[key]}
                    shortcut={
                      key in formatShortcuts
                        ? shortcutLabel(
                            formatShortcuts[
                              key as keyof typeof formatShortcuts
                            ],
                          )
                        : undefined
                    }
                    disabled={!format.available[availability]}
                    onClick={act(format.run[key])}
                  >
                    {label}
                  </MenuItem>
                ))}
              </MenuFlyout>
            )}
            <MenuItem
              checked={false}
              disabled={!format.available.clear}
              onClick={act(format.run.clear)}
            >
              Clear formatting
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
          Spelling
        </MenuItem>
        {spellingOpen && (
          <div className="spelling-submenu" role="group" aria-label="Spelling">
            {item(
              spelling.enabled ? 'Turn Off Spell Check' : 'Turn On Spell Check',
              () =>
                onSpellingChange({ ...spelling, enabled: !spelling.enabled }),
            )}
            {item(
              noteChecked ? "Don't Check This Note" : 'Check This Note',
              () =>
                editor.view.dispatch(
                  editor.state.tr.setDocAttribute('spellcheck', !noteChecked),
                ),
              !editable,
            )}
          </div>
        )}
      </div>
    </NoteMenu>
  );
}
