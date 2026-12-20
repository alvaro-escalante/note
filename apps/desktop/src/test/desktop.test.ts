import assert from 'node:assert/strict';
import {
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import type { DesktopBridge } from '../shared/contract.js';
import { appProtocol } from '../protocol/protocol.js';
import { parsePreferences, defaults } from '../settings/settings.js';
import { newTokenStore } from '../auth/token-store.js';
import { desktopUpdates } from '../updates/updates.js';
import {
  isNewer,
  macRelease,
  parseChecksum,
  parseRepo,
  releaseSection,
} from '../updates/release-feed.js';
import { hideOnClose, quitWhenAllClosed } from '../window/window-lifecycle.js';

const id = '18ec3033-a88f-40f3-af2a-4228c46f9352';
const token = 'A'.repeat(43);
const origin = 'https://notes.example.test';
const credential = { id, token, profile: { id, email: 'person@example.test' } };

test('serves only the configured system fonts', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'notex-fonts-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const font = join(dir, 'SF-Mono-Regular.otf');
  await writeFile(font, 'OTTO');
  const handle = appProtocol({
    webRoot: dir,
    api: () => ({ origin }),
    systemFonts: { '/system-fonts/sf-mono-regular.otf': font },
  });
  const get = (path: string) => handle(new Request(`app://notex${path}`));
  const served = await get('/system-fonts/sf-mono-regular.otf');
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'font/otf');
  assert.equal(await served.text(), 'OTTO');
  for (const path of [
    '/system-fonts/missing.otf',
    '/system-fonts/constructor',
    '/system-fonts/SF-Mono-Regular.otf',
  ])
    assert.equal((await get(path)).status, 404, path);
  const missing = appProtocol({
    webRoot: dir,
    api: () => ({ origin }),
    systemFonts: { '/system-fonts/x.otf': join(dir, 'gone.otf') },
  });
  assert.equal(
    (await missing(new Request('app://notex/system-fonts/x.otf'))).status,
    404,
  );
});

test('shell routes fall back, assets keep their types and unsafe paths are denied', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'notex-protocol-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'index.html'), '<main>offline</main>');
  await writeFile(join(dir, 'client.js'), 'export {}');
  await symlink('/etc/hosts', join(dir, 'outside.txt'));
  const handle = appProtocol({ webRoot: dir, api: () => ({ origin }) });
  const get = (path: string) => handle(new Request(`app://notex${path}`));
  const shell = await get(`/app/note/${id}`);
  assert.equal(await shell.text(), '<main>offline</main>');
  assert.match(
    shell.headers.get('content-security-policy')!,
    /script-src 'self' 'wasm-unsafe-eval';/,
  );
  assert.equal(
    (await get('/client.js')).headers.get('content-type'),
    'text/javascript',
  );
  for (const path of [
    '/assets/missing.js',
    '/outside.txt',
    '/%2fetc/hosts',
    '/sync/missing',
    '/auth/token',
  ])
    assert.equal((await get(path)).status, 404, path);
  assert.equal((await handle(new Request('app://other/'))).status, 403);
  assert.equal(
    (
      await handle(
        new Request('app://notex/', {
          headers: { Origin: 'https://other.example.test' },
        }),
      )
    ).status,
    403,
  );
});

