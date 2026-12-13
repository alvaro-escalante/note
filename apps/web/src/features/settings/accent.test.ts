import { afterEach, describe, expect, it } from 'vitest';
import {
  applyAccent,
  applyAccents,
  defaultAccent,
  goldAccent,
  readAccent,
  saveAccent,
} from './accent.js';

describe('accent colour', () => {
  afterEach(() => {
    saveAccent(null);
    saveAccent(null, 'system');
  });

  it('defaults to the Blue preset when nothing is saved', () => {
    expect(defaultAccent).toBe('#2f7ae5');
    expect(readAccent()).toBe(defaultAccent);
    expect(readAccent('system')).toBe(defaultAccent);
    applyAccents();
    const root = document.documentElement;
    expect(root.dataset.accent).toBe('');
    expect(root.style.getPropertyValue('--accent-base')).toBe(defaultAccent);
  });

  it('keeps Gold as a saved choice with the built-in palette', () => {
    saveAccent(goldAccent);
    expect(localStorage.getItem('notex:accent')).toBe(goldAccent);
    expect(readAccent()).toBe(goldAccent);
    const root = document.documentElement;
    expect(root.dataset.accent).toBeUndefined();
    expect(root.style.getPropertyValue('--accent-base')).toBe('');
  });

  it('keeps a colour saved before the default changed', () => {
    localStorage.setItem('notex:accent-system', '#d6453b');
    expect(readAccent('system')).toBe('#d6453b');
  });

  it('saves, applies and restores a custom accent', () => {
    saveAccent('#2F7AE5');
    expect(readAccent()).toBe('#2f7ae5');
    expect(document.documentElement.dataset.accent).toBe('');
    expect(
      document.documentElement.style.getPropertyValue('--accent-base'),
    ).toBe('#2F7AE5');
    saveAccent(null);
    expect(readAccent()).toBe(defaultAccent);
    expect(localStorage.getItem('notex:accent')).toBeNull();
    expect(
      document.documentElement.style.getPropertyValue('--accent-base'),
    ).toBe('');
  });

  it('keeps the notes and system accents independent', () => {
    saveAccent('#2f7ae5', 'notes');
    saveAccent('#d6453b', 'system');
    const root = document.documentElement;
    expect(readAccent('notes')).toBe('#2f7ae5');
    expect(readAccent('system')).toBe('#d6453b');
    expect(root.style.getPropertyValue('--accent-base')).toBe('#2f7ae5');
    expect(root.style.getPropertyValue('--system-accent-base')).toBe('#d6453b');
    expect(root.dataset.systemAccent).toBe('');
    saveAccent(null, 'system');
    expect(readAccent('system')).toBe(defaultAccent);
    expect(root.dataset.systemAccent).toBeUndefined();
    expect(readAccent('notes')).toBe('#2f7ae5');
  });

  it('ignores invalid stored values', () => {
    localStorage.setItem('notex:accent', 'red; background: url(x)');
    expect(readAccent()).toBe(defaultAccent);
    applyAccent('nope');
    expect(document.documentElement.dataset.accent).toBeUndefined();
  });
});
