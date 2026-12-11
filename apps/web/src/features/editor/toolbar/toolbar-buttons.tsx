import { type Editor } from '@tiptap/react';
import { Check, Copy, Maximize2, Minimize2 } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePanes } from '../../../app/panes.js';
import { copyNote } from '../markdown/export-note.js';
import { shortcutLabel } from './format-commands.js';
import { t } from '../../../shared/i18n/i18n.js';
import { LockIcon } from '../../lock/lock-icon.js';
import { lockSession } from '../../lock/session.js';

// Copies the whole note; the icon turns into a check for a moment.
export const CopyNoteButton = ({ editor }: { editor: Editor }) => {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const label =
    state === 'copied'
      ? t('Copied')
      : state === 'failed'
        ? t('Clipboard unavailable')
        : t('Copy Note');
  const copy = () => {
    clearTimeout(timer.current);
    void copyNote(editor).then(
      () => setState('copied'),
      () => setState('failed'),
    );
    timer.current = setTimeout(() => setState('idle'), 1500);
  };
  return (
    <button
      type="button"
      className="toolbar-icon note-copy"
      aria-label={label}
      title={label}
      data-copied={state === 'copied' ? '' : undefined}
      onMouseDown={(event) => event.preventDefault()}
      onClick={copy}
    >
      {state === 'copied' ? (
        <Check aria-hidden="true" />
      ) : (
        <Copy aria-hidden="true" />
      )}
    </button>
  );
};

// While a locked note's text is showing: an open padlock that locks it again.
export const RelockButton = ({ noteId }: { noteId: string }) => {
  const open = useSyncExternalStore(
    lockSession.subscribe,
    () => lockSession.shown() === noteId,
  );
  if (!open) return null;
  const label = t('Lock again');
  return (
    // A group of its own, apart from Focus.
    <div className="toolbar-group" role="group" aria-label={label}>
      <button
        type="button"
        className="toolbar-icon relock-button"
        title={label}
        aria-label={label}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => lockSession.relock()}
      >
        <LockIcon open />
      </button>
    </div>
  );
};

// Hides the sidebar and the note list together; pressed while both are hidden.
export const FocusButton = () => {
  const focused = usePanes((panes) => !panes.sidebar && !panes.list);
  const focus = usePanes((panes) => panes.focus);
  const label = focused ? t('Exit focus') : 'Focus';
  return (
    <button
      type="button"
      className="toolbar-icon focus-toggle"
      title={label}
      aria-label={label}
      aria-pressed={focused}
      onMouseDown={(event) => event.preventDefault()}
      onClick={focus}
    >
      {focused ? (
        <Minimize2 aria-hidden="true" />
      ) : (
        <Maximize2 aria-hidden="true" />
      )}
    </button>
  );
};

/** A key shortcut beside a format menu item, as the context menu shows it. */
export const FormatShortcut = ({ binding }: { binding: string }) => (
  <kbd className="format-shortcut" aria-hidden="true">
    {shortcutLabel(binding)}
  </kbd>
);
