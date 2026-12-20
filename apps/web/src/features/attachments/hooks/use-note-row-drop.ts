import { useEffect, useRef } from 'react';
import { draggedImage, endImageCopy, noteRowAt } from '../drag-copy.js';
import type { AttachmentService } from '../service.js';
import type { AttachmentItem } from '../storage.js';

const TARGET = 'data-image-drop';

/**
 * Lets an image dragged out of the open note be dropped on a note in the
 * notes column: `drop` is called with the image and that note's id.
 */
export const useNoteRowDrop = (
  drop: (
    item: AttachmentItem,
    service: AttachmentService,
    noteId: string,
  ) => void,
) => {
  const latest = useRef(drop);
  latest.current = drop;
  useEffect(() => {
    let marked: HTMLElement | null = null;
    const mark = (row: HTMLElement | null) => {
      if (marked === row) return;
      marked?.removeAttribute(TARGET);
      row?.setAttribute(TARGET, '');
      marked = row;
    };
    const over = (event: DragEvent) => {
      const row = draggedImage() ? noteRowAt(event) : null;
      mark(row);
      if (!row || !event.dataTransfer) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    };
    const dropped = (event: DragEvent) => {
      const image = draggedImage();
      const row = image ? noteRowAt(event) : null;
      mark(null);
      const noteId = row?.dataset.noteId;
      if (!image || !noteId) return;
      event.preventDefault();
      event.stopPropagation();
      endImageCopy();
      latest.current(image.item, image.service, noteId);
    };
    const clear = () => mark(null);
    window.addEventListener('dragover', over, true);
    window.addEventListener('drop', dropped, true);
    window.addEventListener('dragend', clear, true);
    return () => {
      window.removeEventListener('dragover', over, true);
      window.removeEventListener('drop', dropped, true);
      window.removeEventListener('dragend', clear, true);
      mark(null);
    };
  }, []);
};
