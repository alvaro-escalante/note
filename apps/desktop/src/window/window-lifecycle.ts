/**
 * Whether closing the main window (red button, Cmd+W) should only hide it.
 * On macOS the app keeps running, with sync, until a real quit.
 */
export const hideOnClose = ({
  quitting,
  platform,
  runInMenuBar,
}: {
  quitting: boolean;
  platform: NodeJS.Platform;
  runInMenuBar: boolean;
}): boolean => {
  if (quitting) return false;
  return platform === 'darwin' || runInMenuBar;
};

/** Whether the app should quit once every window has closed. */
export const quitWhenAllClosed = ({
  platform,
  runInMenuBar,
}: {
  platform: NodeJS.Platform;
  runInMenuBar: boolean;
}): boolean => {
  return platform !== 'darwin' && !runInMenuBar;
};
