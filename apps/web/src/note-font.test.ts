import { afterEach, describe, expect, it } from 'vitest';
import { applyNoteFont, readNoteFont, saveNoteFont } from './note-font.js';

describe('note font', () => {
  afterEach(() => saveNoteFont('system'));

  it('defaults to the system font', () => {
    expect(readNoteFont()).toBe('system');
    expect(document.documentElement.dataset.noteFont).toBeUndefined();
  });

  it('saves, applies and restores Anthropic Sans', () => {
    saveNoteFont('anthropic-sans');
    expect(readNoteFont()).toBe('anthropic-sans');
    expect(document.documentElement.dataset.noteFont).toBe('anthropic-sans');
    saveNoteFont('system');
    expect(readNoteFont()).toBe('system');
    expect(document.documentElement.dataset.noteFont).toBeUndefined();
  });

  it('ignores invalid stored values', () => {
    localStorage.setItem('notex:note-font', 'comic-sans');
    expect(readNoteFont()).toBe('system');
    applyNoteFont('nope' as never);
    expect(document.documentElement.dataset.noteFont).toBeUndefined();
  });
});
