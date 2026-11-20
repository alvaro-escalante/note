// Electron's sandboxed preload exposes Electron through CommonJS require.
// eslint-disable-next-line @typescript-eslint/no-require-imports
import electron = require('electron');
import type { DesktopBridge, DesktopCommand } from './contract.js';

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
  takeQuickNote: () => ipcRenderer.invoke('notex:take-quick-note'),
  syncStatus: (status) => ipcRenderer.send('notex:sync', status),
};
contextBridge.exposeInMainWorld('notexDesktop', bridge);
