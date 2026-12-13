import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { Profile } from '../shared/contract.js';

export interface Credential {
  id: string;
  token: string;
  profile: Profile;
}

export const writePrivate = (path: string, value: string | Buffer) => {
  const tmp = `${path}.tmp`;
  rmSync(tmp, { force: true });
  try {
    writeFileSync(tmp, value, { mode: 0o600, flag: 'wx' });
    renameSync(tmp, path);
  } finally {
    rmSync(tmp, { force: true });
  }
};

export const isMissing = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';

export const isId = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
export const isToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
export const isProfile = (value: unknown): value is Profile =>
  !!value &&
  typeof value === 'object' &&
  'id' in value &&
  isId(value.id) &&
  'email' in value &&
  typeof value.email === 'string';

export type TokenStore = {
  path: string;
  cached: Credential | null | undefined;
  load(): Credential | undefined;
  save(value: Credential): void;
  clear(): void;
};

const isCredential = (value: unknown): value is Credential =>
  !!value &&
  typeof value === 'object' &&
  'id' in value &&
  isId(value.id) &&
  'token' in value &&
  isToken(value.token) &&
  'profile' in value &&
  isProfile(value.profile);

// The sign-in is a JSON file only this user can read (0600) in the app's
// data folder, not in the macOS Keychain: an ad-hoc signed app changes its
// signature with every build, and the Keychain then asks for the password.
// What every TokenStore does; each one made by newTokenStore() inherits it.
const tokenStorePrototype: ThisType<TokenStore> &
  Pick<TokenStore, 'load' | 'save' | 'clear'> = {
  load(): Credential | undefined {
    if (this.cached !== undefined) return this.cached ?? undefined;
    let text: string;
    try {
      text = readFileSync(this.path, 'utf8');
    } catch (error) {
      if (isMissing(error)) {
        this.cached = null;
        return undefined;
      }
      throw error;
    }
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      // A credential from before, encrypted with the Keychain: sign in once.
      value = undefined;
    }
    if (isCredential(value)) return (this.cached = value);
    console.warn(
      'The saved desktop credential is unreadable. Sign in again to resume sync.',
    );
    this.cached = null;
    return undefined;
  },

  save(value: Credential): void {
    writePrivate(this.path, JSON.stringify(value));
    this.cached = value;
  },

  clear(): void {
    rmSync(this.path, { force: true });
    this.cached = null;
  },
};

export const newTokenStore = (path: string): TokenStore => {
  const store: TokenStore = Object.create(tokenStorePrototype);
  store.path = path;
  return store;
};
