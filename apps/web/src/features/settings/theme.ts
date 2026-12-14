import { desktop } from '../../platform/desktop.js';
import { setThemeSystemBars } from '../../platform/system-bars.js';

/**
 * Light or dark theme. System follows the device. The choice is synced with
 * the other settings, and each device keeps a copy so it applies before the
 * first render (main.tsx) without waiting for the settings to load.
 * The styles read :root[data-theme], which is always 'light' or 'dark'.
 */
export const themes = ['system', 'light', 'dark'] as const;

export type Theme = (typeof themes)[number];

const key = 'notex:theme';
// The browser, Mac and Android top bar colours: the note paper (base.css).
const paper = { light: '#ffffff', dark: '#202020' } as const;
const listeners = new Set<(dark: boolean) => void>();
let current: Theme = 'system';
let systemDark: MediaQueryList | undefined;

export const isTheme = (value: unknown): value is Theme =>
  themes.some((theme) => theme === value);

export const readTheme = (): Theme => {
  try {
    const stored = localStorage.getItem(key);
    return isTheme(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
};

/** Whether the app is drawn dark now. */
export const isDark = () => document.documentElement.dataset.theme === 'dark';

/** Calls back when the app turns light or dark; returns the unsubscribe. */
export const onThemeChange = (listener: (dark: boolean) => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const resolve = () =>
  current === 'dark' || (current === 'system' && !!systemDark?.matches);

const render = () => {
  const dark = resolve();
  if (dark === isDark() && document.documentElement.dataset.theme) return;
  const name = dark ? 'dark' : 'light';
  document.documentElement.dataset.theme = name;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', paper[name]);
  setThemeSystemBars(dark);
  for (const listener of listeners) listener(dark);
};

export const applyTheme = (theme: Theme) => {
  current = theme;
  if (!systemDark && typeof window.matchMedia === 'function') {
    systemDark = window.matchMedia('(prefers-color-scheme: dark)');
    systemDark.addEventListener('change', render);
  }
  // The Mac window chrome and its sidebar material follow the same choice.
  desktop?.setTheme?.(theme);
  render();
};

/** Applies a choice and keeps it on this device for the next launch. */
export const keepTheme = (theme: Theme) => {
  try {
    localStorage.setItem(key, theme);
  } catch {
    // Storage unavailable: the theme still applies for this session.
  }
  applyTheme(theme);
};
