// Run against the web Vite server and a dedicated Chrome with remote debugging.
/* global process, fetch, WebSocket, setTimeout, console, URL */
// node --experimental-websocket scripts/editor-perf.mjs [vite origin] [debug port]
import { writeFile } from 'node:fs/promises';

const origin = process.argv[2] ?? 'http://127.0.0.1:4178';
const port = process.argv[3] ?? '9337';
const endpoint = `http://127.0.0.1:${port}/json`;
const target = await fetch(`${endpoint}/new?about:blank`, {
  method: 'PUT',
}).then((r) => r.json());
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});
let sequence = 0;
const pending = new Map();
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  const handler = pending.get(message.id);
  if (!handler) return;
  pending.delete(message.id);
  if (message.error) handler.reject(new Error(message.error.message));
  else handler.resolve(message.result);
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
const run = async (expression) => {
  const response = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (response.exceptionDetails)
    throw new Error(
      response.exceptionDetails.exception?.description ??
        response.exceptionDetails.text,
    );
  return response.result.value;
};

try {
  await send('Page.navigate', { url: origin });
  for (
    let attempt = 0;
    !(await run(
      `location.origin === ${JSON.stringify(origin)} && !!document.querySelector('#root') && performance.getEntriesByType('resource').some(({name}) => name.includes('react-dom_client.js'))`,
    ));
    attempt++
  ) {
    if (attempt === 100) throw new Error('Vite app did not load');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await run(`(async () => {
    const [{ NoteEditor }, { emptyBody }, { newDrafts }, { ApiRepository }] = await Promise.all([
      import('/src/features/editor/note-editor.tsx'), import('/src/features/notes/new-note.ts'),
      import('/src/features/editor/drafts.ts'), import('/src/data/repository.ts')
    ]);
    const deps = [...performance.getEntriesByType('resource')].map(({name}) => name);
    const dep = (name) => deps.find((url) => new URL(url).pathname.endsWith('/' + name + '.js'));
    const [{default: React}, {default: {createRoot}}] = await Promise.all([import(dep('react')), import(dep('react-dom_client'))]);
    const container = document.createElement('article');
    container.className = 'editor-pane';
    Object.assign(container.style, {height:'690px', width:'900px'});
    document.querySelector('#root').hidden = true;
    document.body.append(container);
    const repo = new ApiRepository();
    const id = 'a0cb9ca6-9791-4934-9555-36b169e8cad8';
    const editedAt = new Date().toISOString();
    const note = {id, body: emptyBody, bodyText:'', title:'', preview:'', bodyHash:'', tagIds:[],
      pinned:false, folderId:null, version:1, serverSeq:'1', deletedAt:null, createdAt:editedAt, updatedAt:editedAt, editedAt};
    repo.updateNote = async (_, update) => ({...note, ...update});
    const drafts = newDrafts(repo, () => {});
    const opened = [];
    createRoot(container).render(React.createElement(NoteEditor, {
      note, drafts, sortTasks: false, openNote: (id) => opened.push(id),
      backlinks: [{id: 'linked-note', title: 'Linked note'}]
    }));
    window.bench = { drafts, opened };
    while (!container.querySelector('.tiptap')) await new Promise(requestAnimationFrame);
    window.bench.el = container.querySelector('.tiptap');
    const words = 'apple lemon cherry pear orange plum melon peach grape berry';
    const html = Array.from({length:200}, (_, i) => '<h2>Section</h2><ul><li><p>' +
      Array.from({length:10}, () => '<span class="Apple-style-span" style="font-family: Helvetica; color: rgb(0,0,0)"><span style="font-weight:700">' + words + '</span></span> ').join('') +
      '</p></li><li>' + i + '</li></ul>').join('');
    window.bench.html = html;
    window.bench.paste = (rich) => {
      const data = new DataTransfer();
      if (rich) data.setData('text/html', html);
      else data.setData('text/plain', Array.from({length:200}, () => (words + ' ').repeat(10)).join('\\n\\n'));
      bench.el.focus();
      const start = performance.now();
      bench.el.dispatchEvent(new ClipboardEvent('paste', {clipboardData:data, bubbles:true, cancelable:true}));
      return performance.now() - start;
    };
  })()`);
  await send('Profiler.enable');
  await send('Profiler.start');
  const plain = await run('bench.paste(false)');
  await run(
    'bench.el.editor.commands.setContent({type:"doc",content:[{type:"paragraph"}]}, {emitUpdate:false})',
  );
  const rich = await run('bench.paste(true)');
  await run(`(async () => {
    await bench.drafts.flushAll();
    bench.el.editor.commands.focus(5);
    window.inputTimes = [];
    window.processingTimes = [];
    bench.el.addEventListener('beforeinput', () => {
      const start = performance.now();
      setTimeout(() => processingTimes.push(performance.now() - start), 0);
      requestAnimationFrame(() => inputTimes.push(performance.now() - start));
    }, true);
    await new Promise(requestAnimationFrame);
  })()`);
  for (let i = 0; i < 40; i++) {
    await send('Input.insertText', { text: 'x' });
    await run('new Promise(resolve => requestAnimationFrame(() => resolve()))');
  }
  const { profile } = await send('Profiler.stop');
  if (process.env.PROFILE_PATH)
    await writeFile(process.env.PROFILE_PATH, JSON.stringify(profile));
  const times = (await run('inputTimes')).sort((a, b) => a - b);
  if (times.length !== 40)
    throw new Error(`Expected 40 typing samples, got ${times.length}`);
  const p95 = times[Math.ceil(times.length * 0.95) - 1];
  const processing = (await run('processingTimes')).sort((a, b) => a - b);
  const processingP95 = processing[Math.ceil(processing.length * 0.95) - 1];
  const counts = new Map();
  for (const id of profile.samples ?? [])
    counts.set(id, (counts.get(id) ?? 0) + 1);
  console.log({
    plainPasteMs: plain,
    richPasteMs: rich,
    typingToFrameP95Ms: p95,
    typingProcessingP95Ms: processingP95,
  });
  console.table(
    profile.nodes
      .filter(({ callFrame }) => callFrame.url.startsWith(origin))
      .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0))
      .slice(0, 15)
      .map(({ id, callFrame: f }) => ({
        function: f.functionName,
        samples: counts.get(id),
        file: new URL(f.url).pathname.split('/').at(-1),
      })),
  );
  if (
    process.env.CHECK_BUDGET &&
    (processingP95 > 16.7 || plain > 120 || rich > 200)
  )
    process.exitCode = 1;
  if (process.env.CHECK_LAYOUT) {
    for (const width of [1000, 390]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 780,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const layout = await run(`(async () => {
        const frame = bench.el.closest('.document-frame');
        const toolbar = frame.querySelector('.editor-toolbar');
        const footer = frame.querySelector('footer');
        const scroll = frame.querySelector('.editor-scroll');
        scroll.closest('.editor-pane').style.width = '100%';
        scroll.scrollTop = 0;
        await new Promise(requestAnimationFrame);
        const top = toolbar.getBoundingClientRect().top;
        const bottom = footer.getBoundingClientRect().bottom;
        scroll.scrollTop = 800;
        await new Promise(requestAnimationFrame);
        const toggle = footer.querySelector('[popovertarget]');
        const panel = document.getElementById(toggle.getAttribute('popovertarget'));
        toggle.click();
        const popoverOpened = panel.matches(':popover-open');
        panel.querySelector('button').click();
        return { scrolled: scroll.scrollTop === 800,
          fixedToolbar: top === toolbar.getBoundingClientRect().top,
          fixedFooter: bottom === footer.getBoundingClientRect().bottom,
          popoverOpened,
          backlinkNavigated: bench.opened.pop() === 'linked-note',
          popoverClosed: !panel.matches(':popover-open') };
      })()`);
      console.log({ viewportWidth: width, ...layout });
      if (!Object.values(layout).every(Boolean)) process.exitCode = 1;
    }
  }
} finally {
  socket.close();
  await fetch(`${endpoint}/close/${target.id}`);
}
