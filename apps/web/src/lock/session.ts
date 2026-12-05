/**
 * The lock key, held in memory only while a locked note is open. Leaving the
 * note, hiding the app or closing the window drops it, so the password is
 * asked again next time.
 */
let key: CryptoKey | undefined;
const flushers = new Set<() => Promise<void>>();

export const lockSession = {
  key: () => key,
  set(next: CryptoKey) {
    key = next;
  },
  clear() {
    key = undefined;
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
