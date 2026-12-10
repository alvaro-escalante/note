import { useEffect, useId, useRef, useState } from 'react';
import { LockPasswordInput } from '../lock/password-input.js';
import { t } from '../../shared/i18n/i18n.js';

export type DeleteRequest = {
  /** Titles of the notes to delete; one entry per note. */
  titles: string[];
  /** Deleting from Recently Deleted removes the notes for good. */
  permanent?: boolean;
  /** What is being deleted; notes unless said otherwise. */
  noun?: 'note' | 'list';
  confirm: () => void;
  /** Skips Recently Deleted: offered as Delete Immediately when given. */
  confirmPermanent?: () => void;
  /** How many of the notes are locked; those need the lock password. */
  locked?: number;
  /** Checks the lock password; true when it is right. */
  verify?: (password: string) => Promise<boolean>;
};

export const deleteDialogText = ({
  titles,
  permanent,
  noun = 'note',
}: Pick<DeleteRequest, 'titles' | 'permanent' | 'noun'>) => {
  const forGood = permanent ? t(' permanently') : '';
  const title =
    titles.length === 1
      ? t('Delete "{title}"{forGood}?', {
          title:
            titles[0] || (noun === 'list' ? t('New List') : t('Untitled note')),
          forGood,
        })
      : noun === 'list'
        ? t('Delete {count} lists{forGood}?', {
            count: titles.length,
            forGood,
          })
        : t('Delete {count} notes{forGood}?', {
            count: titles.length,
            forGood,
          });
  const text = permanent
    ? "This can't be undone."
    : titles.length === 1
      ? t('It will move to Recently Deleted for 30 days.')
      : t('They will move to Recently Deleted for 30 days.');
  return { title, text };
};

/**
 * Confirmation before any note delete. Focus starts on Cancel; Enter
 * confirms and Escape cancels wherever focus is inside the dialog.
 */
export const ConfirmDeleteDialog = ({
  request,
  close,
}: {
  request: DeleteRequest;
  close: () => void;
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const body = useId();
  const { title, text } = deleteDialogText(request);
  const locked = (request.locked ?? 0) > 0;
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement;
    if (typeof element.showModal === 'function') element.showModal();
    else element.setAttribute('open', '');
    cancel.current?.focus();
    return () => {
      if (element.open && typeof element.close === 'function') element.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  const confirm = async (permanent = false) => {
    if (busy) return;
    if (locked) {
      if (!password) return setError(t('Enter the lock password.'));
      setBusy(true);
      const right = await (request.verify?.(password) ??
        Promise.resolve(false));
      setBusy(false);
      setPassword('');
      if (!right) return setError(t('Wrong password. Try again.'));
    }
    close();
    if (permanent && request.confirmPermanent) request.confirmPermanent();
    else request.confirm();
  };
  const immediate = !request.permanent && !!request.confirmPermanent;
  return (
    <dialog
      ref={dialog}
      className="confirm-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={heading}
      aria-describedby={body}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        } else if (
          event.key === 'Enter' &&
          !event.nativeEvent.isComposing &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey
        ) {
          event.preventDefault();
          event.stopPropagation();
          void confirm();
        }
      }}
    >
      <h2 id={heading}>{title}</h2>
      <p id={body}>{text}</p>
      {locked && (
        <div className="confirm-dialog-lock">
          <p>
            {request.titles.length === 1
              ? t('This note is locked. Enter the lock password to delete it.')
              : t(
                  request.locked === 1
                    ? '{count} of these notes is locked. Enter the lock password to delete them.'
                    : '{count} of these notes are locked. Enter the lock password to delete them.',
                  { count: request.locked ?? 0 },
                )}
          </p>
          <LockPasswordInput
            label={t('Lock password')}
            value={password}
            onChange={(value) => {
              setPassword(value);
              setError('');
            }}
            disabled={busy}
          />
          {error && (
            <p role="alert" className="lock-error">
              {error}
            </p>
          )}
        </div>
      )}
      <div className="confirm-dialog-actions">
        <button ref={cancel} type="button" onClick={close}>
          {t('Cancel')}
        </button>
        <button
          type="button"
          className="destructive"
          disabled={busy}
          onClick={() => void confirm()}
        >
          {t('Delete')}
        </button>
        {immediate && (
          <button
            type="button"
            className="confirm-dialog-immediate"
            disabled={busy}
            onClick={() => void confirm(true)}
          >
            {t('Delete Immediately')}
          </button>
        )}
      </div>
    </dialog>
  );
};
