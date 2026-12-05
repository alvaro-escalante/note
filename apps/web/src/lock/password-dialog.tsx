import { Lock } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';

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
export function LockPasswordDialog({ prompt }: { prompt: LockPrompt }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showHint, setShowHint] = useState(false);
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
    const password = String(data.get('password') ?? '');
    if (prompt.mode === 'create') {
      if (password.length < 4) return setError('Use at least 4 characters.');
      if (password !== String(data.get('verify') ?? ''))
        return setError("The passwords don't match.");
    } else if (prompt.mode === 'enter' && !password)
      return setError('Enter the password.');
    setBusy(true);
    setError('');
    try {
      const failure = await prompt.submit(
        password,
        String(data.get('hint') ?? ''),
      );
      if (failure) setError(failure);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Something went wrong.',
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
      <form onSubmit={(event) => void submit(event)}>
        <Lock className="lock-dialog-icon" aria-hidden="true" />
        <h2 id={heading}>{prompt.title}</h2>
        {prompt.mode === 'create' && (
          <p>
            One password locks all your notes, on every device. If you forget
            it, your locked notes can't be recovered.
          </p>
        )}
        {prompt.attachments && <p>{ATTACHMENTS_NOTICE}</p>}
        <fieldset disabled={busy}>
          {prompt.mode !== 'confirm' && (
            <input
              name="password"
              type="password"
              autoComplete={
                prompt.mode === 'create' ? 'new-password' : 'current-password'
              }
              aria-label="Password"
              placeholder="Password"
            />
          )}
          {prompt.mode === 'create' && (
            <>
              <input
                name="verify"
                type="password"
                autoComplete="new-password"
                aria-label="Verify password"
                placeholder="Verify"
              />
              <input
                name="hint"
                aria-label="Hint (optional)"
                placeholder="Hint (optional)"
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
                Show hint
              </button>
            ))}
          {error && (
            <p role="alert" className="lock-error">
              {error}
            </p>
          )}
          <div className="confirm-dialog-actions">
            <button type="button" onClick={prompt.cancel}>
              Cancel
            </button>
            <button type="submit" className="lock-primary">
              {busy ? 'Working…' : prompt.mode === 'enter' ? 'OK' : 'Lock Note'}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
