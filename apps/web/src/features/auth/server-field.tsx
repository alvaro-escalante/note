import { useState } from 'react';
import { Globe, Pencil } from 'lucide-react';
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
      <div className="login-server">
        <button
          type="button"
          className="login-server-pill"
          title={server.origin}
          onClick={() => setEditing(true)}
        >
          <Globe aria-hidden="true" />
          <span className="login-server-host">{host}</span>
          <span className="login-server-change">
            <Pencil aria-hidden="true" />
            {t('Change…')}
          </span>
        </button>
      </div>
    );
  }
  return (
    <form
      className="login-server login-server-form"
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
      {!chosen && (
        <p className="login-server-title">{t('Choose your notes server')}</p>
      )}
      <label className="login-server-field">
        <Globe aria-hidden="true" />
        <span className="sr-only">{t('Server URL')}</span>
        <input
          required
          name="server"
          type="url"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          defaultValue={server.origin}
          placeholder="https://notes.example.com"
          autoFocus={chosen}
        />
      </label>
      <div className="login-server-actions">
        {chosen && (
          <button
            type="button"
            className="login-server-cancel"
            onClick={() => {
              setError('');
              setEditing(false);
            }}
          >
            {t('Cancel')}
          </button>
        )}
        <button type="submit" className="login-server-save">
          {t('Save')}
        </button>
      </div>
      {error && (
        <p className="login-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
};
