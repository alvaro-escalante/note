export interface Profile {
  id: string;
  email: string;
}
export const desktopQuitGraceMs = 3000;

export interface Preferences {
  apiOrigin: string;
  shortcut: string;
  launchAtLogin: boolean;
  runInMenuBar: boolean;
  /** Where downloads are saved; empty means the Mac's Downloads folder. */
  downloadFolder?: string;
  /** Ask with a save panel for each download instead. */
  askWhereToSave?: boolean;
  /** Download updates quietly and install them on quit; otherwise ask first. */
  autoUpdate?: boolean;
}

export interface DesktopSettings extends Preferences {
  signedIn: boolean;
  shortcutWarning: string;
  /** The folder downloads go to now, resolved to a full path. */
  downloadPath?: string;
}

/** A download the person cancelled in the save panel. */
export const downloadCancelled = 'Download cancelled.';

export type DesktopCommand =
  | 'new-note'
  | 'sidebar'
  | 'list'
  | 'find'
  | 'preferences'
  | 'whats-new'
  | 'import'
  | 'updates';
export type DesktopSync =
  'synced' | 'syncing' | 'offline' | 'error' | 'auth' | 'signed-out';

/** Settings > Appearance; system follows the Mac. */
export const desktopThemes = ['system', 'light', 'dark'] as const;
export type DesktopTheme = (typeof desktopThemes)[number];

/** A newer version: its x.y.z and, when found, its What's new section. */
export type UpdateRelease = { version: string; notes?: string };

export type DesktopUpdate =
  | { status: 'idle' }
  | (UpdateRelease & {
      status: 'available';
      /** The version running now, for "You have x.y.z". */
      installed?: string;
      error?: string;
    })
  | (UpdateRelease & {
      status: 'downloading';
      /** Bytes so far and in all; total is 0 while unknown. */
      received: number;
      total: number;
    })
  | (UpdateRelease & { status: 'ready' | 'restarting' | 'failed' });

export interface DesktopBridge {
  settings(): Promise<DesktopSettings>;
  saveSettings(settings: Preferences): Promise<DesktopSettings>;
  profile(): Promise<Profile | null>;
  login(input: { email: string; password: string }): Promise<Profile>;
  logout(): Promise<void>;
  onCommand(listener: (command: DesktopCommand) => void): () => void;
  onBeforeQuit?(flush: () => Promise<void>): () => void;
  takeQuickNote(): Promise<boolean>;
  syncStatus(status: DesktopSync): void;
  updateStatus(): Promise<DesktopUpdate>;
  onUpdate(listener: (update: DesktopUpdate) => void): () => void;
  restartForUpdate(): Promise<void>;
  /** Checks GitHub for a newer version; the app shows the outcome itself. */
  checkForUpdates?(): Promise<void>;
  /** Starts downloading the available update; progress comes as onUpdate. */
  downloadUpdate?(): Promise<void>;
  saveDownload?(input: { name: string; bytes: ArrayBuffer }): Promise<string>;
  showInFolder?(path: string): Promise<void>;
  /** Folder picker for the downloads folder; null if cancelled. */
  chooseDownloadFolder?(): Promise<string | null>;
  /** Starts a macOS drag of this file, e.g. an image out to Finder. */
  dragOut?(input: { name: string; bytes: ArrayBuffer }): void;
  /** Renders a standalone HTML document to PDF bytes, off screen. */
  printPdf?(html: string): Promise<ArrayBuffer>;
  /** Puts text, with an HTML version, on the system clipboard. */
  copy?(input: { text: string; html: string }): Promise<void>;
  /** Puts an image (the bytes of a PNG, JPEG or similar) on the clipboard. */
  copyImage?(bytes: ArrayBuffer): Promise<void>;
  /** Pastes the clipboard into the focused editor, as Edit > Paste does. */
  paste?(): Promise<void>;
  /** Draws the window chrome light, dark or as the Mac is set. */
  setTheme?(theme: DesktopTheme): void;
}

declare global {
  interface Window {
    notexDesktop?: DesktopBridge;
  }
}
