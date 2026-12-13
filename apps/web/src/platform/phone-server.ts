import { t } from '../shared/i18n/i18n.js';

/**
 * The Android app's notes server: the one chosen on the sign-in screen, or
 * the one the build was made with (NOTE_SERVER in the repository's .env).
 * Empty when neither is set, so a fresh install asks for it. Kept in this device's storage; the local copy of the notes
 * is kept per server, so changing it reloads the app.
 */
const key = 'note.server';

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

const parseOrEmpty = (value: string) => {
  try {
    return parseServer(value);
  } catch {
    return '';
  }
};

export const builtInServer = parseOrEmpty(
  import.meta.env.VITE_NOTE_SERVER ?? '',
);

export const phoneServer = () =>
  parseOrEmpty(localStorage.getItem(key) ?? '') || builtInServer;

/** Saves the chosen server; the built-in one is stored as no choice. */
export const savePhoneServer = (value: string) => {
  const origin = parseServer(value);
  if (origin === builtInServer) localStorage.removeItem(key);
  else localStorage.setItem(key, origin);
};
