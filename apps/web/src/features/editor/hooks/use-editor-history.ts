import { useSyncExternalStore } from 'react';
import {
  historySnapshot,
  redoActiveEditor,
  subscribeActiveEditor,
  undoActiveEditor,
} from '../active-editor.js';
import { noSubscription } from './no-subscription.js';

/** Undo and Redo for the open note, for controls outside the editor. */
export const useEditorHistory = (enabled: boolean) => {
  const state = useSyncExternalStore(
    enabled ? subscribeActiveEditor : noSubscription,
    () => (enabled ? historySnapshot() : 'none'),
  );
  return {
    available: state !== 'none',
    canUndo: state.includes('u'),
    canRedo: state.includes('r'),
    undo: undoActiveEditor,
    redo: redoActiveEditor,
  };
};
