// Electron's sandboxed preload exposes Electron through CommonJS require.
// eslint-disable-next-line @typescript-eslint/no-require-imports
import electron = require('electron');
import type {
  DesktopBridge,
  DesktopCommand,
  DesktopUpdate,
} from './shared/contract.js';

const { contextBridge, ipcRenderer } = electron;
const bridge: DesktopBridge = {
  settings: () => ipcRenderer.invoke('notex:settings'),
  saveSettings: (settings) =>
    ipcRenderer.invoke('notex:save-settings', settings),
  profile: () => ipcRenderer.invoke('notex:profile'),
  login: (input) => ipcRenderer.invoke('notex:login', input),
  logout: () => ipcRenderer.invoke('notex:logout'),
  onCommand: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      command: DesktopCommand,
    ) => listener(command);
    ipcRenderer.on('notex:command', handler);
    return () => ipcRenderer.removeListener('notex:command', handler);
  },
  onBeforeQuit: (flush) => {
    const handler = () => {
      void flush().then(
        () => ipcRenderer.send('notex:quit-flushed'),
        (error: unknown) =>
          console.error('Could not flush notes before quit', error),
      );
    };
    ipcRenderer.on('notex:before-quit', handler);
    return () => ipcRenderer.removeListener('notex:before-quit', handler);
  },
  takeQuickNote: () => ipcRenderer.invoke('notex:take-quick-note'),
  syncStatus: (status) => ipcRenderer.send('notex:sync', status),
  updateStatus: () => ipcRenderer.invoke('notex:update-status'),
  onUpdate: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      update: DesktopUpdate,
    ) => listener(update);
    ipcRenderer.on('notex:update', handler);
    return () => ipcRenderer.removeListener('notex:update', handler);
  },
  restartForUpdate: () => ipcRenderer.invoke('notex:restart-for-update'),
  checkForUpdates: () => ipcRenderer.invoke('notex:check-for-updates'),
  downloadUpdate: () => ipcRenderer.invoke('notex:download-update'),
  saveDownload: (input) => ipcRenderer.invoke('notex:save-download', input),
  printPdf: (html) => ipcRenderer.invoke('notex:print-pdf', html),
  showInFolder: (path) => ipcRenderer.invoke('notex:show-in-folder', path),
  chooseDownloadFolder: () =>
    ipcRenderer.invoke('notex:choose-download-folder'),
  dragOut: (input) => ipcRenderer.send('notex:drag-out', input),
  paste: () => ipcRenderer.invoke('notex:paste'),
  copy: (input) => ipcRenderer.invoke('notex:copy', input),
  copyImage: (bytes) => ipcRenderer.invoke('notex:copy-image', bytes),
  setTheme: (theme) => ipcRenderer.send('notex:theme', theme),
};
contextBridge.exposeInMainWorld('notexDesktop', bridge);
