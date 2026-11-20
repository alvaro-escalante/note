import { spawn } from 'node:child_process';
import console from 'node:console';
import { createRequire } from 'node:module';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  mode: 'desktop',
  server: { host: '127.0.0.1', port: 5174, strictPort: true },
});
await server.listen();
const desktopPackage = new URL('../../desktop/package.json', import.meta.url);
const electron = createRequire(desktopPackage)('electron');
const child = spawn(electron, ['.', ...process.argv.slice(2)], {
  cwd: fileURLToPath(new URL('.', desktopPackage)),
  env: { ...process.env, NOTEX_VITE_ORIGIN: 'http://127.0.0.1:5174' },
  stdio: 'inherit',
});
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => child.kill(signal));
child.once('error', (error) => {
  console.error(error);
  process.exitCode = 1;
  void server.close();
});
child.once('exit', (code) => {
  process.exitCode = code ?? 0;
  void server.close();
});