test('proxy authenticates sync, tus and attachments without forwarding redirects or cookies', async () => {
  const calls: Request[] = [];
  let upstream = new Response(null, {
    status: 201,
    headers: {
      Location: `${origin}/uploads/${id}`,
      'Upload-Offset': '0',
      'Set-Cookie': 'example=1',
    },
  });
  let signedIn = true;
  const handle = appProtocol({
    webRoot: '/unused',
    api: () => ({ origin, token: signedIn ? token : undefined }),
    fetch: async (target, init) => {
      calls.push(new Request(target, init));
      return upstream;
    },
  });
  const created = await handle(
    new Request('app://notex/uploads', {
      method: 'POST',
      headers: {
        'Upload-Length': '2',
        'Tus-Resumable': '1.0.0',
        Cookie: 'browser=1',
      },
    }),
  );
  assert.equal(created.status, 201);
  assert.equal(created.headers.get('location'), `/uploads/${id}`);
  assert.equal(created.headers.get('set-cookie'), null);
  assert.equal(calls[0]?.headers.get('authorization'), `Bearer ${token}`);
  assert.equal(calls[0]?.headers.get('cookie'), null);
  assert.equal(calls[0]?.headers.get('upload-length'), '2');
  upstream = new Response(null, {
    status: 204,
    headers: { 'Upload-Offset': '2' },
  });
  const patched = await handle(
    new Request(`app://notex/uploads/${id}`, {
      method: 'PATCH',
      headers: { 'Upload-Offset': '0' },
      body: 'ok',
    }),
  );
  assert.equal(patched.headers.get('upload-offset'), '2');
  assert.equal(await calls[1]?.text(), 'ok');
  upstream = new Response('{"changes":[]}', {
    headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(
    (
      await handle(
        new Request('app://notex/sync/pull?since=0', {
          headers: { 'X-Notex-Account': id, 'X-Notex-Manual-Order': '1' },
        }),
      )
    ).status,
    200,
  );
  assert.equal(calls[2]?.headers.get('x-notex-account'), id);
  // Without it the server leaves out positions and drags snap back.
  assert.equal(calls[2]?.headers.get('x-notex-manual-order'), '1');
  upstream = new Response('file', { headers: { 'Content-Type': 'text/html' } });
  const file = await handle(
    new Request(`app://notex/attachments/${id}`, {
      headers: { Range: 'bytes=0-3' },
    }),
  );
  assert.equal(file.headers.get('content-disposition'), 'attachment');
  assert.equal(file.headers.get('content-type'), 'application/octet-stream');
  assert.equal(calls[3]?.headers.get('range'), 'bytes=0-3');
  upstream = Response.redirect('https://elsewhere.example.test');
  assert.equal(
    (await handle(new Request('app://notex/sync/pull'))).status,
    502,
  );
  assert.equal(calls[4]?.redirect, 'manual');
  signedIn = false;
  assert.equal(
    (await handle(new Request('app://notex/sync/pull'))).status,
    401,
  );
  assert.equal(calls.length, 5);
});

test('token store keeps the sign-in in a private file, not the Keychain', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'notex-credential-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'credential.bin');
  const store = newTokenStore(path);
  assert.equal(store.load(), undefined);
  store.save(credential);
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), credential);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.deepEqual(newTokenStore(path).load(), credential);
  // A credential encrypted by the Keychain before: signed out, once.
  await writeFile(path, Buffer.from('v10 old ciphertext'));
  assert.equal(newTokenStore(path).load(), undefined);
  await writeFile(path, JSON.stringify({ ...credential, token: 'short' }));
  assert.equal(newTokenStore(path).load(), undefined);
  store.clear();
  assert.equal(store.load(), undefined);
});

test('preload exposes named operations only and never passes the IPC event to the renderer', async () => {
  let bridge!: DesktopBridge;
  let subscribed: ((event: object, command: string) => void) | undefined;
  const calls: unknown[][] = [];
  runInNewContext(
    await readFile(new URL('../preload.cjs', import.meta.url), 'utf8'),
    {
      exports: {},
      require(name: string) {
        assert.equal(name, 'electron');
        return {
          contextBridge: {
            exposeInMainWorld(key: string, value: DesktopBridge) {
              assert.equal(key, 'notexDesktop');
              bridge = value;
            },
          },
          ipcRenderer: {
            invoke: async (...args: unknown[]) => {
              calls.push(args);
            },
            send: (...args: unknown[]) => {
              calls.push(args);
            },
            on(channel: string, fn: typeof subscribed) {
              assert.equal(channel, 'notex:command');
              subscribed = fn;
            },
            removeListener(channel: string, fn: typeof subscribed) {
              assert.equal(channel, 'notex:command');
              assert.equal(fn, subscribed);
              subscribed = undefined;
            },
          },
        };
      },
    },
  );
  assert.deepEqual(Object.keys(bridge).sort(), [
    'checkForUpdates',
    'chooseDownloadFolder',
    'copy',
    'copyImage',
    'downloadUpdate',
    'dragOut',
    'login',
    'logout',
    'onBeforeQuit',
    'onCommand',
    'onUpdate',
    'paste',
    'printPdf',
    'profile',
    'restartForUpdate',
    'saveDownload',
    'saveSettings',
    'setTheme',
    'settings',
    'showInFolder',
    'syncStatus',
    'takeQuickNote',
    'updateStatus',
  ]);
  const received: unknown[][] = [];
  const unsubscribe = bridge.onCommand((...args) => {
    received.push(args);
  });

  subscribed?.({ sender: 'private' }, 'new-note');
  assert.deepEqual(received, [['new-note']]);
  unsubscribe();
  assert.equal(subscribed, undefined);
  await bridge.logout();
  bridge.syncStatus('error');
  bridge.setTheme?.('light');
  assert.deepEqual(calls, [
    ['notex:logout'],
    ['notex:sync', 'error'],
    ['notex:theme', 'light'],
  ]);
});

