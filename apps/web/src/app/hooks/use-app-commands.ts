import { useEffect, type RefObject } from 'react';
import { desktop } from '../../platform/desktop.js';
import { usePanes } from '../panes.js';

/**
 * The Mac app's menu commands and quick notes, or the browser's shortcuts:
 * Cmd/Ctrl+Shift+N new note, Cmd/Ctrl+K find, Cmd/Ctrl+L lock the open note,
 * Shift+B sidebar, Shift+L list.
 */
export const useAppCommands = ({
  newNote,
  lockOpenNote,
  searchInput,
  onError,
  openSettings,
  openWhatsNew,
}: {
  /** The latest New note action. */
  newNote: RefObject<() => void>;
  /** The latest lock-the-open-note action. */
  lockOpenNote: RefObject<() => void>;
  searchInput: RefObject<HTMLInputElement | null>;
  onError: (error: unknown) => void;
  /** 'import': only the Import section. */
  openSettings: (open: true | 'import') => void;
  openWhatsNew: () => void;
}) => {
  useEffect(() => {
    const perform = (command: 'sidebar' | 'list' | 'find') => {
      const state = usePanes.getState();
      if (command === 'find') {
        if (!state.list) state.toggle('list');
        state.show('list');
        requestAnimationFrame(() => searchInput.current?.focus());
      } else {
        state.toggle(command);
        state.show(command);
      }
    };
    if (desktop) {
      const bridge = desktop;
      let active = true;
      const consume = () => {
        void bridge
          .takeQuickNote()
          .then((pending) => {
            if (active && pending) newNote.current();
          })
          .catch((error: unknown) => {
            if (active) onError(error);
          });
      };
      const remove = bridge.onCommand((command) => {
        // The update popup listens for 'updates' itself.
        if (command === 'updates') return;
        if (command === 'new-note') consume();
        else if (command === 'preferences') openSettings(true);
        else if (command === 'whats-new') openWhatsNew();
        else if (command === 'import') openSettings('import');
        else perform(command);
      });
      consume();
      return () => {
        active = false;
        remove();
      };
    }
    const onKey = (event: KeyboardEvent) => {
      if (
        (!event.metaKey && !event.ctrlKey) ||
        event.altKey ||
        event.isComposing ||
        event.repeat
      )
        return;
      if (event.shiftKey && event.code === 'KeyN') {
        event.preventDefault();
        newNote.current();
      }
      if (!event.shiftKey && event.code === 'KeyL') {
        event.preventDefault();
        lockOpenNote.current();
      }
      if (!event.shiftKey && event.code === 'KeyK') {
        event.preventDefault();
        perform('find');
      }
      if (event.shiftKey && event.code === 'KeyB') {
        event.preventDefault();
        perform('sidebar');
      }
      if (event.shiftKey && event.code === 'KeyL') {
        event.preventDefault();
        perform('list');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
};
