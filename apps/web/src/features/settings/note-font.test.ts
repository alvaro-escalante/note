import { afterEach, describe, expect, it } from 'vitest';
import {
  applyNoteFont,
  applyNoteSize,
  followScreenSize,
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
  const root = document.documentElement;
  const setScreen = (width: number, height: number) => {
    Object.defineProperty(screen, 'width', {
      value: width,
      configurable: true,
    });
    Object.defineProperty(screen, 'height', {
      value: height,
      configurable: true,
    });
  };
  afterEach(() => {
    localStorage.removeItem('notex:note-size');
    localStorage.removeItem('notex:note-size-small-screen');
    root.style.removeProperty('--note-body-size');
    root.style.removeProperty('--text-scale');
    root.style.removeProperty('--text-step');
  });

  it('defaults to 16px on a large screen, the size the interface is drawn at', () => {
    setScreen(2560, 1707);
    expect(readNoteSize()).toBe(16);
    applyNoteSize(16);
    expect(root.style.getPropertyValue('--note-body-size')).toBe('16px');
    expect(root.style.getPropertyValue('--text-scale')).toBe('');
  });

  it('defaults to 15px on a 1080p screen, portrait too, and scales the rest', () => {
    setScreen(1080, 1920);
    expect(readNoteSize()).toBe(15);
    saveNoteSize(14);
    expect(readNoteSize()).toBe(14);
    expect(root.style.getPropertyValue('--note-body-size')).toBe('14px');
    expect(root.style.getPropertyValue('--text-scale')).toBe('0.875');
    expect(root.style.getPropertyValue('--text-step')).toBe('1px');
  });

  it('keeps a size per kind of screen and follows the window between them', () => {
    const stop = followScreenSize();
    setScreen(2560, 1707);
    saveNoteSize(17);
    setScreen(1920, 1080);
    saveNoteSize(14);
    setScreen(2560, 1707);
    globalThis.dispatchEvent(new Event('resize'));
    expect(readNoteSize()).toBe(17);
    expect(root.style.getPropertyValue('--note-body-size')).toBe('17px');
    setScreen(1920, 1080);
    globalThis.dispatchEvent(new Event('focus'));
    expect(root.style.getPropertyValue('--note-body-size')).toBe('14px');
    stop();
  });

  it('ignores invalid stored values', () => {
    setScreen(2560, 1707);
    localStorage.setItem('notex:note-size', '40');
    expect(readNoteSize()).toBe(16);
  });
});
