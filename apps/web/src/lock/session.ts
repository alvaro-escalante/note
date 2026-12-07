/**
 * The lock key, held in memory only while a locked note is open. Leaving the
 * note, hiding the app or closing the window drops it, so the password is
 * asked again next time.
 */
let key: CryptoKey | undefined;
const flushers = new Set<() => Promise<void>>();
// The locked note whose text is on screen, for its open padlock in the list.
let shown: string | undefined;
const listeners = new Set<() => void>();

export const lockSession = {
  key: () => key,
  set(next: CryptoKey) {
    key = next;
  },
  clear() {
    key = undefined;
  },
  /** Marks which locked note is showing its text (undefined: none). */
  show(id: string | undefined) {
    if (shown === id) return;
    shown = id;
    for (const listener of listeners) listener();
  },
  shown: () => shown,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** An open locked note registers how to save its pending edits. */
  register(flush: () => Promise<void>) {
    flushers.add(flush);
    return () => {
      flushers.delete(flush);
    };
  },
  /** Saves the open locked note's pending edits (encrypted). */
  async flush() {
    await Promise.allSettled([...flushers].map((flush) => flush()));
  },
};
