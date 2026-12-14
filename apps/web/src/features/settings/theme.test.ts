import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyTheme,
  isDark,
  keepTheme,
  onThemeChange,
  readTheme,
} from './theme.js';

// One device setting for the whole file: theme.ts reads the query once.
const listeners = new Set<() => void>();
const query = {
  matches: false,
  addEventListener: (_: string, listener: () => void) =>
    listeners.add(listener),
};
vi.stubGlobal(
  'matchMedia',
  vi.fn(() => query),
);
const systemDark = (dark: boolean) => {
  query.matches = dark;
  for (const listener of listeners) listener();
};

describe('theme', () => {
  afterEach(() => {
    localStorage.removeItem('notex:theme');
  });

  it('defaults to System, so nothing changes until someone picks a theme', () => {
    expect(readTheme()).toBe('system');
    localStorage.setItem('notex:theme', 'sepia');
    expect(readTheme()).toBe('system');
  });

  it('keeps the choice on this device and draws the app with it', () => {
    systemDark(true);
    keepTheme('light');
    expect(readTheme()).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(isDark()).toBe(false);
    keepTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('follows the device while on System and tells listeners', () => {
    systemDark(false);
    applyTheme('light');
    const seen: boolean[] = [];
    const stop = onThemeChange((dark) => seen.push(dark));
    applyTheme('system');
    systemDark(true);
    expect(isDark()).toBe(true);
    stop();
    systemDark(false);
    expect(seen).toEqual([true]);
    expect(isDark()).toBe(false);
  });
});
