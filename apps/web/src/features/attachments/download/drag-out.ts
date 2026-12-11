import type { Editor } from '@tiptap/core';
import type { EditorView } from '@tiptap/pm/view';
import type { AttachmentItem } from '../storage.js';

// An image dragged out of a note to Finder on the Mac. macOS owns that drag,
// so if it comes back into the window it arrives as a file drop: instead of
// uploading a copy, the image moves to where it was dropped.

type Outbound = { editor: Editor; pos: number; id: string };
let current: Outbound | undefined;

export const startOutbound = (drag: Outbound) => {
  current = drag;
};
export const outboundActive = () => current !== undefined;

// A drag that started in this window, such as an image moved within a note.
// Chromium lists a dragged image as a file too, so without this its drop
// would upload a copy instead of moving it.
let local = false;
// An image of a note being moved within it, from its drag start to the drop.
let moving: EditorView | undefined;
export const movingImageIn = () => moving;
export const startImageMove = (view: EditorView) => {
  moving = view;
};
export const endImageMove = () => {
  moving = undefined;
};
export const localDragActive = () => local || moving !== undefined;

// The drag is over once the mouse is free again over the window.
if (typeof window !== 'undefined') {
  const over = () => {
    current = undefined;
    local = false;
    moving = undefined;
  };
  window.addEventListener('pointerdown', over, true);
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.buttons === 0) over();
    },
    true,
  );
  // Bubble phase: after the page's own handlers, so a drag handed to the
  // system (to Finder) is not counted.
  window.addEventListener('dragstart', (event) => {
    if (!event.defaultPrevented) local = true;
  });
  window.addEventListener(
    'dragend',
    () => {
      local = false;
      moving = undefined;
    },
    true,
  );
}

/** Handles the drop of an outbound drag; true when it was one. */
export const dropOutbound = (event: DragEvent) => {
  const drag = current;
  current = undefined;
  if (!drag) return false;
  const { editor, pos: from, id } = drag;
  if (editor.isDestroyed || !editor.isEditable) return true;
  const { view } = editor;
  const node = view.state.doc.nodeAt(from);
  const target = view.posAtCoords({
    left: event.clientX,
    top: event.clientY,
  })?.pos;
  if (node?.attrs.attachmentId !== id || target === undefined) return true;
  if (target === from || target === from + node.nodeSize) return true;
  try {
    const tr = view.state.tr.delete(from, from + node.nodeSize);
    view.dispatch(
      tr.insert(tr.mapping.map(target), node).setMeta('uiEvent', 'drop'),
    );
  } catch {
    // Not a place an image can go: it stays where it was.
  }
  return true;
};

/** Chromium's DownloadURL drag format: "mime:name:url". */
export const downloadUrl = (
  item: Pick<AttachmentItem, 'mime' | 'originalName'>,
  url: string,
) =>
  `${item.mime || 'application/octet-stream'}:${
    item.originalName.replace(/[:\\/]/g, '-') || 'image'
  }:${url}`;
