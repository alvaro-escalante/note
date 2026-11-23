import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { Profile } from './contract.js';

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

export function writePrivate(path: string, value: string | Buffer) {
  const tmp = `${path}.tmp`;
  rmSync(tmp, { force: true });
  try {
    writeFileSync(tmp, value, { mode: 0o600, flag: 'wx' });
    renameSync(tmp, path);
  } finally {
    rmSync(tmp, { force: true });
  }
}

export function isMissing(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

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

  requireEncryption() {
    if (!this.encryption.isEncryptionAvailable())
      throw new Error('Unlock the macOS Keychain to use notex.');
  }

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
    this.requireEncryption();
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
      throw new Error(
        'Could not decrypt the desktop credential. Check the macOS Keychain.',
      );
    }
    throw new Error('The saved desktop credential is invalid.');
  }

  save(value: Credential) {
    this.requireEncryption();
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
