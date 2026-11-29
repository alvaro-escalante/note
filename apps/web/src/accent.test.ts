import { afterEach, describe, expect, it } from 'vitest';
import { applyAccent, readAccent, saveAccent } from './accent.js';

describe('accent colour', () => {
  afterEach(() => saveAccent(null));

  it('defaults to the built-in palette', () => {
    expect(readAccent()).toBeNull();
    expect(document.documentElement.dataset.accent).toBeUndefined();
  });

  it('saves, applies and restores a custom accent', () => {
    saveAccent('#2F7AE5');
    expect(readAccent()).toBe('#2f7ae5');
    expect(document.documentElement.dataset.accent).toBe('');
    expect(
      document.documentElement.style.getPropertyValue('--accent-base'),
    ).toBe('#2F7AE5');
    saveAccent(null);
    expect(readAccent()).toBeNull();
    expect(
      document.documentElement.style.getPropertyValue('--accent-base'),
    ).toBe('');
  });

  it('ignores invalid stored values', () => {
    localStorage.setItem('notex:accent', 'red; background: url(x)');
    expect(readAccent()).toBeNull();
    applyAccent('nope');
    expect(document.documentElement.dataset.accent).toBeUndefined();
  });
});
