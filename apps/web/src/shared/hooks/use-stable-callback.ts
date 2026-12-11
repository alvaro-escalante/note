import { useCallback, useInsertionEffect, useRef } from 'react';

/**
 * A function that keeps one identity for the component's life and always
 * calls the latest `callback`, so a memoized child given it doesn't
 * re-render when the parent does. Call it from events, not during render.
 */
export const useStableCallback = <A extends unknown[], R>(
  callback: (...args: A) => R,
) => {
  const latest = useRef(callback);
  useInsertionEffect(() => {
    latest.current = callback;
  });
  return useCallback((...args: A) => latest.current(...args), []);
};
