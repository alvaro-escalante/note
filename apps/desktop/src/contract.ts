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
  /** Zoom out on screens smaller than the one the app is laid out for. */
  fitToScreen?: boolean;
  /** How far fitToScreen may zoom out, from 0.5 to 1. */
  smallestZoom?: number;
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
  | 'import';
export type DesktopSync =
  'synced' | 'syncing' | 'offline' | 'error' | 'auth' | 'signed-out';

export type DesktopUpdate =
  | { status: 'idle' }
  | { status: 'ready' | 'restarting' | 'failed'; version: string };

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
  /** Pastes the clipboard into the focused editor, as Edit > Paste does. */
  paste?(): Promise<void>;
}

declare global {
  interface Window {
    notexDesktop?: DesktopBridge;
  }
}
