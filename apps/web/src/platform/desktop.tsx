import { ApiError, type NotesRepository } from '../data/repository.js';
import { t } from '../shared/i18n/i18n.js';

export const desktop = window.notexDesktop;

export const desktopAuth =
  desktop &&
  ({
    async me() {
      const profile = await desktop!.profile();
      if (!profile) throw new ApiError(401, t('Sign in to open local notes'));
      return profile;
    },
    login: desktop.login,
    logout: desktop.logout,
  } satisfies Pick<NotesRepository, 'me' | 'login' | 'logout'>);
