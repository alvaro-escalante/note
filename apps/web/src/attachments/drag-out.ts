import type { Editor } from '@tiptap/core';

// An image dragged out of a note to Finder on the Mac. macOS owns that drag,
// so if it comes back into the window it arrives as a file drop: instead of
// uploading a copy, the image moves to where it was dropped.

type Outbound = { editor: Editor; pos: number; id: string };
let current: Outbound | undefined;

export const startOutbound = (drag: Outbound) => {
  current = drag;
};
export const outboundActive = () => current !== undefined;

// The drag is over once the mouse is free again over the window.
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => (current = undefined), true);
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.buttons === 0) current = undefined;
    },
    true,
  );
}

/** Handles the drop of an outbound drag; true when it was one. */
export function dropOutbound(event: DragEvent) {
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
}
