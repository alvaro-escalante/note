import type { useRepository } from '../../data/hooks/use-repository.js';
import type { AttachmentService } from '../attachments/service.js';

/** Imports Apple Notes Markdown exports into a folder (or none). */
export const importNotes = async (
  files: File[],
  options: {
    repo: ReturnType<typeof useRepository>;
    attachments?: AttachmentService;
    folderId: string | null;
  },
) => {
  // Loaded on use: it pulls in the editor schema.
  const { importMarkdownNotes } = await import('./apple-notes.js');
  return importMarkdownNotes(files, options);
};
