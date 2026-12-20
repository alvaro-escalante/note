import type { AttachmentService } from './service.js';
import type { AttachmentItem } from './storage.js';

// The image being dragged out of the open note, so that dropping it on a
// note in the notes column copies it there. It lasts until the drag ends or
// the mouse is pressed again.
type Dragged = { item: AttachmentItem; service: AttachmentService };
let dragged: Dragged | undefined;

export const startImageCopy = (next: Dragged) => {
  dragged = next;
};
export const draggedImage = () => dragged;
export const endImageCopy = () => {
  dragged = undefined;
};

/** The notes column row under a drag event, if any. */
export const noteRowAt = (event: Event) => {
  const target = event.target;
  return target instanceof Element
    ? target.closest<HTMLElement>('li[data-note-id]')
    : null;
};

if (typeof window !== 'undefined') {
  window.addEventListener('dragend', endImageCopy, true);
  window.addEventListener('pointerdown', endImageCopy, true);
}
