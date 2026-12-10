import { es } from './i18n-es.js';

/**
 * Interface language follows the system language: Spanish when the first
 * preferred language is Spanish, otherwise English. English source strings are
 * the keys, so anything without a translation falls back to English.
 */
type Locale = 'en' | 'es';

const systemLocale = (): Locale => {
  if (typeof navigator === 'undefined') return 'en';
  const preferred = navigator.languages?.length
    ? navigator.languages
    : [navigator.language];
  return preferred[0]?.toLowerCase().startsWith('es') ? 'es' : 'en';
};

export const locale: Locale = systemLocale();

const dictionary: Record<string, string> | undefined =
  locale === 'es' ? es : undefined;

/**
 * Translates an English UI string. `{name}` placeholders are filled from
 * `values`.
 */
export const t = (text: string, values?: Record<string, string | number>) => {
  const out = dictionary?.[text] ?? text;
  return values
    ? out.replace(/\{(\w+)\}/g, (match, name: string) =>
        name in values ? String(values[name]) : match,
      )
    : out;
};

export const applyLanguage = () => {
  document.documentElement.lang = locale;
};
