import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import branding from '../shared/branding.json' with { type: 'json' };
import type { Profile } from '../shared/contract.js';

export interface Credential {
  id: string;
  token: string;
  profile: Profile;
}

interface Encryption {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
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

export const isMissing = (error: unknown) => {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
};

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

export class TokenStore {
  private cached: Credential | null | undefined;
  constructor(
    private readonly path: string,
    private readonly encryption: Encryption,
  ) {}

  load(): Credential | undefined {
    if (this.cached !== undefined) return this.cached ?? undefined;
    let bytes: Buffer;
    try {
      bytes = readFileSync(this.path);
    } catch (error) {
      if (isMissing(error)) {
        this.cached = null;
        return undefined;
      }
      throw error;
    }
    if (!this.encryption.isEncryptionAvailable()) {
      console.warn(
        'Desktop credential unavailable while the Keychain is locked.',
      );
      return undefined;
    }
    try {
      const value = JSON.parse(this.encryption.decryptString(bytes));
      if (
        value &&
        isId(value.id) &&
        isToken(value.token) &&
        isProfile(value.profile)
      )
        return (this.cached = value);
    } catch {
      console.warn(
        'Could not decrypt the desktop credential. Sign in again to resume sync.',
      );
      return undefined;
    }
    console.warn(
      'The saved desktop credential is invalid. Sign in again to resume sync.',
    );
    this.cached = null;
    return undefined;
  }

  save(value: Credential) {
    // If the Keychain refuses safeStorage (e.g. a rebuilt ad-hoc app whose new
    // code identity is not yet allowed), keep the sign-in for this run only.
    // Never write it unencrypted, and leave any saved credential file alone.
    if (!this.encryption.isEncryptionAvailable()) {
      console.warn(
        `Keychain unavailable: ${branding.APP_NAME} stays signed in until it quits.`,
      );
      this.cached = value;
      return;
    }
    writePrivate(
      this.path,
      this.encryption.encryptString(JSON.stringify(value)),
    );
    this.cached = value;
  }

  clear() {
    rmSync(this.path, { force: true });
    this.cached = null;
  }
}
