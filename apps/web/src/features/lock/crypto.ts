import type { Json, NoteBody } from '@note/shared';
import { readContent } from '../../data/localContent.js';

/**
 * Locked notes, like Apple Notes: one lock password for every locked note.
 * The password derives an AES-GCM key on this device (PBKDF2-SHA256); only
 * ciphertext, the title and a verifier ever leave memory. Neither the
 * password nor the key is stored or sent anywhere.
 */
export const LOCK_ITERATIONS = 600_000;
const CHECK_TOKEN = 'notex-note-lock-v1';

/** Kept in the synced user settings, so every device uses one password. */
export type LockVerifier = {
  v: 1;
  salt: string;
  iterations: number;
  iv: string;
  check: string;
  hint?: string;
};

/** The encrypted note body, carried on the doc node's attrs. */
type LockedPayload = { v: 1; iv: string; data: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const toBase64 = (bytes: Uint8Array) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
const fromBase64 = (text: string) => {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
};
const random = (length: number) =>
  crypto.getRandomValues(new Uint8Array(length));

export const deriveLockKey = async (
  password: string,
  salt: Uint8Array,
  iterations: number,
) => {
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
};

const seal = async (key: CryptoKey, text: string, aad: string) => {
  const iv = random(12);
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(aad) },
    key,
    encoder.encode(text),
  );
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(data)) };
};

const open = async (key: CryptoKey, iv: string, data: string, aad: string) => {
  const plain = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: fromBase64(iv) as BufferSource,
      additionalData: encoder.encode(aad),
    },
    key,
    fromBase64(data) as BufferSource,
  );
  return decoder.decode(plain);
};

export const createVerifier = async (
  password: string,
  hint?: string,
  iterations = LOCK_ITERATIONS,
) => {
  const salt = random(16);
  const key = await deriveLockKey(password, salt, iterations);
  const { iv, data } = await seal(key, CHECK_TOKEN, 'verifier');
  const verifier: LockVerifier = {
    v: 1,
    salt: toBase64(salt),
    iterations,
    iv,
    check: data,
    ...(hint?.trim() ? { hint: hint.trim() } : {}),
  };
  return { verifier, key };
};

export const readVerifier = (value: unknown): LockVerifier | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const candidate = value as Partial<LockVerifier>;
  return candidate.v === 1 &&
    typeof candidate.salt === 'string' &&
    typeof candidate.iv === 'string' &&
    typeof candidate.check === 'string' &&
    typeof candidate.iterations === 'number'
    ? (candidate as LockVerifier)
    : undefined;
};

/** The key when the password is right, otherwise undefined. */
export const unlockKey = async (verifier: LockVerifier, password: string) => {
  const key = await deriveLockKey(
    password,
    fromBase64(verifier.salt),
    verifier.iterations,
  );
  try {
    const token = await open(key, verifier.iv, verifier.check, 'verifier');
    return token === CHECK_TOKEN ? key : undefined;
  } catch {
    return undefined;
  }
};

const lockedPayload = (body: NoteBody): LockedPayload | undefined => {
  const value = body.attrs?.locked;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return undefined;
  const { v, iv, data } = value as Record<string, Json>;
  return v === 1 && typeof iv === 'string' && typeof data === 'string'
    ? { v, iv, data }
    : undefined;
};

export const isLockedBody = (body: NoteBody) => !!lockedPayload(body);

/** A stable tag for one encrypted save, to recognise our own echoes. */
export const lockedTag = (body: NoteBody) => lockedPayload(body)?.data;

/**
 * Encrypts a note body. The result keeps only the title in plain text, so
 * the note list can show it; the text, links and images are ciphertext.
 */
export const lockBody = async (
  key: CryptoKey,
  noteId: string,
  body: NoteBody,
): Promise<NoteBody> => {
  const { iv, data } = await seal(key, JSON.stringify(body), noteId);
  const { title } = readContent(body);
  return {
    type: 'doc',
    attrs: { locked: { v: 1, iv, data } },
    content: title
      ? [{ type: 'paragraph', content: [{ type: 'text', text: title }] }]
      : [],
  };
};

/** Throws when the key is wrong or the ciphertext was changed. */
export const unlockBody = async (
  key: CryptoKey,
  noteId: string,
  body: NoteBody,
): Promise<NoteBody> => {
  const payload = lockedPayload(body);
  if (!payload) return body;
  return JSON.parse(
    await open(key, payload.iv, payload.data, noteId),
  ) as NoteBody;
};
