import {
  app,
  BrowserWindow,
  clipboard,
  ClipboardItem,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  protocol,
  screen,
  session,
  shell,
  Tray,
} from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent, Rectangle } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import branding from './shared/branding.json' with { type: 'json' };
import { backupProfile } from './profile/profile-backup.js';
import { newDesktopAuth } from './auth/auth.js';
import {
  desktopQuitGraceMs,
  desktopThemes,
  downloadCancelled,
  type DesktopCommand,
  type DesktopSync,
} from './shared/contract.js';
import {
  appOrigin,
  appProtocol,
  isAppUrl,
  isPage,
} from './protocol/protocol.js';
import { loadPreferences, parsePreferences } from './settings/settings.js';
import {
  isMissing,
  writePrivate,
  newTokenStore,
  type TokenStore,
} from './auth/token-store.js';
import { desktopUpdates } from './updates/updates.js';
import { macUpdater } from './updates/mac-updater.js';
import { bundleOf } from './updates/mac-install.js';
import { builtInRepo } from './updates/release-feed.js';
import { hideOnClose, quitWhenAllClosed } from './window/window-lifecycle.js';
import { setLanguage, t } from './i18n/i18n.js';

const safeFileName = (name: string) =>
  basename(name)
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .trim() || 'download';

// Keep Chromium away from the macOS Keychain ("Note Safe Storage"): an
// ad-hoc signed build has a new signature each time, so the Keychain would ask
// for the password after every build or update. Only cookies use it, and the
// app signs in with its own token; notes in IndexedDB are not affected.
app.commandLine.appendSwitch('use-mock-keychain');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

// macOS 26 gives windows with a unified toolbar the large native corner
// radius; Electron cannot add one, so a tiny addon does. Cosmetic only: any
// failure keeps the standard corners.
const useToolbarCorners = (target: BrowserWindow) => {
  if (process.platform !== 'darwin') return;
  try {
    const corners = createRequire(import.meta.url)('./window-corners.node') as {
      useToolbarCorners(handle: Buffer): boolean;
    };
    corners.useToolbarCorners(target.getNativeWindowHandle());
  } catch {
    console.warn(`Could not round the ${APP_NAME} window corners.`);
  }
};
const devOrigin = !app.isPackaged ? process.env.NOTEX_VITE_ORIGIN : undefined;

// Monostyled text uses Apple's SF Mono, like Notes. Chromium cannot reach the
// hidden system copy by name, so serve this Mac's own font files (never
// bundled with the app) and declare them for the renderer.
const terminalFonts =
  '/System/Applications/Utilities/Terminal.app/Contents/Resources/Fonts';
const sfMonoFaces = [
  { weight: 400, style: 'normal', file: 'SF-Mono-Regular.otf' },
  { weight: 400, style: 'italic', file: 'SF-Mono-RegularItalic.otf' },
  { weight: 700, style: 'normal', file: 'SF-Mono-Bold.otf' },
  { weight: 700, style: 'italic', file: 'SF-Mono-BoldItalic.otf' },
].filter(
  ({ file }) =>
    process.platform === 'darwin' && existsSync(join(terminalFonts, file)),
);
const systemFonts = Object.fromEntries(
  sfMonoFaces.map(({ file }) => [
    `/system-fonts/${file.toLowerCase()}`,
    join(terminalFonts, file),
  ]),
);
const systemFontCss = sfMonoFaces
  .map(
    ({ weight, style, file }) =>
      `@font-face{font-family:'Notex SF Mono';src:url('/system-fonts/${file.toLowerCase()}') format('opentype');font-weight:${weight};font-style:${style};font-display:swap}`,
  )
  .join('');
const { APP_NAME } = branding;
const data = app.commandLine.hasSwitch('user-data-dir')
  ? app.getPath('userData')
  : join(app.getPath('appData'), app.isPackaged ? 'notex' : 'notex-dev');
mkdirSync(data, { recursive: true, mode: 0o700 });
app.setPath('userData', data);
app.setPath('sessionData', data);
app.setName(APP_NAME);
const preferencesPath = join(data, 'preferences.json');
const windowPath = join(data, 'window.json');

