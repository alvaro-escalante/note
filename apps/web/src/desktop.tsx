import { Settings } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  DesktopSettings,
  Preferences,
} from '../../desktop/src/contract.js';
import { ApiError, type NotesRepository } from './data/repository.js';

export const desktop = window.notexDesktop;

export const desktopAuth =
  desktop &&
  ({
    async me() {
      const profile = await desktop!.profile();
      if (!profile) throw new ApiError(401, 'Sign in to open local notes');
      return profile;
    },
    login: desktop.login,
    logout: desktop.logout,
  } satisfies Pick<NotesRepository, 'me' | 'login' | 'logout'>);

// The menu bar's Preferences… (⌘,) opens this dialog. The sign-in screen
// also shows a button for it, to set the server before signing in.
export function DesktopPreferences({ button = true }: { button?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [settings, setSettings] = useState<DesktopSettings>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const open = () => {
    if (!desktop || !dialog.current || dialog.current.open) return;
    setSettings(undefined);
    setError('');
    dialog.current.showModal();
    void desktop
      .settings()
      .then(setSettings, (error: Error) => setError(error.message));
  };
  useEffect(
    () =>
      desktop?.onCommand((command) => {
        if (command === 'preferences') open();
      }),
    [],
  );
  if (!desktop) return null;

  const save = async (data: FormData) => {
    const next: Preferences = {
      apiOrigin: settings!.signedIn
        ? settings!.apiOrigin
        : String(data.get('server')),
      shortcut: String(data.get('shortcut')),
      launchAtLogin: data.has('login-item'),
      runInMenuBar: data.has('tray'),
      // Set in Settings > Downloads; kept as they are here.
      downloadFolder: settings!.downloadFolder,
      askWhereToSave: settings!.askWhereToSave,
    };
    setBusy(true);
    setError('');
    try {
      const saved = await desktop.saveSettings(next);
      if (saved.apiOrigin !== settings!.apiOrigin)
        window.location.replace('/app');
      else dialog.current?.close();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not save preferences.',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {button && (
        <button type="button" className="menu-item" onClick={open}>
          <Settings aria-hidden="true" />
          Preferences…
        </button>
      )}
      <dialog
        ref={dialog}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <form
          className="desktop-preferences"
          onSubmit={(event) => {
            event.preventDefault();
            void save(new FormData(event.currentTarget));
          }}
        >
          <h2>Desktop preferences</h2>
          {settings && (
            <fieldset disabled={busy}>
              <label>
                API server URL
                <input
                  name="server"
                  type="url"
                  required
                  defaultValue={settings.apiOrigin}
                  disabled={settings.signedIn}
                />
              </label>
              {settings.signedIn && (
                <p>
                  Sign out to change the server. Local notes are kept separately
                  for each server.
                </p>
              )}
              <label>
                Global quick-note shortcut
                <input name="shortcut" defaultValue={settings.shortcut} />
              </label>
              <p>Example: Command+Option+N. Leave blank to disable.</p>
              {settings.shortcutWarning && (
                <p role="status">{settings.shortcutWarning}</p>
              )}
              <label>
                <input
                  name="login-item"
                  type="checkbox"
                  defaultChecked={settings.launchAtLogin}
                />{' '}
                Launch at login
              </label>
              <label>
                <input
                  name="tray"
                  type="checkbox"
                  defaultChecked={settings.runInMenuBar}
                />{' '}
                Keep running in the menu bar when the window closes
              </label>
            </fieldset>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="inline-form">
            <button
              type="button"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Close
            </button>
            {settings && <button disabled={busy}>Save preferences</button>}
          </div>
        </form>
      </dialog>
    </>
  );
}
