import { t } from './i18n/i18n.js';
import { isApiError } from '../data/repository.js';

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : t('Something went wrong.');

export const unauthorized = (error: unknown) =>
  isApiError(error) && error.status === 401;
