import { useQuery } from '@tanstack/react-query';
import { MenuItem } from '../../../shared/menu/menu.js';
import { CircleX } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { NoteSummary } from '../../../data/repository.js';
import { t } from '../../../shared/i18n/i18n.js';
import { useRepository } from '../../../data/hooks/use-repository.js';

type NoteTarget = Pick<NoteSummary, 'id' | 'title'>;
export type LinkTarget = { href: string } | { note: NoteTarget };

// A typed address gets https:// unless it already names a scheme.
const withScheme = (text: string) => {
  if (/^(https?:\/\/|mailto:|tel:)/i.test(text)) return text;
  return /^[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:[/?#].*)?$/u.test(text)
    ? `https://${text}`
    : '';
};

const webLink = (value: string) => {
  const text = value.trim();
  const candidate = withScheme(text);
  if (!candidate || /\s/u.test(candidate)) return;
  try {
    const url = new URL(candidate);
    if (url.hostname || url.pathname) return url.href;
  } catch {
    // Invalid input remains available for note-title search.
  }
};

export const LinkDialog = ({
  noteId,
  initialUrl,
  initialName,
  onApply,
  onRemove,
  onDismiss,
}: {
  noteId: string;
  initialUrl: string;
  initialName: string;
  onApply: (target: LinkTarget, name: string) => boolean;
  onRemove?: () => boolean;
  onDismiss: () => void;
}) => {
  const repo = useRepository();
  const dialog = useRef<HTMLDialogElement>(null);
  const targetInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const heading = useId();
  const nameId = useId();
  const [target, setTarget] = useState(initialUrl);
  const [name, setName] = useState(initialName);
  const [selected, setSelected] = useState<NoteTarget>();
  const [error, setError] = useState('');
  const text = target.trim();
  const href = webLink(text);
  const results = useQuery({
    queryKey: ['link-picker', text],
    enabled: !selected && !href && text.length > 0 && text.length <= 500,
    queryFn: () => repo.search(text),
  });
  const choices = results.data
    ?.filter(
      (note) =>
        note.id !== noteId &&
        noteLabel(note).toLowerCase().includes(text.toLowerCase()),
    )
    .slice(0, 10);
  const exact = choices?.filter(
    (note) => noteLabel(note).toLowerCase() === text.toLowerCase(),
  );
  const choice = selected ?? (exact?.length === 1 ? exact[0] : undefined);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    targetInput.current?.focus();
    return () => {
      if (element.open) element.close();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="add-link-dialog"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        event.currentTarget.close();
        onDismiss();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const webDestination = href ? { href } : undefined;
          const destination = choice ? { note: choice } : webDestination;
          if (!destination) {
            setError(t('Enter a valid URL or choose a note from the results.'));
          } else if (onApply(destination, name.trim())) {
            dialog.current?.close();
            onDismiss();
          } else {
            setError(t('Could not insert a link at this selection.'));
          }
        }}
      >
        <h2 id={heading}>{initialUrl ? t('Edit Link') : t('Add Link')}</h2>
        <div className="add-link-destination">
          <label>
            {t('Link To')}
            <input
              ref={targetInput}
              placeholder={t('Enter a URL or note title')}
              maxLength={2048}
              value={target}
              onChange={(event) => {
                setSelected(undefined);
                setTarget(event.target.value);
                setError('');
              }}
            />
          </label>
          {!href && !selected && (
            <div className="add-link-results">
              {results.isError && (
                <p role="status">{t('Could not load notes.')}</p>
              )}
              {choices?.map((note) => (
                <MenuItem
                  key={note.id}
                  onClick={() => {
                    setSelected(note);
                    setTarget(noteLabel(note));
                    setError('');
                  }}
                >
                  {noteLabel(note)}
                </MenuItem>
              ))}
            </div>
          )}
        </div>
        <div>
          <label htmlFor={nameId}>Name</label>
          <div className="add-link-name">
            <input
              id={nameId}
              ref={nameInput}
              placeholder="Optional"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            {name && (
              <button
                className="add-link-clear"
                type="button"
                aria-label={t('Clear name')}
                onClick={() => {
                  nameInput.current?.focus();
                  setName('');
                }}
              >
                <CircleX aria-hidden="true" size={16} />
              </button>
            )}
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="add-link-actions">
          {onRemove && (
            <button
              type="button"
              onClick={() => {
                if (onRemove()) {
                  dialog.current?.close();
                  onDismiss();
                } else
                  setError(t('Could not remove the link from this selection.'));
              }}
            >
              {t('Remove Link')}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              dialog.current?.close();
              onDismiss();
            }}
          >
            {t('Cancel')}
          </button>
          <button type="submit" className="add-link-confirm">
            OK
          </button>
        </div>
      </form>
    </dialog>
  );
};

export const noteLabel = (note: NoteTarget) => note.title || t('Untitled note');
