// Bridges a window-level file drop (handled by the full-window overlay) to
// the TipTap editor instance for a specific note, without prop-drilling the
// editor instance up to the app shell. Files are stashed here, then a
// CustomEvent tells the matching editor to pick them up; if the editor for
// that note mounts after the files were stashed (e.g. a brand new note), it
// consumes them directly on mount instead of waiting for the event.

export const ATTACHMENT_DROP_EVENT = 'notex:attachment-drop';

export type AttachmentDropEventDetail = { noteId: string };

const pending = new Map<string, File[]>();

export function setPendingAttachmentDrop(noteId: string, files: File[]) {
  pending.set(noteId, files);
}

export function takePendingAttachmentDrop(noteId: string): File[] | undefined {
  const files = pending.get(noteId);
  if (files) {
    pending.delete(noteId);
  }
  return files;
}

export function dispatchAttachmentDrop(noteId: string) {
  window.dispatchEvent(
    new CustomEvent<AttachmentDropEventDetail>(ATTACHMENT_DROP_EVENT, { detail: { noteId } }),
  );
}
