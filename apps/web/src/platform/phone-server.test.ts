import { afterEach, describe, expect, it } from 'vitest';
import {
  builtInServer,
  parseServer,
  phoneServer,
  savePhoneServer,
} from './phone-server.js';

afterEach(() => localStorage.clear());

describe('Android notes server', () => {
  it('uses the built-in server until another one is saved', () => {
    expect(phoneServer()).toBe(builtInServer);
    savePhoneServer(' https://notes.example.com/ ');
    expect(phoneServer()).toBe('https://notes.example.com');
    savePhoneServer(builtInServer);
    expect(localStorage.length).toBe(0);
    expect(phoneServer()).toBe(builtInServer);
  });

  it('accepts HTTPS, and HTTP only on loopback', () => {
    expect(parseServer('http://localhost:3000')).toBe('http://localhost:3000');
    expect(() => parseServer('http://notes.example.com')).toThrow(/HTTPS/);
    expect(() => parseServer('https://notes.example.com/app')).toThrow();
    expect(() => parseServer('notes')).toThrow(/valid server URL/);
  });

  it('falls back to the built-in server when the stored one is broken', () => {
    localStorage.setItem('note.server', 'not a url');
    expect(phoneServer()).toBe(builtInServer);
  });
});
