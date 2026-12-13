import { readFileSync } from 'node:fs';
import type { Preferences } from '../shared/contract.js';
import { isMissing } from '../auth/token-store.js';
import { t } from '../i18n/i18n.js';

export const parseOrigin = (value: string) => {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(t('Enter a valid server URL.'));
  }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw new Error(
      'Use an HTTPS server URL without a path, query or credentials. HTTP is allowed only on loopback.',
    );
  return url.origin;
};

/**
 * The server a new install starts with: NOTE_SERVER from the repository's
 * .env when the app was built (scripts/default-server.mjs). Empty without
 * one, so the sign-in screen asks for it.
 */
const builtInServer = () => {
  try {
    const { origin } = JSON.parse(
      readFileSync(
        new URL('../shared/default-server.json', import.meta.url),
        'utf8',
      ),
    ) as { origin?: unknown };
    return typeof origin === 'string' && origin ? parseOrigin(origin) : '';
  } catch {
    return '';
  }
};

export const defaults: Preferences = {
  apiOrigin: builtInServer(),
  shortcut: 'Command+Option+N',
  launchAtLogin: false,
  runInMenuBar: false,
  downloadFolder: '',
  askWhereToSave: false,
  autoUpdate: false,
};

export const parsePreferences = (value: unknown): Preferences => {
  if (
    !value ||
    typeof value !== 'object' ||
    !('apiOrigin' in value) ||
    typeof value.apiOrigin !== 'string' ||
    !('shortcut' in value) ||
    typeof value.shortcut !== 'string' ||
    !('launchAtLogin' in value) ||
    typeof value.launchAtLogin !== 'boolean' ||
    !('runInMenuBar' in value) ||
    typeof value.runInMenuBar !== 'boolean'
  )
    throw new Error('Invalid desktop preferences.');
  const shortcut = value.shortcut.trim();
  const keys = shortcut.split('+');
  const modifiers = keys.slice(0, -1).map((key) => key.toLowerCase());
  if (
    shortcut &&
    (modifiers.length < 2 ||
      new Set(modifiers).size !== modifiers.length ||
      modifiers.some(
        (key) => !['command', 'control', 'option', 'shift'].includes(key),
      ) ||
      !/^(?:[a-z0-9]|F(?:[1-9]|1\d|2[0-4]))$/i.test(keys.at(-1) ?? ''))
  )
    throw new Error(
      'Use two or more of Command, Option, Control and Shift, followed by a letter, digit or F-key (or leave blank).',
    );
  // Download choices came later: older preference files do not have them.
  const downloadFolder =
    'downloadFolder' in value ? value.downloadFolder : defaults.downloadFolder;
  const askWhereToSave =
    'askWhereToSave' in value ? value.askWhereToSave : defaults.askWhereToSave;
  if (
    typeof downloadFolder !== 'string' ||
    (downloadFolder && !downloadFolder.startsWith('/')) ||
    downloadFolder.length > 4096 ||
    typeof askWhereToSave !== 'boolean'
  )
    throw new Error('Invalid download settings.');
  const autoUpdate =
    'autoUpdate' in value ? value.autoUpdate : defaults.autoUpdate;
  if (typeof autoUpdate !== 'boolean')
    throw new Error('Invalid update settings.');
  return {
    // Empty until a server is chosen on the sign-in screen.
    apiOrigin: value.apiOrigin && parseOrigin(value.apiOrigin),
    shortcut,
    launchAtLogin: value.launchAtLogin,
    runInMenuBar: value.runInMenuBar,
    downloadFolder,
    askWhereToSave,
    autoUpdate,
  };
};

export const loadPreferences = (path: string): Preferences => {
  try {
    return parsePreferences(JSON.parse(readFileSync(path, 'utf8')));
  } catch (error) {
    if (isMissing(error)) return defaults;
    throw new Error('Could not read desktop preferences.', { cause: error });
  }
};
