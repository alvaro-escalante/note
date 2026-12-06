import { isId, isProfile, isToken, TokenStore } from './token-store.js';
import { t } from './i18n.js';

export class DesktopAuth {
  constructor(
    private readonly origin: () => string,
    private readonly store: () => TokenStore,
  ) {}

  profile = () => this.store().load()?.profile ?? null;

  private request(path: string, init: RequestInit) {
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
  }

  private async revoke(id: string, token: string) {
    const response = await this.request(`/auth/tokens/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok && response.status !== 401 && response.status !== 404)
      throw new Error(
        `Could not revoke the desktop token (HTTP ${response.status}).`,
      );
  }

  async login(input: unknown) {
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
    store.requireEncryption();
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
  }

  async logout() {
    const store = this.store();
    const credential = store.load();
    if (!credential) return;
    await this.revoke(credential.id, credential.token);
    store.clear();
  }
}
