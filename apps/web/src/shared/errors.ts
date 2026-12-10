import { ApiError } from '../data/repository.js';
import { t } from './i18n/i18n.js';

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : t('Something went wrong.');

export const unauthorized = (error: unknown) =>
  error instanceof ApiError && error.status === 401;
