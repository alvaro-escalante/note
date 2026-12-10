import { useRef, useState } from 'react';
import { t } from '../../shared/i18n/i18n.js';
import type { ImportResult } from './apple-notes.js';

/** Settings > Import: Markdown exports (Apple Notes'), as files or a folder. */
export const ImportSettingsSection = ({
  onImport,
}: {
  onImport: (files: File[]) => Promise<ImportResult>;
}) => {
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; error?: boolean }>();
  const pick = async (input: HTMLInputElement) => {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    setBusy(true);
    setStatus({ text: t('Importing…') });
    try {
      const { notes, attachments, skipped } = await onImport(files);
      let text = notes
        ? t('Imported {notes} notes and {attachments} attachments.', {
            notes: String(notes),
            attachments: String(attachments),
          })
        : t('No Markdown notes found.');
      if (skipped.length)
        text += ` ${t('Skipped: {names}', { names: skipped.join(', ') })}`;
      setStatus({ text, error: !notes });
    } catch (error) {
      setStatus({
        text: error instanceof Error ? error.message : t('Import failed.'),
        error: true,
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="spelling-section download-settings import-settings">
      <h3>{t('Import')}</h3>
      <div className="spelling-group">
        <div className="spelling-row">
          <span>{t('Markdown export')}</span>
          <button
            type="button"
            className="settings-button"
            disabled={busy}
            onClick={() => filesInput.current?.click()}
          >
            {t('Files…')}
          </button>
          <button
            type="button"
            className="settings-button"
            disabled={busy}
            onClick={() => folderInput.current?.click()}
          >
            {t('Folder…')}
          </button>
        </div>
      </div>
      <input
        ref={filesInput}
        type="file"
        multiple
        hidden
        aria-label={t('Import files')}
        onChange={(event) => void pick(event.currentTarget)}
      />
      <input
        ref={folderInput}
        type="file"
        hidden
        aria-label={t('Import folder')}
        // Picks a whole folder, with the note folders and media inside.
        {...{ webkitdirectory: '' }}
        onChange={(event) => void pick(event.currentTarget)}
      />
      <p
        className={status?.error ? 'settings-error' : 'spelling-hint'}
        role="status"
      >
        {status?.text ??
          t(
            'Pick the .md files with their media, or a folder of exports. Notes are added here and sync.',
          )}
      </p>
    </section>
  );
};
