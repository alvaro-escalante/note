import { useEffect } from 'react';

/**
 * The Android shell draws the app under the status and navigation bars and
 * sets how their icons are styled. Elsewhere this does nothing.
 */
let style: ((dark: boolean) => void) | undefined;

export function setSystemBarsStyle(next: (dark: boolean) => void) {
  style = next;
}

/** Light bar icons while a dark screen (the sign-in) is shown. */
export function useDarkSystemBars(active = true) {
  useEffect(() => {
    if (!active) return;
    style?.(true);
    return () => style?.(false);
  }, [active]);
}
