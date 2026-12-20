import type { NoteBody } from '@note/shared';
import { LockIcon } from './lock-icon.js';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import type { Note, NotesRepository } from '../../data/repository.js';
import { newDrafts, type Drafts } from '../editor/drafts.js';
import {
  lockBody,
  lockedTag,
  unlockBody,
  unlockKey,
  type LockVerifier,
} from './crypto.js';
import { LockPasswordInput } from './password-input.js';
import { lockSession } from './session.js';
import { t } from '../../shared/i18n/i18n.js';

/**
 * A locked note in the editor pane: a centred password field, then the
 * editor over the decrypted body, held in memory only. Edits are encrypted
 * before they reach the normal save path, so no plain text is stored or
 * synced. Hiding the app locks it again; the key stays while moving between
 * locked notes.
 */
export const LockedNote = ({
  note,
  verifier,
  repository,
  onSaved,
  children,
}: {
  note: Note;
  verifier?: LockVerifier;
  repository: Pick<NotesRepository, 'updateNote'>;
  onSaved: (note: Note) => void;
  children: (note: Note, drafts: Drafts) => ReactNode;
}) => {
  const [plain, setPlain] = useState<NoteBody>();
  const [key, setKey] = useState(lockSession.key);
  const keyRef = useRef(key);
  keyRef.current = key;
  // The key edits are saved with; it outlives a re-lock until they are saved.
  const saveKey = useRef(key);
  // Ciphertexts this note saved, to tell our own echoes from other devices.
  const own = useRef(new Set<string>());
  const saved = useRef(onSaved);
  saved.current = onSaved;
  const [drafts] = useState(() =>
    // No recovery prefix: drafts of a locked note never reach localStorage.
    newDrafts(
      {
        async updateNote(id, input, options) {
          const current = saveKey.current;
          if (!current || !input.body)
            throw new Error(t('This note is locked.'));
          const body = input.body as NoteBody;
          const locked = await lockBody(current, id, body);
          own.current.add(lockedTag(locked)!);
          const result = await repository.updateNote(
            id,
            { body: locked, editedAt: input.editedAt },
            options,
          );
          saved.current(result);
          if (lockedTag(result.body) === lockedTag(locked))
            return { ...result, body, bodyHash: '' };
          // Another device's newer edit won: show that one.
          return {
            ...result,
            body: await unlockBody(current, id, result.body),
            bodyHash: '',
          };
        },
      } as NotesRepository,
      () => {},
    ),
  );

  // The ciphertext now on screen, decrypted.
  const shown = useRef<string | undefined>(undefined);
  // Decrypt when the stored ciphertext changes, unless it is our own save.
  // Keyed on the ciphertext, not the decrypted body: depending on that
  // re-ran this effect after every decrypt, in a loop that froze the app.
  useEffect(() => {
    if (!key) {
      shown.current = undefined;
      return;
    }
    const tag = lockedTag(note.body);
    if (tag && shown.current && (tag === shown.current || own.current.has(tag)))
      return;
    let cancelled = false;
    unlockBody(key, note.id, note.body).then(
      (body) => {
        if (cancelled) return;
        shown.current = tag;
        setPlain(body);
      },
      () => {
        // The key no longer opens this note (password changed elsewhere).
        if (cancelled) return;
        lockSession.clear();
        setKey(undefined);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key, note.id, note.body]);

  // Lock again on hiding the app, closing the window or the lock button:
  // save pending edits (encrypted), then drop the text and the key. Leaving
  // for another locked note keeps the key.
  useEffect(() => {
    const relock = () => {
      lockSession.clear();
      setPlain(undefined);
      setKey(undefined);
      keyRef.current = undefined;
      const used = saveKey.current;
      void drafts.flushAll().finally(() => {
        if (saveKey.current === used && !keyRef.current)
          saveKey.current = undefined;
      });
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden' && keyRef.current) relock();
    };
    const unload = (event: BeforeUnloadEvent) => {
      if (!drafts.hasPending()) return;
      void drafts.flushAll();
      event.preventDefault();
      event.returnValue = true;
    };
    const unregister = lockSession.register(drafts.flushAll);
    const unrelock = lockSession.onRelock(relock);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', relock);
    window.addEventListener('beforeunload', unload);
    return () => {
      unregister();
      unrelock();
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', relock);
      window.removeEventListener('beforeunload', unload);
      // The key stays: one password opens every locked note until a note
      // that is not locked is opened (see EditorContent) or one is locked
      // again.
      // The save key outlives the component just long enough to save.
      void drafts.flushAll().finally(() => {
        saveKey.current = undefined;
      });
    };
  }, [drafts]);

  const unlocked = useMemo(
    () => (key && plain ? { ...note, body: plain, bodyHash: '' } : undefined),
    [key, plain, note],
  );
  const showing = unlocked !== undefined;
  useEffect(() => {
    if (!showing) return;
    lockSession.show(note.id);
    return () => lockSession.show(undefined);
  }, [showing, note.id]);
  if (unlocked) return children(unlocked, drafts);
  if (key) return null;
  return (
    <PasswordScreen
      verifier={verifier}
      unlock={(next) => {
        lockSession.set(next);
        saveKey.current = next;
        setKey(next);
      }}
    />
  );
};

const PasswordScreen = ({
  verifier,
  unlock,
}: {
  verifier?: LockVerifier;
  unlock: (key: CryptoKey) => void;
}) => {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showHint, setShowHint] = useState(false);
  // Held only here: a fresh screen (each re-lock) starts empty.
  const [password, setPassword] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!verifier) return;
    if (!password) return setError(t('Enter the password.'));
    setBusy(true);
    setError('');
    const key = await unlockKey(verifier, password).catch(() => undefined);
    setBusy(false);
    setPassword('');
    if (key) unlock(key);
    else {
      setError(t('Wrong password. Try again.'));
      input.current?.focus();
    }
  };
  return (
    <form
      className="locked-note"
      aria-label={t('Locked note')}
      autoComplete="off"
      data-form-type="other"
      onSubmit={(event) => void submit(event)}
    >
      <LockIcon open={false} centered className="locked-note-icon" />
      <h2>{t('This note is locked.')}</h2>
      {verifier ? (
        <>
          <p>{t('Enter the note password to view this note.')}</p>
          <LockPasswordInput
            inputRef={input}
            label={t('Note password')}
            value={password}
            onChange={setPassword}
            disabled={busy}
          />
          {error && (
            <p role="alert" className="lock-error">
              {error}
            </p>
          )}
          {verifier.hint &&
            (showHint ? (
              <p className="lock-hint">Hint: {verifier.hint}</p>
            ) : (
              <button
                type="button"
                className="link-button"
                onClick={() => setShowHint(true)}
              >
                {t('Show hint')}
              </button>
            ))}
          {/* Shown once a password is typed; its space is kept, so nothing
              moves. Enter in the field still submits. */}
          <button
            type="submit"
            className="lock-primary"
            data-shown={password !== '' || busy}
            aria-hidden={password === '' && !busy}
            tabIndex={password === '' && !busy ? -1 : undefined}
            disabled={busy}
          >
            {busy ? t('Unlocking…') : t('View Note')}
          </button>
        </>
      ) : (
        <p>{t("The lock password hasn't synced to this device yet.")}</p>
      )}
    </form>
  );
};
