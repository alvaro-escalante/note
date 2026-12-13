import { useState } from 'react';
import { t } from '../../shared/i18n/i18n.js';
import { useServerChoice } from './hooks/use-server-choice.js';

/**
 * Sign-in screen of the Mac and Android apps: which notes server this app
 * uses. Changing it saves the address and reloads, so the local copy opens
 * for that server.
 */
export const ServerField = () => {
  const server = useServerChoice();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  if (!server) return null;
  // A fresh install has no server yet: ask for it straight away.
  const chosen = !!server.origin;
  if (chosen && !editing) {
    const host = new URL(server.origin).host;
    return (
      <p className="login-server">
        {t('Server: {host}', { host })}{' '}
        <button type="button" onClick={() => setEditing(true)}>
          {t('Change…')}
        </button>
      </p>
    );
  }
  return (
    <form
      className="login-server"
      onSubmit={(event) => {
        event.preventDefault();
        const value = String(new FormData(event.currentTarget).get('server'));
        setError('');
        server.save(value).then(
          () => location.reload(),
          (reason: unknown) =>
            setError(
              reason instanceof Error
                ? reason.message
                : t('Could not save settings.'),
            ),
        );
      }}
    >
      {!chosen && <span>{t('Choose your notes server')} </span>}
      <label>
        <span className="sr-only">{t('Server URL')}</span>
        <input
          required
          name="server"
          type="url"
          defaultValue={server.origin}
          placeholder="https://notes.example.com"
          autoFocus={chosen}
        />
      </label>{' '}
      <button type="submit">{t('Save')}</button>
      {chosen && (
        <>
          {' '}
          <button type="button" onClick={() => setEditing(false)}>
            {t('Cancel')}
          </button>
        </>
      )}
      {error && (
        <p className="login-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
};
