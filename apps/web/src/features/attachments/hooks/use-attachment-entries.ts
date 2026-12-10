import { useEffect, useState } from 'react';
import { type AttachmentEntry, type AttachmentService } from '../service.js';

export const useAttachmentEntries = (
  service: AttachmentService,
  noteId?: string,
  onError?: (error: unknown) => void,
) => {
  const [snapshot, setSnapshot] = useState<{
    service: AttachmentService;
    noteId?: string;
    entries: AttachmentEntry[];
  }>();
  useEffect(() => {
    const subscription = service.observe(noteId).subscribe({
      next: (entries) => setSnapshot({ service, noteId, entries }),
      error: onError,
    });
    return () => subscription.unsubscribe();
  }, [service, noteId, onError]);
  return snapshot?.service === service && snapshot.noteId === noteId
    ? snapshot.entries
    : undefined;
};
