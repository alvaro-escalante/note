import { isId, isProfile, isToken, type TokenStore } from './token-store.js';
import type { Profile } from '../shared/contract.js';
import { t } from '../i18n/i18n.js';

export type DesktopAuth = {
  store: () => TokenStore;
  origin: () => string;
  profile: () => Profile | null;
  request(path: string, init: RequestInit): Promise<Response>;
  revoke(id: string, token: string): Promise<void>;
  login(input: unknown): Promise<{ id: string; email: string }>;
  logout(): Promise<void>;
};

// What every DesktopAuth does; each one made by newDesktopAuth() inherits it.
const desktopAuthPrototype: ThisType<DesktopAuth> &
  Pick<DesktopAuth, 'request' | 'revoke' | 'login' | 'logout'> = {
  request(path: string, init: RequestInit): Promise<Response> {
    if (!this.origin())
      return Promise.reject(new Error(t('Choose your notes server first.')));
    return fetch(new URL(path, this.origin()), {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    }).catch(() => {
      throw new Error(
        t(
          'Could not reach the notes server. Check your connection and server URL.',
        ),
      );
    });
  },

  async revoke(id: string, token: string): Promise<void> {
    const response = await this.request(`/auth/tokens/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok && response.status !== 401 && response.status !== 404)
      throw new Error(
        `Could not revoke the desktop token (HTTP ${response.status}).`,
      );
  },

  async login(input: unknown): Promise<{ id: string; email: string }> {
    if (
      !input ||
      typeof input !== 'object' ||
      !('email' in input) ||
      typeof input.email !== 'string' ||
      input.email.length > 254 ||
      !('password' in input) ||
      typeof input.password !== 'string' ||
      input.password.length > 1024
    )
      throw new Error('Invalid sign-in credentials.');
    const store = this.store();
    const previous = store.load();
    const response = await this.request('/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: input.email, password: input.password }),
    });
    if (response.status === 401)
      throw new Error(t('Invalid email or password.'));
    if (response.status === 429)
      throw new Error(t('Too many sign-in attempts. Try again in a minute.'));
    if (!response.ok)
      throw new Error(`Sign-in failed (HTTP ${response.status}).`);
    const { id, token } = await response.json();
    if (!isId(id) || !isToken(token))
      throw new Error('Invalid token response from the notes server.');
    try {
      const me = await this.request('/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const profile: unknown = me.ok ? await me.json() : null;
      if (!isProfile(profile))
        throw new Error('Could not read the signed-in profile.');
      if (previous) await this.revoke(previous.id, previous.token);
      store.save({
        id,
        token,
        profile: { id: profile.id, email: profile.email },
      });
      return { id: profile.id, email: profile.email };
    } catch (error) {
      try {
        await this.revoke(id, token);
      } catch {
        throw new Error(
          'Sign-in could not finish or revoke the new token. Review active tokens on the server.',
        );
      }
      throw error;
    }
  },

  async logout(): Promise<void> {
    const store = this.store();
    const credential = store.load();
    if (!credential) return;
    await this.revoke(credential.id, credential.token);
    store.clear();
  },
};

export const newDesktopAuth = (
  origin: () => string,
  store: () => TokenStore,
): DesktopAuth => {
  const auth: DesktopAuth = Object.create(desktopAuthPrototype);
  auth.origin = origin;
  auth.store = store;
  auth.profile = () => auth.store().load()?.profile ?? null;
  return auth;
};
