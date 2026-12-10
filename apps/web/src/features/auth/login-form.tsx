import branding from '../../../../desktop/src/shared/branding.json' with { type: 'json' };
import { useMutation } from '@tanstack/react-query';
import { Lock, Mail } from 'lucide-react';
import { desktop } from '../../platform/desktop.js';
import { DesktopUpdateBanner } from '../../platform/desktop-update.js';
import { t } from '../../shared/i18n/i18n.js';
import { DesktopServerField } from '../settings/mac-settings.js';
import { useRepository } from '../../data/hooks/use-repository.js';
import { useDarkSystemBars } from '../../platform/hooks/use-dark-system-bars.js';
import { errorText } from '../../shared/errors.js';

export const LoginForm = ({
  onLogin,
  full = false,
}: {
  onLogin: (
    user: Awaited<ReturnType<ReturnType<typeof useRepository>['me']>>,
  ) => void;
  /** The sign-in screen; otherwise a compact form inside the workspace. */
  full?: boolean;
}) => {
  const repo = useRepository();
  useDarkSystemBars(full);
  const login = useMutation({
    mutationFn: (input: Parameters<typeof repo.login>[0]) => repo.login(input),
    onSuccess: onLogin,
  });
  return (
    <main className={full ? 'login login-screen' : 'login'}>
      {full && desktop && <DesktopUpdateBanner />}
      <form
        className={full ? 'login-card' : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          login.mutate({
            email: String(data.get('email')),
            password: String(data.get('password')),
          });
        }}
      >
        {full ? (
          <>
            <h1 className="login-brand">
              <img
                className="login-logo"
                src="/icon-192.png"
                alt=""
                width={56}
                height={56}
              />
              {branding.APP_NAME}
            </h1>
            <p className="login-lede">{t('Sign in to your notes')}</p>
          </>
        ) : null}
        <label className="login-field">
          {full && <Mail aria-hidden="true" />}
          <span className={full ? 'sr-only' : undefined}>
            {t('Email')}
          </span>{' '}
          <input
            required
            name="email"
            type="email"
            autoComplete="username"
            placeholder={full ? t('Email address') : undefined}
          />
        </label>
        <label className="login-field">
          {full && <Lock aria-hidden="true" />}
          <span className={full ? 'sr-only' : undefined}>
            {t('Password')}
          </span>{' '}
          <input
            required
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder={full ? t('Password') : undefined}
          />
        </label>
        <button className="login-submit" disabled={login.isPending}>
          {login.isPending && full ? t('Signing in…') : t('Sign in')}
        </button>
        {login.isError && (
          <p className="login-error" role="alert">
            {errorText(login.error)}
          </p>
        )}
      </form>
      {full && desktop && <DesktopServerField />}
    </main>
  );
};
