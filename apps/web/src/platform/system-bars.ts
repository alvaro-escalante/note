/**
 * The Android shell draws the app under the status and navigation bars and
 * sets how their icons are styled. Elsewhere this does nothing.
 */
let style: ((dark: boolean) => void) | undefined;

export function setSystemBarsStyle(next: (dark: boolean) => void) {
  style = next;
}

export function setDarkSystemBars(dark: boolean) {
  style?.(dark);
}
