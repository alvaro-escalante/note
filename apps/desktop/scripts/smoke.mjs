import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import console from 'node:console';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  cp,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { URL } from 'node:url';
import { seedProfile } from './profile-seed.mjs';
import { upgradeFixture } from './upgrade-fixture.mjs';
import branding from '../src/branding.json' with { type: 'json' };

const { APP_NAME } = branding;
const dev = process.argv[2] === '--dev';
const profiling = process.argv.includes('--profile');
const unavailable = process.argv.find((arg) =>
  ['--blocked', '--hanging', '--offline'].includes(arg),
);
const upgrade = process.argv
  .find((arg) => arg.startsWith('--upgrade-from='))
  ?.slice(15);
const binary = dev
  ? 'pnpm'
  : (process.argv[2] ??
    `apps/desktop/dist/release/mac/${APP_NAME}.app/Contents/MacOS/${APP_NAME}`);
const root = await mkdtemp(join(tmpdir(), 'notex-smoke-'));
let profile = join(root, 'baseline');
let executable = upgrade || binary;
const account = '29151ac3-fcf2-4e84-a98f-78afe758308a';
const tokenId = '8d0b507e-2b18-49b0-b8f8-02980973f470';
const attachment = '99ea16f5-0570-416f-99de-ce1195badf97';
const fixtureToken = 'A'.repeat(43);
let pushed = false;
let revoked = false;
let offline = false;
let upgraded = false;
let unavailableRequests = 0;
const pullCursors = [];
const appliedOps = [];
const uploadBodies = [];
let uploadCreates = 0;
const connections = new Set();
const stalled = new Set();
const server = createServer(async (req, res) => {
  const json = (body, status = 200) =>
    res
      .writeHead(status, { 'Content-Type': 'application/json' })
      .end(JSON.stringify(body));
  if (offline && upgraded) unavailableRequests++;
  if (offline && unavailable === '--hanging') {
    req.resume();
    stalled.add(res);
    res.once('close', () => stalled.delete(res));
    return;
  }
  if (offline && unavailable === '--blocked') return req.socket.destroy();
  if (offline) return res.writeHead(503).end();
  if (req.url === '/auth/token' && req.method === 'POST') {
    req.resume();
    return json({ id: tokenId, token: fixtureToken }, 201);
  }
  if (req.headers.authorization !== `Bearer ${fixtureToken}` || revoked)
    return res.writeHead(401).end();
  if (req.url === '/me') {
    if (upgraded && unavailable) offline = true;
    return json({ id: account, email: 'smoke@example.test' });
  }
  if (
    req.url?.startsWith('/sync/pull?') &&
    req.headers['x-notex-account'] === account
  ) {
    const since = new URL(req.url, 'http://localhost').searchParams.get(
      'since',
    );
    if (upgraded) pullCursors.push(since);
    return json({ changes: [], nextCursor: since ?? '0', hasMore: false });
  }
  if (req.url === '/sync/push' && req.headers['x-notex-account'] === account) {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { operations } = JSON.parse(body);
    return json({
      results: operations.map(({ opId, id, kind, action, input }) => {
        if (upgraded) appliedOps.push(opId);
        if (kind !== 'note' || action !== 'create')
          return { opId, status: 'applied' };
        pushed = true;
        const { body, editedAt, folderId = null, pinned = false } = input;
        return {
          opId,
          status: 'applied',
          current: {
            kind: 'note',
            row: {
              id,
              body,
              folderId,
              pinned,
              editedAt,
              updatedAt: editedAt,
              createdAt: editedAt,
              deletedAt: null,
              version: 1,
              serverSeq: upgraded ? '43' : '1',
              title: '',
              preview: '',
              bodyText: '',
              bodyHash: '',
              tagIds: [],
            },
          },
        };
      }),
    });
  }
  if (req.url === '/uploads' && req.headers['tus-resumable'] === '1.0.0') {
    uploadCreates++;
    return res
      .writeHead(201, {
        Location: `http://127.0.0.1:${server.address().port}/uploads/${attachment}`,
      })
      .end();
  }
  if (req.url === `/uploads/${attachment}` && req.method === 'PATCH') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bytes = globalThis.Buffer.concat(chunks);
    uploadBodies.push(bytes.toString());
    return res.writeHead(204, { 'Upload-Offset': String(bytes.length) }).end();
  }
  if (req.url === `/attachments/${attachment}`)
    return res
      .writeHead(200, { 'Content-Type': 'application/octet-stream' })
      .end('smoke attachment');
  if (req.url === `/auth/tokens/${tokenId}` && req.method === 'DELETE') {
    revoked = true;
    return res.writeHead(204).end();
  }
  res.writeHead(404).end();
});
server.on('connection', (connection) => {
  connections.add(connection);
  connection.once('close', () => connections.delete(connection));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const api = `http://127.0.0.1:${server.address().port}`;
const launch = () =>
  spawn(
    executable,
    [
      ...(dev ? ['dev:desktop'] : []),
      `--user-data-dir=${profile}`,
      '--use-mock-keychain',
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0',
      '--headless',
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
let child = launch();
let exited = once(child, 'exit');
let socket;
let browserEndpoint;
async function until(description, probe) {
  const end = Date.now() + 25_000;
  while (Date.now() < end) {
    if (child.exitCode !== null) throw new Error(`${APP_NAME} exited early.`);
    const result = await probe();
    if (result) return result;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${description}.`);
}
async function attach() {
  const port = await until('DevTools port', async () => {
    const file = await readFile(
      join(profile, 'DevToolsActivePort'),
      'utf8',
    ).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!file) return;
    const [port, path] = file.split('\n');
    browserEndpoint = `ws://127.0.0.1:${port}${path}`;
    return port;
  });
  const page = await until('app window', async () => {
    const pages = await (
      await globalThis.fetch(`http://127.0.0.1:${port}/json/list`)
    ).json();
    return pages.find(({ url }) => url.startsWith('app://notex/'));
  });
  socket = new globalThis.WebSocket(page.webSocketDebuggerUrl);
  await Promise.race([once(socket, 'open'), exited]);
}
async function quit() {
  socket.close();
  const browser = new globalThis.WebSocket(browserEndpoint);
  await once(browser, 'open');
  browser.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
  try {
    await Promise.race([
      exited,
      delay(5000).then(() => {
        if (child.exitCode === null) throw new Error('App did not quit.');
      }),
    ]);
  } finally {
    browser.close();
  }
  await rm(join(profile, 'DevToolsActivePort'), { force: true });
}
async function restart() {
  await quit();
  child = launch();
  exited = once(child, 'exit');
  await attach();
}
try {
  await attach();
  let serial = 0;
  const command = async (method, params = {}) => {
    const id = ++serial;
    const reply = new Promise((resolve) => {
      function receive(event) {
        const message = JSON.parse(event.data);
        if (message.id !== id) return;
        socket.removeEventListener('message', receive);
        resolve(message);
      }
      socket.addEventListener('message', receive);
    });
    socket.send(
      JSON.stringify({
        id,
        method,
        params,
      }),
    );
    const { result, error } = await Promise.race([
      reply,
      exited.then(() => {
        throw new Error(`${APP_NAME} exited during evaluation.`);
      }),
    ]);
    if (error || result.exceptionDetails)
      throw new Error(
        error?.message ??
          result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text,
      );
    return result;
  };
  const evaluate = async (expression) =>
    (
      await command('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      })
    ).result.value;
  await until('offline sign-in screen', () =>
    evaluate('!!document.querySelector("input[name=email]")'),
  );
  assert.deepEqual(
    await evaluate(`(async () => {
    const response = await fetch('/app/note/test');
    const cache = await caches.open('notex-smoke');
    const key = 'https://cache.invalid/shell';
    await cache.put(key, response);
    const cached = await cache.match(key);
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('notex-smoke');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => { request.result.close(); resolve(true); };
    });
    return {
      origin: location.origin, secure: isSecureContext, node: typeof require,
      bridge: typeof window.notexDesktop?.profile, cache: !!cached, database,
      signedOut: (await fetch('/sync/pull')).status === 401,
    };
  })()`),
    {
      origin: 'app://notex',
      secure: true,
      node: 'undefined',
      bridge: 'function',
      cache: true,
      database: true,
      signedOut: true,
    },
  );
  await evaluate(`(async () => {
    const settings = await notexDesktop.settings();
    await notexDesktop.saveSettings({ ...settings, shortcut: '', apiOrigin: ${JSON.stringify(api)} });
    setTimeout(() => location.reload(), 50);
  })()`);
  await delay(400);
  await until('sign-in with local fixture', () =>
    evaluate('!!document.querySelector("input[name=email]")'),
  );
  const signIn = () =>
    evaluate(`(() => {
    const email = document.querySelector('input[name=email]');
    const password = document.querySelector('input[name=password]');
    email.value = 'smoke@example.test';
    password.value = 'fixture-password';
    email.form.requestSubmit();
  })()`);
  const workspace = () =>
    until('signed-in workspace', () =>
      evaluate(
        '!!document.querySelector(\'.workspace [aria-label="New note"]\')',
      ),
    );
  await signIn();
  await workspace();

  if (upgrade) {
    const database = `notex-desktop:${api}:account:${account}`;
    await until('account database', () =>
      evaluate(
        `indexedDB.databases().then(dbs => dbs.some(db => db.name === ${JSON.stringify(database)}))`,
      ),
    );
    offline = true;
    const ids = await evaluate(
      `(${seedProfile})(${JSON.stringify(database)}, 3)`,
    );
    const fixture = {
      noteId: ids[1],
      queuedId: randomUUID(),
      opId: randomUUID(),
      attachment,
      payload: 'upgrade attachment',
    };
    const snapshot = (seed = false) =>
      evaluate(
        `(${upgradeFixture})(${JSON.stringify(database)}, ${JSON.stringify(fixture)}, ${seed})`,
      );
    await snapshot(true);
    const before = await snapshot();
    assert.deepEqual(before.notes, [...ids].sort());
    assert.equal(before.cursor, '42');
    assert.equal(before.outbox[0].opId, fixture.opId);
    assert.equal(before.blob, fixture.payload);
    assert.match(before.draft, /Recovered upgrade draft/);
    await quit();
    const credential = (await readdir(profile)).find((name) =>
      /^credential-.*\.bin$/.test(name),
    );
    assert.ok(credential, 'baseline did not persist a fixture credential');
    const baseline = profile;
    profile = join(root, 'upgrade-copy');
    await cp(baseline, profile, { recursive: true });
    if (unavailable === '--offline') await rm(join(profile, credential));
    else
      await writeFile(
        join(profile, credential),
        'unreadable fixture ciphertext',
      );
    executable = binary;
    upgraded = true;
    offline = !!unavailable;
    child = launch();
    exited = once(child, 'exit');
    await attach();
    await until('upgrade sign-in screen', () =>
      evaluate(
        'document.title === "Note" && !!document.querySelector("input[name=email]")',
      ),
    );
    assert.deepEqual(await snapshot(), before);
    const backups = await readdir(`${profile}-backups`);
    assert.equal(backups.length, 1);
    assert.deepEqual(
      (await readdir(join(`${profile}-backups`, backups[0]))).sort(),
      ['IndexedDB', 'Local Storage'],
    );
    offline = false;
    await signIn();
    await workspace();
    if (unavailable) {
      await until(
        'authenticated request during an API outage',
        () => unavailableRequests > 0,
      );
      if (unavailable === '--hanging') {
        await delay(500);
        assert.ok(stalled.size, 'fixture did not hold a request open');
        for (const response of stalled) response.writeHead(503).end();
      }
      offline = false;
      await evaluate('window.dispatchEvent(new Event("online"))');
    }
    await until('incremental sync and pending upload', async () => {
      const contents = await snapshot();
      return (
        contents.cursor === '42' &&
        !contents.outbox.length &&
        contents.uploadState === 'uploaded'
      );
    });
    assert.equal(pullCursors[0], '42');
    await restart();
    await workspace();
    const after = await snapshot();
    assert.deepEqual(after.notes, [...ids, fixture.queuedId].sort());
    assert.equal(after.cursor, '42');
    assert.equal(after.blob, undefined);
    assert.equal(appliedOps.filter((id) => id === fixture.opId).length, 1);
    assert.equal(uploadCreates, 1);
    assert.deepEqual(uploadBodies, [fixture.payload]);
    assert.deepEqual(await readdir(`${profile}-backups`), backups);
    console.log(
      `Upgrade preserved local data and resumed sync once (${unavailable ?? 'connected'}).`,
    );
  } else if (profiling) {
    const database = `notex-desktop:${api}:account:${account}`;
    await until('local notes database', () =>
      evaluate(
        `indexedDB.databases().then(dbs => dbs.some(db => db.name === ${JSON.stringify(database)}))`,
      ),
    );
    const ids = await evaluate(`(${seedProfile})(${JSON.stringify(database)})`);
    assert.equal(ids.length, 1000);
    await command('Page.enable');
    await command('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const renderers = new Map();
        window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
          supportsFiber: true,
          renderers,
          inject(renderer) {
            const id = renderers.size + 1;
            renderers.set(id, renderer);
            return id;
          },
          onCommitFiberRoot() {},
          onCommitFiberUnmount() {},
        };
      })()`,
    });
    await command('Page.reload');
    await until('seeded list', () =>
      evaluate(
        '!!window.__REACT_DEVTOOLS_GLOBAL_HOOK__ && !!document.querySelector(".note-row")',
      ).catch((error) => {
        if (/context|navigation/i.test(error.message)) return false;
        throw error;
      }),
    );
    const result = await evaluate(`(() => {
      const paints = Object.fromEntries(performance.getEntriesByType('paint').map(p => [p.name, p.startTime]));
      const renderers = [...(window.__REACT_DEVTOOLS_GLOBAL_HOOK__?.renderers ?? [])].map(([, r]) => ({ version: r.version, bundleType: r.bundleType }));
      window.samples = [];
      window.tasks = [];
      new PerformanceObserver(list => tasks.push(...list.getEntries().map(e => e.duration))).observe({type:'longtask'});
      return { paints, renderers };
    })()`);
    assert.ok(
      result.renderers.length,
      'React did not register with the profiler hook.',
    );
    assert.ok(
      result.renderers.every(({ bundleType }) => bundleType === 0),
      'The packaged renderer must use production React.',
    );
    await command('Profiler.enable');
    await command('Profiler.start');
    for (const [index, name] of [
      'empty',
      'page',
      'large',
      'codeTasks',
    ].entries()) {
      await evaluate(`(() => {
        window.openStarted = performance.now();
        const title = ${JSON.stringify(['Untitled note', 'Profile page', 'Profile 20k', 'Profile code and tasks'][index])};
        [...document.querySelectorAll('.note-row')].find(row => row.querySelector('strong').textContent === title).click();
      })()`);
      await until(name, () =>
        evaluate(
          `location.pathname.endsWith(${JSON.stringify(ids[index])}) && !!document.querySelector(".tiptap")`,
        ),
      );
      const openMs = await evaluate(
        'new Promise(r => requestAnimationFrame(() => r(performance.now() - openStarted)))',
      );
      await evaluate(`(() => {
        const editor = document.querySelector('.tiptap');
        editor.focus();
        getSelection().collapse(editor.firstElementChild, 0);
        samples.length = tasks.length = 0;
        editor.addEventListener('beforeinput', () => {
          const start = performance.now();
          requestAnimationFrame(() => requestAnimationFrame(() => samples.push(performance.now() - start)));
        });
      })()`);
      for (let i = 0; i < 12; i++) {
        await command('Input.insertText', { text: 'x' });
        await delay(45);
      }
      result[name] = { openMs, ...(await evaluate('({samples, tasks})')) };
    }
    result.create = await evaluate(`new Promise((resolve, reject) => {
      const previous = location.pathname;
      const previousEditor = document.querySelector('.tiptap');
      const start = performance.now();
      document.querySelector('[aria-label="New note"]').click();
      const check = () => {
        const editor = document.querySelector('.tiptap');
        if (location.pathname !== previous && editor !== previousEditor &&
            editor?.contains(document.activeElement))
          return resolve({ focusedMs: performance.now() - start });
        if (performance.now() - start > 5000) return reject(new Error('New note never focused'));
        requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    })`);
    result.paste = await evaluate(`new Promise((resolve, reject) => {
      const editor = document.querySelector('.tiptap');
      const html = '<p style="color:red"><span class="import"><strong>rich paste paragraph for profiling</strong></span></p>'.repeat(4000) + '<p>Paste profile end</p>';
      const data = new DataTransfer();
      data.setData('text/html', html);
      const start = performance.now();
      editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      const dispatchMs = performance.now() - start;
      const check = () => {
        if (editor.textContent.includes('Paste profile end'))
          return resolve({ bytes: html.length, dispatchMs, frameMs: performance.now() - start });
        if (performance.now() - start > 5000) return reject(new Error('Large paste did not apply'));
        requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    })`);
    result.scroll = await evaluate(`new Promise((resolve, reject) => {
      const list = document.querySelector('.note-list');
      const previous = list.querySelector('.note-row')?.textContent;
      const start = performance.now();
      list.scrollTop = list.scrollHeight;
      const check = () => {
        if (list.scrollTop > 0 && list.querySelector('.note-row')?.textContent !== previous)
          return resolve({ frameMs: performance.now() - start, rowsMounted: list.querySelectorAll('.note-row').length });
        if (performance.now() - start > 5000) return reject(new Error('Virtual list did not scroll'));
        requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    })`);
    const { profile: cpu } = await command('Profiler.stop');
    const hot = cpu.nodes
      .filter((node) => node.hitCount)
      .sort((a, b) => b.hitCount - a.hitCount)
      .slice(0, 15);
    console.log(JSON.stringify({ ...result, hot }, null, 2));
  } else if (unavailable) {
    offline = true;
    const unique = 'Local persistence sentinel';
    const folder = 'Offline folder';
    const tag = 'Offline tag';
    const clickButton = (selector, text) =>
      until(`button ${text}`, () =>
        evaluate(`(() => {
          const button = [...document.querySelectorAll(${JSON.stringify(selector)})]
            .find(button => (button.getAttribute('aria-label') ?? button.textContent.trim()) === ${JSON.stringify(text)} && !button.disabled);
          button?.click();
          return !!button;
        })()`),
      );
    const openActions = () =>
      until('note actions', () =>
        evaluate(`(() => {
          const button = document.querySelector('[aria-label="Note actions"]');
          if (!button) return false;
          if (button.getAttribute('aria-expanded') !== 'true') button.click();
          return true;
        })()`),
      );
    const search = '[aria-label="Search notes"]';
    const findNote = (present = true) =>
      evaluate(
        `[...document.querySelectorAll('.note-row')].some(row => row.textContent.includes(${JSON.stringify(unique)})) === ${present}`,
      );
    const reopenNote = () =>
      until('open sentinel note', () =>
        evaluate(`(() => {
          const row = [...document.querySelectorAll('.note-row')].find(row => row.textContent.includes(${JSON.stringify(unique)}));
          row?.click();
          return !!row;
        })()`),
      );
    const clickNew = `document.querySelector('[aria-label="New note"]').click()`;
    await evaluate(clickNew);
    await until('offline editor focus', () =>
      evaluate('document.activeElement?.classList.contains("tiptap")'),
    );
    await command('Input.insertText', { text: unique });
    await until('typed note', () =>
      evaluate(
        `document.querySelector('.tiptap')?.textContent.includes(${JSON.stringify(unique)})`,
      ),
    );
    await evaluate(`(() => {
      const data = new DataTransfer();
      data.setData('text/html', '<p><font color="red">pasted sentinel</font></p><p>offlinebodyword</p>');
      document.querySelector('.tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    })()`);
    await until('pasted text', () =>
      evaluate(
        `document.querySelector('.tiptap')?.textContent.includes('pasted sentinel')`,
      ),
    );
    // Spell checking runs offline: Hunspell in a worker, English and Spanish.
    await command('Input.insertText', {
      text: ' hola wrold quiero escrbir ok',
    });
    await until('spelling underlines', () =>
      evaluate(
        `(() => { const flags = [...document.querySelectorAll('.tiptap .spelling-error')].map(e => e.textContent); return flags.includes('wrold') && flags.includes('escrbir') && !flags.includes('hola') && !flags.includes('quiero'); })()`,
      ),
    );
    await evaluate(`(() => {
      const flag = [...document.querySelectorAll('.tiptap .spelling-error')].find(e => e.textContent === 'escrbir');
      const box = flag.getBoundingClientRect();
      flag.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 2, clientY: box.top + box.height / 2 }));
    })()`);
    await until('spelling menu', () =>
      evaluate(
        `(() => { const text = document.querySelector('.note-context-menu')?.innerText ?? ''; return text.includes('escribir') && text.includes('Add to Dictionary') && text.includes('Spelling'); })()`,
      ),
    );
    await evaluate(
      `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`,
    );
    const path = await evaluate('location.pathname');
    await evaluate(clickNew);
    await until('second note opens locally', () =>
      evaluate(
        `location.pathname !== ${JSON.stringify(path)} && !!document.querySelector('.tiptap')`,
      ),
    );
    await evaluate('setTimeout(() => location.reload(), 50)');
    await delay(400);
    await until('offline list after reload', () =>
      evaluate(
        `document.querySelector('.note-list')?.textContent.includes(${JSON.stringify(unique)})`,
      ),
    );
    await restart();
    await reopenNote();
    await until('persisted editor body', () =>
      evaluate(
        `document.querySelector('.tiptap')?.textContent.includes('pasted sentinel')`,
      ),
    );

    await evaluate(`(() => {
      const send = Worker.prototype.postMessage;
      globalThis.searchWorkerReplied = false;
      Worker.prototype.postMessage = function(message, ...rest) {
        if (message?.query === 'offlinebodyword') {
          this.addEventListener('message', ({ data }) => {
            if (data.id === message.id && data.hits?.some(hit =>
              hit.snippet.includes('[[offlinebodyword]]'))) {
              globalThis.searchWorkerReplied = true;
            }
          });
        }
        return send.call(this, message, ...rest);
      };
      document.querySelector(${JSON.stringify(search)}).focus();
    })()`);
    await command('Input.insertText', { text: 'offlinebodyword' });
    await until('offline full-text search result', () =>
      evaluate(`[...document.querySelectorAll('.note-row')].some(row =>
        row.textContent.includes(${JSON.stringify(unique)}) &&
        [...row.querySelectorAll('mark')].some(mark => mark.textContent === 'offlinebodyword'))`),
    );
    assert.equal(await evaluate('globalThis.searchWorkerReplied'), true);
    await clickButton('.sidebar-row-all .sidebar-row-label', 'All Notes');
    await clickButton('.sidebar-toolbar button', 'New folder');
    await evaluate(`(() => {
      const input = document.querySelector('.sidebar-form input[name=name]');
      input.value = ${JSON.stringify(folder)};
      input.form.requestSubmit();
    })()`);
    await until('offline folder', () =>
      evaluate(
        `document.querySelector('.sidebar-row-folder')?.textContent.includes(${JSON.stringify(folder)})`,
      ),
    );
    await reopenNote();
    await openActions();
    await clickButton('.note-menu-item', 'Pin Note');
    await clickButton('.sidebar-row-pinned .sidebar-row-label', 'Pinned');
    await until('pinned note', () => findNote());
    await reopenNote();
    await openActions();
    assert.equal(
      await evaluate(`(() => {
      const select = document.querySelector('[aria-label="Move note to folder"]');
      const target = [...select.options].find(option => option.textContent === ${JSON.stringify(folder)});
      if (!target) return false;
      select.value = target.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`),
      true,
    );
    await clickButton('.sidebar-row-folder .sidebar-row-label', folder);
    await until('moved note in folder', () => findNote());
    await reopenNote();
    await openActions();
    await clickButton('.note-tags button', 'Add tag');
    await evaluate(
      `document.querySelector('[aria-label="Find or create tag"]').focus()`,
    );
    await command('Input.insertText', { text: tag });
    await clickButton('.note-tags button', `Create #${tag}`);
    await clickButton('.sidebar-row-tag .sidebar-row-label', tag);
    await until('tagged note', () => findNote());
    await reopenNote();
    await openActions();
    await clickButton('.note-menu-item', 'Delete');
    await until('deleted note leaves tag results', () => findNote(false));
    await clickButton(
      '.sidebar-row-trash .sidebar-row-label',
      'Recently Deleted',
    );
    await until('deleted note in trash', () => findNote());
    console.log(
      `Packaged desktop ${unavailable}: create, focus, type, paste, spell check, switch, reload, restart, reopen, search, pin, move, tag and delete passed.`,
    );
  } else {
    await evaluate(`document.querySelector('[aria-label="New note"]').click()`);
    await until(
      'editor focus and note sync',
      async () =>
        pushed &&
        (await evaluate(
          '!!document.activeElement?.classList.contains("tiptap")',
        )),
    );
    assert.deepEqual(
      await evaluate(`(async () => {
    const create = await fetch('/uploads', {
      method: 'POST', headers: { 'Tus-Resumable': '1.0.0', 'Upload-Length': '2' },
    });
    const upload = await fetch(create.headers.get('Location'), {
      method: 'PATCH', headers: { 'Tus-Resumable': '1.0.0', 'Upload-Offset': '0' }, body: 'ok',
    });
    const file = await fetch('/attachments/${attachment}');
    return [create.status, upload.status, upload.headers.get('Upload-Offset'), await file.text()];
  })()`),
      [201, 204, '2', 'smoke attachment'],
    );
    offline = true;
    await evaluate('setTimeout(() => location.reload(), 50)');
    await delay(400);
    await until('local note on offline reload', () =>
      evaluate(
        '!!document.querySelector(".tiptap") && document.body.innerText.includes("Untitled note")',
      ),
    );
    offline = false;
    await evaluate('document.querySelector(".sign-out").click()');
    await until(
      'revocation and sign-out',
      async () =>
        revoked &&
        (await evaluate('!!document.querySelector("input[name=email]")')),
    );
    console.log(
      'Desktop shell, storage, sign-in, note sync, tus, attachment fetch, offline reload and logout passed.',
    );
  }
} finally {
  socket?.close();
  if (dev && browserEndpoint && child.exitCode === null) {
    const browser = new globalThis.WebSocket(browserEndpoint);
    try {
      await Promise.race([once(browser, 'open'), delay(1000)]);
      if (browser.readyState === 1)
        browser.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
      await Promise.race([exited, delay(2500)]);
    } finally {
      browser.close();
    }
  }
  if (child.exitCode === null) child.kill('SIGTERM');
  if (child.exitCode === null) await exited;
  for (const connection of connections) connection.destroy();
  server.close();
  await rm(root, { recursive: true, force: true });
}