const start = async () => {
  setLanguage(app.getPreferredSystemLanguages());
  if (app.isPackaged) await backupProfile(data, APP_NAME, app.getVersion());
  const preferences = { current: loadPreferences(preferencesPath) };
  let credential: { origin: string; store: TokenStore } | undefined;
  const tokenStore = () => {
    const origin = preferences.current.apiOrigin;
    if (credential?.origin === origin) return credential.store;
    const store = newTokenStore(
      join(
        data,
        `credential-${createHash('sha256').update(origin).digest('hex')}.bin`,
      ),
    );
    credential = { origin, store };
    return store;
  };
  const auth = newDesktopAuth(() => preferences.current.apiOrigin, tokenStore);
  const webRoot = app.isPackaged
    ? join(process.resourcesPath, 'web')
    : fileURLToPath(new URL('../../web/dist', import.meta.url));
  const iconPath = app.isPackaged
    ? join(webRoot, 'icon-512.png')
    : fileURLToPath(new URL('../../web/public/icon-512.png', import.meta.url));
  const ses = session.defaultSession;
  ses.setPermissionCheckHandler(() => false);
  ses.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  ses.setDevicePermissionHandler(() => false);
  ses.protocol.handle(
    'app',
    appProtocol({
      webRoot,
      devOrigin,
      systemFonts,
      api: () => ({
        origin: preferences.current.apiOrigin,
        token: tokenStore().load()?.token,
      }),
    }),
  );
  app.setAboutPanelOptions({
    applicationName: APP_NAME,
    applicationVersion: app.getVersion(),
    iconPath,
  });

  let window: BrowserWindow | undefined;
  let tray: Tray | undefined;
  let quitting = false;
  // Restarting for an update is an ordinary quit (notes flush first); the
  // staged app is swapped in from will-quit, once the quit really happens.
  const updates = desktopUpdates(
    () => app.quit(),
    (update) => window?.webContents.send('notex:update', update),
  );
  const updateRepo = builtInRepo();
  const updater =
    app.isPackaged && process.platform === 'darwin' && updateRepo
      ? macUpdater({
          appName: APP_NAME,
          bundleId: 'net.alvaro-naves.notex',
          version: app.getVersion(),
          bundle: bundleOf(app.getPath('exe')),
          repo: updateRepo,
          updates,
        })
      : undefined;
  let quickNote = false;
  let lastShortcut = '';
  let shortcutWarning = '';
  let sync: DesktopSync = 'signed-out';
  const syncLabels: Record<DesktopSync, string> = {
    'signed-out': t('Signed out'),
    synced: t('Up to date'),
    syncing: t('Syncing'),
    offline: t('Offline'),
    error: t('Sync error'),
    auth: t('Sign in again'),
  };
  // The chosen downloads folder, or Downloads if unset or since removed.
  const downloadPath = () => {
    const chosen = preferences.current.downloadFolder;
    try {
      if (chosen && statSync(chosen).isDirectory()) return chosen;
    } catch {
      // Gone or unreadable: fall back below.
    }
    return app.getPath('downloads');
  };
  const settings = () => ({
    ...preferences.current,
    signedIn: !!auth.profile(),
    shortcutWarning,
    downloadPath: downloadPath(),
  });
  const updateTray = () => {
    app.dock?.setBadge(sync === 'error' || sync === 'auth' ? '!' : '');
    tray?.setToolTip(`${APP_NAME}: ${syncLabels[sync]}`);
    tray?.setContextMenu(
      Menu.buildFromTemplate([
        { label: t('New note'), click: () => command('new-note') },
        { label: t('Open {app}', { app: APP_NAME }), click: () => show() },
        {
          label: t('Sync status: {status}', { status: syncLabels[sync] }),
          enabled: false,
        },
        { type: 'separator' },
        { role: 'quit', label: t('Quit {app}', { app: APP_NAME }) },
      ]),
    );
  };
  const createTray = () => {
    // A small original monochrome template image, rendered by macOS in light/dark mode.
    const size = 18;
    const bitmap = Buffer.alloc(size * size * 4);
    for (let y = 2; y < 16; y++)
      for (let x = 3; x < 15; x++)
        if (
          x === 3 ||
          x === 14 ||
          y === 2 ||
          y === 15 ||
          (x >= 6 && x <= 11 && [6, 9, 12].includes(y))
        )
          bitmap[(y * size + x) * 4 + 3] = 255;
    const icon = nativeImage.createFromBitmap(bitmap, {
      width: size,
      height: size,
    });
    icon.setTemplateImage(true);
    tray = new Tray(icon);
    updateTray();
  };
  const restore = (): { bounds?: Rectangle; maximized?: boolean } => {
    try {
      const { bounds, maximized } = JSON.parse(
        readFileSync(windowPath, 'utf8'),
      );
      if (
        !bounds ||
        !['x', 'y', 'width', 'height'].every((key) =>
          Number.isSafeInteger(bounds[key]),
        ) ||
        bounds.width < 480 ||
        bounds.height < 360 ||
        bounds.width > 10000 ||
        bounds.height > 10000
      )
        return {};
      const { x, y, width, height } =
        screen.getDisplayMatching(bounds).workArea;
      const w = Math.min(width, bounds.width);
      const h = Math.min(height, bounds.height);
      return {
        bounds: {
          x: Math.max(x, Math.min(bounds.x, x + width - w)),
          y: Math.max(y, Math.min(bounds.y, y + height - h)),
          width: w,
          height: h,
        },
        maximized: maximized === true,
      };
    } catch (error) {
      if (!isMissing(error))
        console.warn(`Could not restore the ${APP_NAME} window.`);
      return {};
    }
  };
  const createWindow = () => {
    const saved = restore();
    const current = new BrowserWindow({
      width: 1160,
      height: 780,
      ...saved.bounds,
      minWidth: 480,
      minHeight: 360,
      show: false,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#202124' : '#f5f2ea',
      title: APP_NAME,
      ...(process.platform === 'darwin'
        ? {
            titleBarStyle: 'hiddenInset' as const,
            trafficLightPosition: { x: 16, y: 22 },
            vibrancy: 'sidebar' as const,
          }
        : {}),
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
        backgroundThrottling: false,
        devTools: !app.isPackaged,
      },
    });
    useToolbarCorners(current);
    window = current;
    let timer: ReturnType<typeof setTimeout>;
    const save = () => {
      clearTimeout(timer);
      try {
        writePrivate(
          windowPath,
          JSON.stringify({
            bounds: current.getNormalBounds(),
            maximized: current.isMaximized(),
          }),
        );
      } catch {
        console.warn(`Could not save the ${APP_NAME} window position.`);
      }
    };
    const scheduleSave = () => {
      clearTimeout(timer);
      timer = setTimeout(save, 250);
    };
    current.on('resize', scheduleSave);
    current.on('move', scheduleSave);
    current.on('maximize', scheduleSave);
    current.on('unmaximize', scheduleSave);
    current.on('close', (event) => {
      save();
      if (
        hideOnClose({
          quitting,
          platform: process.platform,
          runInMenuBar: preferences.current.runInMenuBar,
        })
      ) {
        event.preventDefault();
        // Leaving full screen first avoids a black space on macOS.
        if (current.isFullScreen()) {
          current.once('leave-full-screen', () => current.hide());
          current.setFullScreen(false);
        } else current.hide();
      }
    });
    current.on('closed', () => {
      clearTimeout(timer);
      window = undefined;
    });
    current.once('ready-to-show', () => {
      if (saved.maximized) current.maximize();
      current.show();
      if (!extrasStarted) {
        extrasStarted = true;
        setTimeout(() => {
          if (quitting) return;
          app.dock?.setIcon(iconPath);
          registerShortcut(preferences.current.shortcut);
          if (preferences.current.runInMenuBar && !tray) createTray();
        }, 100);
      }
    });
    const external = (url: string) => {
      const target = URL.parse(url);
      if (
        target &&
        ['https:', 'http:'].includes(target.protocol) &&
        !target.username &&
        !target.password
      )
        void shell
          .openExternal(target.href)
          .catch(() =>
            dialog.showErrorBox(APP_NAME, t('Could not open the link.')),
          );
    };
    const allowed = (url: string) => {
      const target = URL.parse(url);
      return target && isAppUrl(target) && isPage(target.pathname);
    };
    current.webContents.on('will-navigate', (event, url) => {
      if (allowed(url)) return;
      event.preventDefault();
      external(url);
    });
    if (systemFontCss)
      current.webContents.on('dom-ready', () => {
        void current.webContents.insertCSS(systemFontCss).catch(() => {});
      });
    current.webContents.on('will-redirect', (event) => event.preventDefault());
    current.webContents.on('will-frame-navigate', (event) => {
      if (!event.isMainFrame) event.preventDefault();
    });
    current.webContents.on('will-attach-webview', (event) =>
      event.preventDefault(),
    );
    current.webContents.setWindowOpenHandler(({ url }) => {
      external(url);
      return { action: 'deny' };
    });
    current.webContents.on('will-prevent-unload', (event) => {
      const choice = dialog.showMessageBoxSync(current, {
        type: 'warning',
        buttons: [t('Keep editing'), t('Discard unsaved edits')],
        defaultId: 0,
        cancelId: 0,
        message: t('A note edit has not saved to this Mac yet.'),
      });
      if (choice === 1) event.preventDefault();
      else {
        quitting = false;
        updates.cancelled();
      }
    });
    void current.loadURL(`${appOrigin}/`).catch(() => {
      dialog.showErrorBox(
        APP_NAME,
        t('Could not load {app}.', { app: APP_NAME }),
      );
    });
    return current;
  };
  const show = () => {
    if (!window) return createWindow();
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return window;
  };
  const command = (name: DesktopCommand) => {
    if (name === 'new-note') quickNote = true;
    const target = show();
    app.focus({ steal: true });
    if (!target.webContents.isLoadingMainFrame())
      target.webContents.send('notex:command', name);
    else if (
      name === 'preferences' ||
      name === 'whats-new' ||
      name === 'import' ||
      name === 'updates'
    )
      target.webContents.once('did-finish-load', () =>
        target.webContents.send('notex:command', name),
      );
  };
  // Updates show in the app's own popup ('updates' command). A macOS
  // notification says when one is found (Ask me first) or downloaded
  // (automatic); clicking it opens the popup. Kept so its click still works.
  let notice: Notification | undefined;
  const notified = new Set<string>();
  const announce = (version: string, title: string, body: string) => {
    if (notified.has(version) || !Notification.isSupported()) return;
    notified.add(version);
    notice = new Notification({ title, body });
    notice.on('click', () => command('updates'));
    notice.show();
  };
  // The hourly check: Ask me first only announces; automatic downloads it
  // and installs it on the next quit.
  const backgroundCheck = async () => {
    if (!updater) return;
    const { status } = updates.status();
    if (status !== 'idle' && status !== 'available') return;
    const release = await updater.find();
    if (!release) return;
    const values = { app: APP_NAME, version: release.version };
    if (!preferences.current.autoUpdate) {
      announce(
        release.version,
        t('{app} {version} is available', values),
        t('Click to see what’s new and install it.'),
      );
      return;
    }
    await updater.download();
    announce(
      release.version,
      t('{app} {version} is ready', values),
      t('It installs when you quit {app}. Click to restart now.', values),
    );
  };
  // Check for Updates… (menu and Settings): the popup when there is a newer
  // version, otherwise a short dialog.
  const checkForUpdates = async () => {
    if (!updater) {
      await dialog.showMessageBox({
        message: t('This build of {app} cannot update itself.', {
          app: APP_NAME,
        }),
        detail: t(
          'Install a newer {app} DMG over /Applications/{app}.app. Your local notes and settings are kept.',
          { app: APP_NAME },
        ),
      });
      return;
    }
    const { status } = updates.status();
    if (status !== 'idle' && status !== 'available') {
      command('updates');
      return;
    }
    try {
      if (await updater.find()) {
        command('updates');
        return;
      }
      await dialog.showMessageBox({
        message: t('You’re up to date.'),
        detail: t('{app} {version} is the newest version.', {
          app: APP_NAME,
          version: app.getVersion(),
        }),
      });
    } catch (error) {
      await dialog.showMessageBox({
        type: 'warning',
        message: t('Could not check for updates.'),
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  };
  const registerShortcut = (next: string) => {
    shortcutWarning = '';
    if (next === lastShortcut) return;
    if (next) {
      try {
        if (!globalShortcut.register(next, () => command('new-note')))
          throw new Error('Shortcut unavailable');
      } catch {
        const active = lastShortcut
          ? `${lastShortcut} is still active.`
          : 'No global shortcut is active.';
        shortcutWarning = `${next} is unavailable. ${active}`;
        return;
      }
    }
    if (lastShortcut) globalShortcut.unregister(lastShortcut);
    lastShortcut = next;
  };
  let extrasStarted = false;
  if (shortcutWarning)
    void dialog.showMessageBox({ type: 'warning', message: shortcutWarning });

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: APP_NAME,
        submenu: [
          { role: 'about', label: t('About {app}', { app: APP_NAME }) },
          {
            label: t('What’s New…'),
            click: () => command('whats-new'),
          },
          {
            label: t('Check for Updates…'),
            click: () => void checkForUpdates(),
          },
          {
            label: t('Settings…'),
            accelerator: 'Command+,',
            click: () => command('preferences'),
          },
          { type: 'separator' },
          { role: 'hide', label: t('Hide {app}', { app: APP_NAME }) },
          { role: 'hideOthers', label: t('Hide Others') },
          { role: 'unhide', label: t('Show All') },
          { type: 'separator' },
          { role: 'quit', label: t('Quit {app}', { app: APP_NAME }) },
        ],
      },
      {
        label: t('File'),
        submenu: [
          {
            label: t('New Note'),
            accelerator: 'Command+Shift+N',
            click: () => command('new-note'),
          },
          { type: 'separator' },
          {
            label: t('Import Markdown Notes…'),
            click: () => command('import'),
          },
          { type: 'separator' },
          { role: 'close', label: t('Close Window') },
        ],
      },
      {
        label: t('Edit'),
        submenu: [
          { role: 'undo', label: t('Undo') },
          { role: 'redo', label: t('Redo') },
          { type: 'separator' },
          { role: 'cut', label: t('Cut') },
          { role: 'copy', label: t('Copy') },
          { role: 'paste', label: t('Paste') },
          { role: 'selectAll', label: t('Select All') },
          { type: 'separator' },
          {
            label: t('Find Notes'),
            accelerator: 'Command+K',
            click: () => command('find'),
          },
        ],
      },
      {
        label: t('View'),
        submenu: [
          {
            label: t('Toggle Sidebar'),
            accelerator: 'Command+Shift+B',
            click: () => command('sidebar'),
          },
          {
            label: t('Toggle Note List'),
            accelerator: 'Command+Shift+L',
            click: () => command('list'),
          },
          { type: 'separator' },
          // No Reload item: Cmd+R must not refresh the app and drop its state.
          { role: 'togglefullscreen', label: t('Toggle Full Screen') },
        ],
      },
      { role: 'windowMenu', label: t('Window') },
      {
        role: 'help',
        label: t('Help'),
        submenu: [{ label: `${APP_NAME} ${app.getVersion()}`, enabled: false }],
      },
    ]),
  );

  const trusted = (event: IpcMainEvent | IpcMainInvokeEvent) => {
    const frame = event.senderFrame;
    return (
      frame &&
      event.sender === window?.webContents &&
      frame === event.sender.mainFrame &&
      isAppUrl(new URL(frame.url))
    );
  };
  // Serialize credential and server changes; a login can never cross an origin switch.
  let tail = Promise.resolve();
  const handle = (channel: string, operation: (input: unknown) => unknown) => {
    ipcMain.handle(`notex:${channel}`, (event, input: unknown) => {
      if (!trusted(event)) throw new Error('Untrusted desktop frame.');
      const next = tail.then(() => operation(input));
      tail = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    });
  };
  handle('settings', settings);
  handle('profile', auth.profile);
  handle('update-status', updates.status);
  handle('restart-for-update', updates.restart);
  // Not awaited: these run for a while, and IPC calls are serialized.
  handle('check-for-updates', () => {
    void checkForUpdates();
  });
  handle('download-update', () => {
    void updater
      ?.download()
      .catch((error: unknown) =>
        console.warn(`Could not download the ${APP_NAME} update.`, error),
      );
  });
  handle('paste', () => window?.webContents.paste());
  const saved = new Set<string>();
  handle('save-download', async (input) => {
    const { name, bytes } = (input ?? {}) as {
      name?: unknown;
      bytes?: unknown;
    };
    if (typeof name !== 'string' || !(bytes instanceof ArrayBuffer))
      throw new Error('Invalid download.');
    const safe = safeFileName(name);
    const folder = downloadPath();
    if (preferences.current.askWhereToSave) {
      const options = { defaultPath: join(folder, safe) };
      const choice = await (window
        ? dialog.showSaveDialog(window, options)
        : dialog.showSaveDialog(options));
      if (choice.canceled || !choice.filePath)
        throw new Error(downloadCancelled);
      await writeFile(choice.filePath, Buffer.from(bytes));
      saved.add(choice.filePath);
      return choice.filePath;
    }
    const ext = extname(safe);
    const stem = safe.slice(0, safe.length - ext.length);
    for (let index = 0; index < 1000; index += 1) {
      const path = join(folder, index ? `${stem} (${index})${ext}` : safe);
      try {
        await writeFile(path, Buffer.from(bytes), { flag: 'wx' });
        saved.add(path);
        return path;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
    throw new Error('Could not save download.');
  });
  // Note export: a throwaway, script-less window lays the note out for print.
  handle('print-pdf', async (input) => {
    if (typeof input !== 'string' || input.length > 50_000_000)
      throw new Error('Invalid note export.');
    const folder = await mkdtemp(join(app.getPath('temp'), 'notex-pdf-'));
    const file = join(folder, 'note.html');
    const page = new BrowserWindow({
      show: false,
      webPreferences: {
        javascript: false,
        partition: 'notex-print',
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    page.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    page.webContents.on('will-navigate', (event) => event.preventDefault());
    try {
      await writeFile(file, input, 'utf8');
      await page.loadFile(file);
      const pdf = await page.webContents.printToPDF({
        pageSize: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
      });
      return pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength);
    } finally {
      page.destroy();
      await rm(folder, { recursive: true, force: true });
    }
  });
  handle('show-in-folder', (input) => {
    if (typeof input !== 'string' || !saved.has(input))
      throw new Error('Unknown download.');
    shell.showItemInFolder(input);
  });
  // The page may not write the clipboard itself (no permissions are granted).
  ipcMain.handle('notex:copy', async (event, input: unknown) => {
    if (!trusted(event)) throw new Error('Untrusted desktop frame.');
    const { text, html } = (input ?? {}) as { text?: unknown; html?: unknown };
    if (
      typeof text !== 'string' ||
      typeof html !== 'string' ||
      text.length + html.length > 50_000_000
    )
      throw new Error('Invalid copy.');
    // Plain copies (code, links) carry no HTML; an empty HTML flavour would
    // paste nothing into rich text apps.
    if (!html) return clipboard.writeText(text);
    await clipboard.write([
      new ClipboardItem({ 'text/plain': text, 'text/html': html }),
    ]);
  });
  // An image (the bytes of a PNG, JPEG or similar) for the system clipboard.
  ipcMain.handle('notex:copy-image', async (event, bytes: unknown) => {
    if (!trusted(event)) throw new Error('Untrusted desktop frame.');
    if (!(bytes instanceof ArrayBuffer) || bytes.byteLength > 50_000_000)
      throw new Error('Invalid image.');
    const image = nativeImage.createFromBuffer(Buffer.from(bytes));
    if (image.isEmpty()) throw new Error('Not an image.');
    await clipboard.write([
      new ClipboardItem({
        'image/png': new Blob([new Uint8Array(image.toPNG())], {
          type: 'image/png',
        }),
      }),
    ]);
  });
  // Not queued behind the other calls: the panel stays open while it waits.
  ipcMain.handle('notex:choose-download-folder', async (event) => {
    if (!trusted(event)) throw new Error('Untrusted desktop frame.');
    const options = {
      defaultPath: downloadPath(),
      buttonLabel: 'Choose',
      properties: ['openDirectory', 'createDirectory'] as (
        'openDirectory' | 'createDirectory'
      )[],
    };
    const choice = await (window
      ? dialog.showOpenDialog(window, options)
      : dialog.showOpenDialog(options));
    return choice.canceled ? null : (choice.filePaths[0] ?? null);
  });
  handle('login', (input) => auth.login(input));
  handle('logout', async () => {
    await auth.logout();
    sync = 'signed-out';
    updateTray();
  });
  handle('take-quick-note', () => {
    const pending = quickNote;
    quickNote = false;
    return pending;
  });
  handle('save-settings', (input) => {
    const next = parsePreferences(input);
    const previous = preferences.current;
    if (next.apiOrigin !== previous.apiOrigin && auth.profile())
      throw new Error(t('Sign out before changing the server URL.'));
    if (next.launchAtLogin !== previous.launchAtLogin && !app.isPackaged)
      throw new Error(
        'Launch at login is only available in the installed app.',
      );
    registerShortcut(next.shortcut);
    if (shortcutWarning) throw new Error(shortcutWarning);
    try {
      writePrivate(preferencesPath, JSON.stringify(next));
    } catch (error) {
      registerShortcut(previous.shortcut);
      throw error;
    }
    preferences.current = next;
    if (next.launchAtLogin !== previous.launchAtLogin)
      app.setLoginItemSettings({ openAtLogin: next.launchAtLogin });
    if (next.runInMenuBar && !tray) createTray();
    if (!next.runInMenuBar && tray) {
      tray.destroy();
      tray = undefined;
    }
    return settings();
  });
  // Dragging an image out of a note: Finder needs a real file, so the bytes
  // go to a private temp folder (cleared on launch) and macOS takes the drag.
  const dragRoot = join(app.getPath('temp'), 'notex-drag');
  rmSync(dragRoot, { recursive: true, force: true });
  ipcMain.on('notex:drag-out', (event, input: unknown) => {
    const { name, bytes } = (input ?? {}) as {
      name?: unknown;
      bytes?: unknown;
    };
    if (
      !trusted(event) ||
      typeof name !== 'string' ||
      !(bytes instanceof ArrayBuffer) ||
      bytes.byteLength > 500 * 1024 * 1024
    )
      return;
    try {
      const folder = join(dragRoot, randomUUID());
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const file = join(folder, safeFileName(name));
      writeFileSync(file, Buffer.from(bytes), { mode: 0o600 });
      let icon = nativeImage.createFromPath(file);
      if (icon.isEmpty()) icon = nativeImage.createFromPath(iconPath);
      const { width, height } = icon.getSize();
      if (width > 128 || height > 128)
        icon =
          width >= height
            ? icon.resize({ width: 128 })
            : icon.resize({ height: 128 });
      event.sender.startDrag({ file, icon });
    } catch (error) {
      console.error('Could not drag the file out', error);
    }
  });
  ipcMain.on('notex:theme', (event, theme: unknown) => {
    const source = desktopThemes.find((name) => name === theme);
    if (trusted(event) && source) nativeTheme.themeSource = source;
  });
  ipcMain.on('notex:sync', (event, status: unknown) => {
    if (
      trusted(event) &&
      typeof status === 'string' &&
      Object.hasOwn(syncLabels, status)
    ) {
      sync = status as DesktopSync;
      updateTray();
    }
  });
  app.on('activate', show);
  app.on('second-instance', show);
  app.on('window-all-closed', () => {
    if (
      quitWhenAllClosed({
        platform: process.platform,
        runInMenuBar: preferences.current.runInMenuBar,
      })
    )
      app.quit();
  });
  let finishQuit: (() => void) | undefined;
  ipcMain.on('notex:quit-flushed', (event) => {
    if (trusted(event)) finishQuit?.();
  });
  app.on('before-quit', (event) => {
    if (quitting || !window || window.webContents.isLoading()) {
      quitting = true;
      return;
    }
    event.preventDefault();
    if (finishQuit) return;
    const timer = setTimeout(() => finishQuit?.(), desktopQuitGraceMs);
    finishQuit = () => {
      clearTimeout(timer);
      finishQuit = undefined;
      quitting = true;
      app.quit();
    };
    window.webContents.send('notex:before-quit');
  });
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    updater?.installOnExit();
  });
  createWindow();
  if (updater) {
    void updater.cleanUp();
    const check = () =>
      void backgroundCheck().catch((error: unknown) =>
        console.warn(`Could not check for a ${APP_NAME} update.`, error),
      );
    const first = setTimeout(check, 5_000);
    const interval = setInterval(check, 60 * 60 * 1000);
    app.once('will-quit', () => {
      clearTimeout(first);
      clearInterval(interval);
    });
  }
};

if (!app.requestSingleInstanceLock()) app.quit();
else
  void app
    .whenReady()
    .then(start)
    .catch(() => {
      dialog.showErrorBox(
        APP_NAME,
        t(
          'Could not start {app}. Check the desktop preferences and app files.',
          { app: APP_NAME },
        ),
      );
      app.quit();
    });
