import {
  useRef,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { desktop } from '../../../platform/desktop.js';
import { startOutbound } from '../download/drag-out.js';
import { type NodeViewProps } from '@tiptap/react';
import type { AttachmentService } from '../service.js';
import { isPreviewable, type AttachmentItem } from '../storage.js';
import { attachmentHref } from '../download/href.js';
import { downloadUrl } from '../download/drag-out.js';

export const useDragOut = (
  service: AttachmentService,
  item: AttachmentItem,
  available: boolean,
  editor: import('@tiptap/core').Editor,
  getPos: NodeViewProps['getPos'],
) => {
  const file = useRef<{ id: string; blob: Promise<Blob | undefined> }>(null);
  const held = useRef(false);
  if (!available || !isPreviewable(item)) return {};
  if (!desktop?.dragOut) {
    const href = attachmentHref(item.id);
    if (!href) return {};
    return {
      // Browsers: Chromium saves a dragged DownloadURL to wherever it is
      // dropped (Finder, the desktop). Bubble phase, after ProseMirror has
      // filled (and cleared) the transfer, and no preventDefault so moving
      // the image inside the note still works. Safari and Firefox ignore it.
      onDragStart: (event: DragEvent) => {
        event.dataTransfer?.setData(
          'DownloadURL',
          downloadUrl(item, new URL(href, location.href).href),
        );
      },
    };
  }
  const load = () => {
    if (file.current?.id !== item.id)
      file.current = {
        id: item.id,
        blob: service
          .downloadFile(item, new AbortController().signal)
          .catch(() => undefined),
      };
    return file.current.blob;
  };
  return {
    // Fetch the original as soon as the mouse goes down, so it is ready
    // by the time the drag starts.
    onPointerDown: (event: ReactPointerEvent) => {
      if (event.metaKey || event.ctrlKey || movesInNote(event.target)) return;
      held.current = true;
      window.addEventListener('pointerup', () => (held.current = false), {
        once: true,
        capture: true,
      });
      void load();
    },
    // Capture runs before ProseMirror's own drag handling on the editor.
    // Cmd (Ctrl elsewhere) held moves the image within the note instead.
    onDragStartCapture: (event: DragEvent) => {
      if (
        event.metaKey ||
        event.ctrlKey ||
        movesInNote(event.target) ||
        (event.target as HTMLElement).closest?.('.attachment-resize-handle')
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      const pos = typeof getPos === 'function' ? getPos() : undefined;
      if (typeof pos === 'number') startOutbound({ editor, pos, id: item.id });
      void load()
        .then((blob) => blob?.arrayBuffer())
        .then((bytes) => {
          if (bytes && held.current)
            desktop?.dragOut?.({ name: item.originalName, bytes });
        });
    },
  };
};

// The move grip, or Cmd (Ctrl elsewhere) held, moves an image within the
// note instead of dragging it out to Finder.
export const movesInNote = (target: EventTarget) =>
  target instanceof Element &&
  target.closest('.attachment-image-move') !== null;
