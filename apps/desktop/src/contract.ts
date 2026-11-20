export interface Profile {
  id: string;
  email: string;
}

export interface Preferences {
  apiOrigin: string;
  shortcut: string;
  launchAtLogin: boolean;
  runInMenuBar: boolean;
}

export interface DesktopSettings extends Preferences {
  signedIn: boolean;
  shortcutWarning: string;
}

export type DesktopCommand =
  'new-note' | 'sidebar' | 'list' | 'find' | 'preferences';
export type DesktopSync =
  'synced' | 'syncing' | 'offline' | 'error' | 'auth' | 'signed-out';

export interface DesktopBridge {
  settings(): Promise<DesktopSettings>;
  saveSettings(settings: Preferences): Promise<DesktopSettings>;
  profile(): Promise<Profile | null>;
  login(input: { email: string; password: string }): Promise<Profile>;
  logout(): Promise<void>;
  onCommand(listener: (command: DesktopCommand) => void): () => void;
  takeQuickNote(): Promise<boolean>;
  syncStatus(status: DesktopSync): void;
}

declare global {
  interface Window {
    notexDesktop?: DesktopBridge;
  }
}
