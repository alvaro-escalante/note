import type { Editor } from '@tiptap/core';
import { ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { desktop } from '../desktop.js';
import { NoteMenu } from '../note-menu.js';
import { MenuItem, MenuSeparator } from '../menu.js';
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

/** The editor's right-click menu: spelling fixes, clipboard and Spelling. */
export function EditorMenu({
  editor,
  target,
  spelling,
  onSpellingChange,
  close,
}: {
  editor: Editor;
  target: EditorMenuTarget;
  spelling: SpellingSettings;
  onSpellingChange: (next: SpellingSettings) => void;
  close: () => void;
}) {
  const { flag } = target;
  const [suggestions, setSuggestions] = useState<string[]>();
  const [spellingOpen, setSpellingOpen] = useState(false);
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
                    editor.state.tr.insertText(suggestion, flag.from, flag.to),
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
            () => onSpellingChange({ ...spelling, enabled: !spelling.enabled }),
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
    </NoteMenu>
  );
}
