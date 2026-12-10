import { LockIcon } from './lock-icon.js';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { LockPasswordInput } from './password-input.js';
import { t } from '../../shared/i18n/i18n.js';

export type LockPrompt = {
  /** create: set the lock password; enter: type it; confirm: just lock. */
  mode: 'create' | 'enter' | 'confirm';
  title: string;
  hint?: string;
  /** Shown when the note holds images or files, which stay unencrypted. */
  attachments?: boolean;
  /** Resolves to an error message to show, or nothing when done. */
  submit: (password: string, hint: string) => Promise<string | void>;
  cancel: () => void;
};

export const ATTACHMENTS_NOTICE =
  "Images and files in this note aren't encrypted.";

/** The lock password dialog: create the password, or type it. */
export const LockPasswordDialog = ({ prompt }: { prompt: LockPrompt }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showHint, setShowHint] = useState(false);
  // Held only in this dialog, which starts empty every time it opens.
  const [password, setPassword] = useState('');
  const [verify, setVerify] = useState('');
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement;
    if (typeof element.showModal === 'function') element.showModal();
    else element.setAttribute('open', '');
    element.querySelector<HTMLElement>('input, button[type="submit"]')?.focus();
    return () => {
      if (element.open && typeof element.close === 'function') element.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (prompt.mode === 'create') {
      if (password.length < 4) return setError(t('Use at least 4 characters.'));
      if (password !== verify) return setError("The passwords don't match.");
    } else if (prompt.mode === 'enter' && !password)
      return setError(t('Enter the password.'));
    setBusy(true);
    setError('');
    try {
      const failure = await prompt.submit(
        password,
        String(data.get('note-lock-hint') ?? ''),
      );
      if (failure) {
        setError(failure);
        setPassword('');
        setVerify('');
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : t('Something went wrong.'),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={dialog}
      className="confirm-dialog lock-dialog"
      aria-modal="true"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) prompt.cancel();
      }}
    >
      <form
        autoComplete="off"
        data-form-type="other"
        onSubmit={(event) => void submit(event)}
      >
        <LockIcon open={false} centered className="lock-dialog-icon" />
        <h2 id={heading}>{prompt.title}</h2>
        {prompt.mode === 'create' && (
          <p>
            {t(
              "One password locks all your notes, on every device. If you forget it, your locked notes can't be recovered.",
            )}
          </p>
        )}
        {prompt.attachments && <p>{ATTACHMENTS_NOTICE}</p>}
        <fieldset disabled={busy}>
          {prompt.mode !== 'confirm' && (
            <LockPasswordInput
              create={prompt.mode === 'create'}
              label={t('Password')}
              value={password}
              onChange={setPassword}
            />
          )}
          {prompt.mode === 'create' && (
            <>
              <LockPasswordInput
                create
                label={t('Verify password')}
                placeholder="Verify"
                value={verify}
                onChange={setVerify}
              />
              <input
                name="note-lock-hint"
                autoComplete="off"
                data-1p-ignore=""
                data-lpignore="true"
                aria-label={t('Hint (optional)')}
                placeholder={t('Hint (optional)')}
                maxLength={200}
              />
            </>
          )}
          {prompt.mode === 'enter' &&
            prompt.hint &&
            (showHint ? (
              <p className="lock-hint">Hint: {prompt.hint}</p>
            ) : (
              <button
                type="button"
                className="link-button"
                onClick={() => setShowHint(true)}
              >
                {t('Show hint')}
              </button>
            ))}
          {error && (
            <p role="alert" className="lock-error">
              {error}
            </p>
          )}
          <div className="confirm-dialog-actions">
            <button type="button" onClick={prompt.cancel}>
              {t('Cancel')}
            </button>
            <button type="submit" className="lock-primary">
              {busy
                ? t('Working…')
                : prompt.mode === 'enter'
                  ? 'OK'
                  : t('Lock Note')}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
};
