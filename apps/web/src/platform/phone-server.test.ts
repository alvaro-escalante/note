import { afterEach, describe, expect, it } from 'vitest';
import {
  builtInServer,
  parseServer,
  phoneServer,
  savePhoneServer,
} from './phone-server.js';

afterEach(() => localStorage.clear());

describe('Android notes server', () => {
  it('has no server until one is chosen, unless the build sets one', () => {
    // Tests build without NOTE_SERVER, like a fresh clone.
    expect(builtInServer).toBe('');
    expect(phoneServer()).toBe('');
    savePhoneServer(' https://notes.example.com/ ');
    expect(phoneServer()).toBe('https://notes.example.com');
  });

  it('accepts HTTPS, and HTTP only on loopback', () => {
    expect(parseServer('http://localhost:3000')).toBe('http://localhost:3000');
    expect(() => parseServer('http://notes.example.com')).toThrow(/HTTPS/);
    expect(() => parseServer('https://notes.example.com/app')).toThrow();
    expect(() => parseServer('notes')).toThrow(/valid server URL/);
  });

  it('ignores a broken stored server', () => {
    localStorage.setItem('note.server', 'not a url');
    expect(phoneServer()).toBe('');
  });
});
