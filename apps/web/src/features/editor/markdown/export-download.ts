import type { Editor } from '@tiptap/core';
import { desktop } from '../../../platform/desktop.js';
import { t } from '../../../shared/i18n/i18n.js';
import { trackDownload } from '../../downloads/toast.js';
import {
  downloadMarkdown,
  downloadPdf,
  exportFileName,
} from './export-note.js';

/**
 * Exports the note as PDF or Markdown, with a download card while it saves.
 * A browser prints the PDF through its own dialog: no card for that.
 */
export const exportNote = (
  editor: Editor,
  title: string,
  run: typeof downloadPdf | typeof downloadMarkdown,
  onError: (message: string) => void,
) => {
  const pdf = run === downloadPdf;
  const fail = (error: unknown) =>
    onError(
      error instanceof Error ? error.message : t('Could not export note.'),
    );
  if (pdf && !desktop?.printPdf) {
    void run(editor, title).catch(fail);
    return true;
  }
  void trackDownload(exportFileName(title, pdf ? 'pdf' : 'md'), () =>
    run(editor, title),
  ).catch(() => undefined);
  return true;
};
