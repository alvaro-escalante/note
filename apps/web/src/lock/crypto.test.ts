import type { NoteBody } from '@notex/shared';
import { describe, expect, it } from 'vitest';
import {
  createVerifier,
  isLockedBody,
  LOCK_ITERATIONS,
  lockBody,
  readVerifier,
  unlockBody,
  unlockKey,
} from './crypto.js';

const body: NoteBody = {
  type: 'doc',
  content: [
    { type: 'heading', content: [{ type: 'text', text: 'Bank details' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'PIN is 4321' }] },
  ],
};
const id = crypto.randomUUID();
// Fewer rounds keep the suite fast; real verifiers use LOCK_ITERATIONS.
const fast = 1000;

describe('note lock crypto', () => {
  it('uses at least 600,000 PBKDF2 rounds by default', () => {
    expect(LOCK_ITERATIONS).toBeGreaterThanOrEqual(600_000);
  });

  it('round-trips a body and keeps only the title in plain text', async () => {
    const { verifier, key } = await createVerifier('hunter22', 'cat', fast);
    expect(readVerifier(JSON.parse(JSON.stringify(verifier)))).toEqual(
      verifier,
    );
    expect(verifier).toMatchObject({ v: 1, iterations: fast, hint: 'cat' });
    expect(JSON.stringify(verifier)).not.toContain('hunter22');
    const locked = await lockBody(key, id, body);
    expect(isLockedBody(locked)).toBe(true);
    expect(JSON.stringify(locked)).toContain('Bank details');
    expect(JSON.stringify(locked)).not.toContain('4321');
    expect(await unlockBody(key, id, locked)).toEqual(body);
    // A fresh IV each time: the same text never encrypts the same way.
    expect(JSON.stringify(await lockBody(key, id, body))).not.toEqual(
      JSON.stringify(locked),
    );
  });

  it('checks the password against the verifier', async () => {
    const { verifier } = await createVerifier('hunter22', undefined, fast);
    expect(verifier).not.toHaveProperty('hint');
    expect(await unlockKey(verifier, 'wrong')).toBeUndefined();
    const key = await unlockKey(verifier, 'hunter22');
    expect(key).toBeDefined();
  });

  it('refuses a wrong key and a body moved to another note', async () => {
    const right = await createVerifier('hunter22', undefined, fast);
    const wrong = await createVerifier('other', undefined, fast);
    const locked = await lockBody(right.key, id, body);
    await expect(unlockBody(wrong.key, id, locked)).rejects.toThrow();
    await expect(
      unlockBody(right.key, crypto.randomUUID(), locked),
    ).rejects.toThrow();
  });
});