test('desktop updates only restart after a download and an explicit request', () => {
  const states: string[] = [];
  let installs = 0;
  const updates = desktopUpdates(
    () => {
      installs++;
    },
    ({ status }) => states.push(status),
  );
  assert.throws(updates.restart, /No desktop update/);
  updates.downloaded('0.4.2');
  assert.deepEqual(updates.status(), { status: 'ready', version: '0.4.2' });
  assert.equal(installs, 0);
  updates.restart();
  assert.throws(updates.restart, /No desktop update/);
  assert.equal(installs, 1);
  updates.cancelled();
  updates.restart();
  updates.failed();
  assert.deepEqual(states, [
    'ready',
    'restarting',
    'ready',
    'restarting',
    'failed',
  ]);
});

test('update states: found, downloading with progress, failed, ready', () => {
  const states: string[] = [];
  const updates = desktopUpdates(
    () => undefined,
    ({ status }) => states.push(status),
  );
  updates.available({ version: '1.9.4', notes: '## Note 1.9.4 · x' });
  updates.downloading({ version: '1.9.4', notes: '## Note 1.9.4 · x' });
  updates.progress(40, 100);
  assert.deepEqual(updates.status(), {
    status: 'downloading',
    version: '1.9.4',
    notes: '## Note 1.9.4 · x',
    received: 40,
    total: 100,
  });
  assert.throws(updates.restart, /No desktop update/);
  updates.dropped('offline');
  assert.deepEqual(updates.status(), {
    status: 'available',
    version: '1.9.4',
    notes: '## Note 1.9.4 · x',
    error: 'offline',
  });
  updates.downloading({ version: '1.9.4' });
  updates.downloaded('1.9.4');
  updates.dropped('late');
  updates.available({ version: '1.9.5' });
  assert.deepEqual(updates.status(), { status: 'ready', version: '1.9.4' });
  assert.deepEqual(states, [
    'available',
    'downloading',
    'downloading',
    'available',
    'downloading',
    'ready',
  ]);
});

