import { useSyncExternalStore } from 'react';
import {
  subscribeActiveEditor,
  undoEditableActiveEditor,
  undoSnapshot,
} from '../active-editor.js';
import { noSubscription } from './no-subscription.js';

/** The phone app bar's Undo button for the open note. */
export const useEditorUndo = (enabled: boolean) => {
  const state = useSyncExternalStore(
    enabled ? subscribeActiveEditor : noSubscription,
    () => (enabled ? undoSnapshot() : 'none'),
  );
  return {
    available: state !== 'none',
    canUndo: state === 'u',
    undo: undoEditableActiveEditor,
  };
};
