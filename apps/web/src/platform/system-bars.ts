/**
 * The Android shell draws the app under the status and navigation bars and
 * sets how their icons are styled. Elsewhere this does nothing.
 */
let style: ((dark: boolean) => void) | undefined;
// A dark screen (the sign-in) shown over the app, and the app's theme.
let screenDark = false;
let themeDark = false;

const update = () => style?.(screenDark || themeDark);

export const setSystemBarsStyle = (next: (dark: boolean) => void) => {
  style = next;
  update();
};

export const setDarkSystemBars = (dark: boolean) => {
  screenDark = dark;
  update();
};

export const setThemeSystemBars = (dark: boolean) => {
  themeDark = dark;
  update();
};
