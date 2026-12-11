import { lazy } from 'react';

/**
 * Starts loading the editor without waiting for a note to open, so its chunks
 * download and parse while the shell opens IndexedDB and renders the list.
 */
let editorModule:
  Promise<typeof import('../features/editor/note-editor.js')> | undefined;

export const preloadEditor = () =>
  (editorModule ??= import('../features/editor/note-editor.js'));

export const NoteEditor = lazy(() =>
  preloadEditor().then(({ NoteEditor }) => ({ default: NoteEditor })),
);

export const ListView = lazy(() =>
  import('../features/lists/list-view.js').then(({ ListView }) => ({
    default: ListView,
  })),
);

// The release notes and their window load only when shown or checked.
export const loadWhatsNew = () => import('../features/whats-new/whats-new.js');

export const WhatsNewDialog = lazy(() =>
  loadWhatsNew().then(({ WhatsNewDialog }) => ({ default: WhatsNewDialog })),
);

export const AttachmentsView = lazy(() =>
  import('../features/attachments/view.js').then(({ AttachmentsView }) => ({
    default: AttachmentsView,
  })),
);
