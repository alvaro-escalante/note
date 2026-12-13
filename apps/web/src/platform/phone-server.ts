import { t } from '../shared/i18n/i18n.js';

/**
 * The Android app's notes server: the one built in, or the one chosen on the
 * sign-in screen. Kept in this device's storage; the local copy of the notes
 * is kept per server, so changing it reloads the app.
 */
const key = 'note.server';

/** A debug build can point elsewhere with VITE_NOTE_SERVER. */
export const builtInServer = new URL(
  import.meta.env.VITE_NOTE_SERVER || 'https://notes.alvaro-naves.net',
).origin;

/** An HTTPS origin (HTTP only on loopback), with no path or credentials. */
export const parseServer = (value: string) => {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(t('Enter a valid server URL.'));
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw new Error(
      t(
        'Use an HTTPS server URL without a path, query or credentials. HTTP is allowed only on loopback.',
      ),
    );
  return url.origin;
};

export const phoneServer = () => {
  try {
    return parseServer(localStorage.getItem(key) ?? builtInServer);
  } catch {
    return builtInServer;
  }
};

/** Saves the chosen server; the built-in one is stored as no choice. */
export const savePhoneServer = (value: string) => {
  const origin = parseServer(value);
  if (origin === builtInServer) localStorage.removeItem(key);
  else localStorage.setItem(key, origin);
};
