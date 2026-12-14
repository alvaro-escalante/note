import { App } from '@capacitor/app';
import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';

export interface Profile {
  id: string;
  email: string;
}
interface Credential {
  origin: string;
  id: string;
  token: string;
  profile: Profile;
}

const key = 'note.credential';
const isId = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const isToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const isProfile = (value: unknown): value is Profile =>
  !!value &&
  typeof value === 'object' &&
  'id' in value &&
  typeof value.id === 'string' &&
  'email' in value &&
  typeof value.email === 'string';

const httpError = (status: number, message: string) =>
  Object.assign(new Error(message), { status });

const load = async (origin: string): Promise<Credential | undefined> => {
  try {
    const { value } = await SecureStoragePlugin.get({ key });
    const parsed: unknown = JSON.parse(value);
    if (
      parsed &&
      typeof parsed === 'object' &&
      'origin' in parsed &&
      parsed.origin === origin &&
      'id' in parsed &&
      isId(parsed.id) &&
      'token' in parsed &&
      isToken(parsed.token) &&
      'profile' in parsed &&
      isProfile(parsed.profile)
    )
      return parsed as Credential;
  } catch {
    /* No stored credential. */
  }
};

const request = (origin: string, path: string, init: RequestInit) =>
  fetch(new URL(path, origin), {
    ...init,
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  }).catch(() => {
    throw httpError(
      0,
      'Could not reach the notes server. Check your connection.',
    );
  });

const revoke = (credential: Credential) =>
  request(credential.origin, `/auth/tokens/${credential.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${credential.token}` },
  }).catch(() => undefined);

/**
 * Sign-in for the Android app. The bearer token lives in the Android
 * Keystore-backed secure storage; the profile is read locally so the app
 * opens offline.
 */
export const startMobile = async (options: {
  /** The notes server, chosen on the sign-in screen or built in. */
  origin: string;
  setApiTarget(target?: { origin: string; token: string }): void;
  unauthorized(message: string): Error;
  /** Returns false when there is nothing left to go back to. */
  back(): boolean;
}) => {
  const { origin } = options;
  let credential = await load(origin);
  const apply = () =>
    options.setApiTarget(
      credential ? { origin, token: credential.token } : undefined,
    );
  apply();

  void App.addListener('backButton', () => {
    if (!options.back()) void App.minimizeApp();
  });

  const auth = {
    async me() {
      if (!credential) throw options.unauthorized('Sign in to open your notes');
      return credential.profile;
    },
    async login(input: { email: string; password: string }) {
      if (!origin) throw httpError(0, 'Choose your notes server first.');
      const response = await request(origin, '/auth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: input.email, password: input.password }),
      });
      if (response.status === 401)
        throw httpError(401, 'Invalid email or password.');
      if (response.status === 429)
        throw httpError(429, 'Too many sign-in attempts. Try again later.');
      if (!response.ok)
        throw httpError(
          response.status,
          `Sign-in failed (HTTP ${response.status}).`,
        );
      const { id, token } = (await response.json()) as Record<string, unknown>;
      if (!isId(id) || !isToken(token))
        throw new Error('Invalid token response from the notes server.');
      const next: Omit<Credential, 'profile'> = { origin, id, token };
      const me = await request(origin, '/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const profile: unknown = me.ok ? await me.json() : null;
      if (!isProfile(profile)) {
        await revoke({ ...next, profile: { id: '', email: '' } });
        throw new Error('Could not read the signed-in profile.');
      }
      const previous = credential;
      credential = {
        ...next,
        profile: { id: profile.id, email: profile.email },
      };
      await SecureStoragePlugin.set({ key, value: JSON.stringify(credential) });
      apply();
      if (previous) void revoke(previous);
      return credential.profile;
    },
    async logout() {
      const previous = credential;
      credential = undefined;
      apply();
      await SecureStoragePlugin.remove({ key }).catch(() => undefined);
      // Signing out works offline; the token is revoked when reachable.
      if (previous) void revoke(previous);
    },
  };
  return {
    auth,
    database: `notex-mobile:${origin}`,
    /** Light bar icons over a dark screen or theme, dark icons otherwise. */
    systemBars(dark: boolean) {
      void SystemBars.setStyle({
        style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
      }).catch(() => {});
    },
  };
};
