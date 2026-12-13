import { ServerResponse } from 'node:http';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';
import branding from '../desktop/src/shared/branding.json' with { type: 'json' };

const api =
  '^/(?:auth|health|me|sections|folders|notes|tags|smart-folders|search|settings|sync|uploads|attachments)(?:[/?]|$)';

const shellScripts = new Set<string>();
const offlineModules =
  /(?:\/attachments\/view\.tsx|\/editor\/note-editor\.tsx|\/data\/content\.worker\.ts)$/;
const collectShellScripts: Plugin = {
  name: 'notex-shell-scripts',
  apply: 'build',
  generateBundle(_options, bundle) {
    shellScripts.clear();
    const visit = (path: string) => {
      if (shellScripts.has(path)) return;
      const chunk = bundle[path];
      if (chunk?.type !== 'chunk') return;
      shellScripts.add(path);
      chunk.imports.forEach(visit);
    };
    for (const chunk of Object.values(bundle)) {
      if (
        chunk.type === 'chunk' &&
        (chunk.isEntry || chunk.moduleIds.some((id) => offlineModules.test(id)))
      )
        visit(chunk.fileName);
    }
  },
};

// Libraries go in their own chunks so an app update does not invalidate them in
// the browser and PWA caches, and no chunk passes Vite's 500 kB warning. Only
// list packages used by one side: a package shared by the shell and the editor
// would make the shell load the editor's chunk at startup. CodeMirror's
// language packs are left out so they keep loading on demand.
const vendorChunks: [name: string, pattern: RegExp][] = [
  [
    'react',
    /\/node_modules\/(?:react|react-dom|scheduler|react-router|react-router-dom)\//,
  ],
  ['data', /\/node_modules\/(?:dexie|zod|@tanstack\/[\w-]+)\//],
  [
    'tus',
    /\/node_modules\/(?:tus-js-client|js-base64|url-parse|querystringify|requires-port)\//,
  ],
  [
    'prosemirror',
    /\/node_modules\/(?:prosemirror-[\w-]+|@tiptap\/[\w-]+|linkifyjs|orderedmap|rope-sequence)\//,
  ],
  [
    'codemirror',
    /\/node_modules\/(?:@codemirror\/(?:state|view|language|commands|autocomplete|lint|search|theme-one-dark)|@lezer\/(?:common|highlight|lr)|style-mod|@marijn\/[\w-]+)\//,
  ],
];
const manualChunks = (id: string) =>
  vendorChunks.find(([, pattern]) => pattern.test(id))?.[0];

// While the API is starting (or restarting under tsx watch) the proxy gets
// ECONNREFUSED. Answer 503 quietly instead of a stack trace per request; the
// app is local-first and retries sync on its own.
const quietWhileApiStarts = (proxy: {
  emit: (...args: never[]) => boolean;
}) => {
  const emit = proxy.emit.bind(proxy) as (
    event: string,
    ...args: unknown[]
  ) => boolean;
  (proxy as { emit: unknown }).emit = (event: string, ...args: unknown[]) => {
    const [error, , response] = args;
    if (
      event === 'error' &&
      (error as { code?: string } | undefined)?.code === 'ECONNREFUSED' &&
      response instanceof ServerResponse
    ) {
      if (!response.headersSent)
        response.writeHead(503, { 'retry-after': '1' }).end();
      return true;
    }
    return emit(event, ...args);
  };
};

/**
 * The server the Android app starts with: NOTE_SERVER from the repository's
 * .env (git-ignored) or the environment. Without one, sign-in asks for it.
 */
const noteServer = () =>
  process.env.VITE_NOTE_SERVER ||
  loadEnv('', fileURLToPath(new URL('../..', import.meta.url)), 'NOTE_SERVER')
    .NOTE_SERVER ||
  '';

export default defineConfig(({ mode }) => ({
  plugins: [
    {
      name: 'app-title',
      transformIndexHtml: (html) => {
        const titled = html.replace('%APP_NAME%', branding.APP_NAME);
        // Android draws the app under the status and navigation bars; the
        // shell pads itself with the safe-area insets.
        return mode === 'mobile'
          ? titled.replace(
              'initial-scale=1.0"',
              'initial-scale=1.0, viewport-fit=cover"',
            )
          : titled;
      },
    },
    mode !== 'desktop' && react(),
    tailwind(),
    collectShellScripts,
    mode !== 'desktop' &&
      mode !== 'mobile' &&
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        manifest: {
          name: branding.APP_NAME,
          short_name: branding.APP_NAME,
          description: 'Personal notes with rich code highlighting',
          start_url: '/',
          display: 'standalone',
          theme_color: '#f5f2ea',
          background_color: '#f5f2ea',
          icons: [
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
            {
              src: '/icon-maskable.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['index.html', 'assets/*.{js,css,wasm}', '*.png'],
          manifestTransforms: [
            (entries) => ({
              manifest: entries.filter(
                ({ url }) =>
                  !url.endsWith('.js') ||
                  shellScripts.has(url) ||
                  /^assets\/(?:content|search|sync|spell)\.worker-/.test(url) ||
                  // Uploads queued offline start without a round trip.
                  /^assets\/tus-[\w-]+\.js$/.test(url) ||
                  // Spell checking offline: Hunspell and its dictionaries.
                  /^assets\/(?:hunspell|en|es)-[\w-]+\.js$/.test(url),
              ),
              warnings: [],
            }),
          ],
          navigateFallbackDenylist: [new RegExp(api), /^\/assets\//],
          runtimeCaching: [],
          cleanupOutdatedCaches: true,
        },
      }),
  ],
  define:
    mode === 'mobile'
      ? { 'import.meta.env.VITE_NOTE_SERVER': JSON.stringify(noteServer()) }
      : undefined,
  build: { rollupOptions: { output: { manualChunks } } },
  // The spelling worker loads its dictionaries as separate chunks.
  worker: { format: 'es' },
  // Pre-bundling would break hunspell-wasm's URL to its .wasm file.
  optimizeDeps: { exclude: ['hunspell-wasm'] },
  server:
    mode === 'desktop'
      ? { hmr: false }
      : {
          proxy: {
            [api]: {
              target: 'http://127.0.0.1:3000',
              changeOrigin: true,
              configure: quietWhileApiStarts,
            },
          },
        },
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    // Lets tests read the real stylesheet through `?raw`.
    css: { include: [/src\/.+\.css/] },
    // Every worker runs jsdom and mounts the editor, which is CPU bound. One
    // worker per core starves them all and blows the timeouts of app tests;
    // a quarter of the cores keeps each test near its solo time and the whole
    // run is faster.
    maxWorkers: Math.max(2, Math.ceil(availableParallelism() / 4)),
  },
}));