test('update feed picks a newer stable release with its universal DMG', () => {
  assert.equal(isNewer('1.10.0', '1.9.3'), true);
  assert.equal(isNewer('v2.0.0', '1.9.3'), true);
  assert.equal(isNewer('1.9.3', '1.9.3'), false);
  assert.equal(isNewer('1.9.2', '1.9.3'), false);
  assert.equal(isNewer('1.9.4-beta', '1.9.3'), false);
  const api = 'https://api.github.com/repos/o/r/releases/assets';
  const release = {
    tag_name: 'v1.9.4',
    draft: false,
    prerelease: false,
    assets: [
      { name: 'Note-1.9.4-universal.dmg', url: `${api}/1` },
      { name: 'Note-1.9.4-universal.dmg.sha256', url: `${api}/2` },
      { name: 'Note-1.9.4.apk', url: `${api}/3` },
    ],
  };
  assert.deepEqual(macRelease(release, 'Note'), {
    version: '1.9.4',
    dmg: { name: 'Note-1.9.4-universal.dmg', url: `${api}/1` },
    checksum: { name: 'Note-1.9.4-universal.dmg.sha256', url: `${api}/2` },
  });
  assert.equal(macRelease({ ...release, prerelease: true }, 'Note'), undefined);
  assert.equal(
    macRelease({ ...release, tag_name: 'nightly' }, 'Note'),
    undefined,
  );
  assert.equal(
    macRelease({ ...release, assets: release.assets.slice(0, 1) }, 'Note'),
    undefined,
  );
  assert.equal(
    macRelease(
      {
        ...release,
        assets: release.assets.map((asset) => ({
          ...asset,
          url: 'https://example.test/x',
        })),
      },
      'Note',
    ),
    undefined,
  );
  assert.equal(macRelease(null, 'Note'), undefined);
  const hash = 'a'.repeat(64);
  assert.equal(parseChecksum(`${hash}  Note.dmg\n`, 'Note.dmg'), hash);
  assert.equal(parseChecksum(`${hash}  Other.dmg\n`, 'Note.dmg'), undefined);
  assert.equal(parseChecksum('nope', 'Note.dmg'), undefined);
  const md = [
    '<!-- ## Note 9.9.9 · 2026-01-01 -->',
    '## Next',
    '',
    '## Note 1.9.4 · 2026-12-13',
    '',
    'Headline',
    '',
    '- One',
    '',
    '## Note 1.9.3 · 2026-12-12',
    '- Old',
  ].join('\n');
  assert.equal(
    releaseSection(md, '1.9.4'),
    '## Note 1.9.4 · 2026-12-13\n\nHeadline\n\n- One',
  );
  assert.equal(releaseSection(md, '9.9.9'), undefined);
  assert.equal(releaseSection(md, '1.9'), undefined);
  assert.equal(parseRepo(' alvaro/note '), 'alvaro/note');
  assert.equal(parseRepo('https://github.com/a/b'), '');
  assert.equal(parseRepo(undefined), '');
});

test('preferences require HTTPS off loopback and validate shortcut syntax', () => {
  assert.deepEqual(parsePreferences(defaults), defaults);
  // No server until one is chosen (a build without NOTE_SERVER).
  assert.equal(parsePreferences({ ...defaults, apiOrigin: '' }).apiOrigin, '');
  assert.equal(
    parsePreferences({ ...defaults, apiOrigin: 'http://127.0.0.1:3000/' })
      .apiOrigin,
    'http://127.0.0.1:3000',
  );
  for (const apiOrigin of [
    'http://example.test',
    'https://user@example.test',
    'https://example.test/path',
  ])
    assert.throws(() => parsePreferences({ ...defaults, apiOrigin }), /HTTPS/);
  assert.throws(
    () => parsePreferences({ ...defaults, shortcut: 'N' }),
    /two or more/,
  );
});

test('download preferences default to Downloads and validate the folder', () => {
  const { downloadFolder: _folder, askWhereToSave: _ask, ...older } = defaults;
  void _folder;
  void _ask;
  assert.deepEqual(parsePreferences(older), defaults);
  assert.deepEqual(
    parsePreferences({
      ...defaults,
      downloadFolder: '/Users/me/Desktop',
      askWhereToSave: true,
    }),
    { ...defaults, downloadFolder: '/Users/me/Desktop', askWhereToSave: true },
  );
  assert.throws(
    () => parsePreferences({ ...defaults, downloadFolder: 'relative/path' }),
    /download settings/,
  );
  assert.throws(
    () => parsePreferences({ ...defaults, askWhereToSave: 'yes' }),
    /download settings/,
  );
});

test('closing the Mac window hides it and keeps the app running until quit', () => {
  const mac = { platform: 'darwin' as const, runInMenuBar: false };
  assert.equal(hideOnClose({ ...mac, quitting: false }), true);
  assert.equal(hideOnClose({ ...mac, quitting: true }), false);
  assert.equal(quitWhenAllClosed(mac), false);
  const linux = { platform: 'linux' as const, runInMenuBar: false };
  assert.equal(hideOnClose({ ...linux, quitting: false }), false);
  assert.equal(quitWhenAllClosed(linux), true);
  assert.equal(
    hideOnClose({ platform: 'win32', runInMenuBar: true, quitting: false }),
    true,
  );
});
