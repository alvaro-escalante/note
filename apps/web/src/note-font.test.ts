import { afterEach, describe, expect, it } from 'vitest';
import {
  applyNoteFont,
  readNoteFont,
  readNoteSize,
  saveNoteFont,
  saveNoteSize,
} from './note-font.js';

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

describe('note text size', () => {
  afterEach(() => saveNoteSize(15));

  it('defaults to 15px and sets the variable only for 16 and 17', () => {
    const root = document.documentElement;
    expect(readNoteSize()).toBe(15);
    saveNoteSize(17);
    expect(readNoteSize()).toBe(17);
    expect(root.style.getPropertyValue('--note-body-size')).toBe('17px');
    saveNoteSize(15);
    expect(root.style.getPropertyValue('--note-body-size')).toBe('');
    localStorage.setItem('notex:note-size', '40');
    expect(readNoteSize()).toBe(15);
  });
});
