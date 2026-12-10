import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { isId } from '../auth/token-store.js';

export const appOrigin = 'app://notex';
export const isAppUrl = (url: URL) =>
  url.protocol === 'app:' &&
  url.host === 'notex' &&
  !url.username &&
  !url.password;
export const isPage = (path: string) =>
  path === '/' || /^\/app(?:\/[^/]+){0,2}\/?$/.test(path);

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
};
const shellCsp = [
  "default-src 'none'",
  // Spell checking runs Hunspell compiled to WebAssembly.
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');
const apiCsp = "sandbox; default-src 'none'; frame-ancestors 'none'";

const idAt = (path: string, prefix: string) =>
  path.startsWith(prefix) && isId(path.slice(prefix.length));
const apiMethods = (path: string) => {
  if (path === '/sync/pull' || path === '/attachments/config') return ['GET'];
  if (path === '/sync/push' || path === '/uploads') return ['POST'];
  if (idAt(path, '/uploads/')) return ['HEAD', 'PATCH', 'DELETE'];
  if (idAt(path, '/attachments/')) return ['GET', 'HEAD'];
};
const apiPaths = /^\/(?:sync|uploads|attachments|auth|me)(?:\/|$)/;
const requestHeaders = [
  'content-type',
  'range',
  'tus-resumable',
  'upload-length',
  'upload-offset',
  'upload-metadata',
  'upload-defer-length',
  'x-notex-account',
  'x-notex-sync-progress',
  // Without it the server leaves out manual-order positions (old apps).
  'x-notex-manual-order',
];
const responseHeaders = [
  'content-type',
  'content-disposition',
  'content-range',
  'accept-ranges',
  'tus-resumable',
  'tus-version',
  'tus-extension',
  'tus-max-size',
  'upload-offset',
  'upload-length',
  'upload-defer-length',
];
const pickHeaders = (source: Headers, names: string[]) =>
  new Headers(
    names.flatMap((name) => {
      const value = source.get(name);
      return value === null ? [] : [[name, value] as [string, string]];
    }),
  );
const errorResponse = (status: number, message: string) =>
  new Response(JSON.stringify({ message }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Content-Security-Policy': apiCsp,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });

export const appProtocol = (options: {
  webRoot: string;
  devOrigin?: string;
  /** Fonts read from this Mac, keyed by their `/system-fonts/…` path. */
  systemFonts?: Readonly<Record<string, string>>;
  api(): { origin: string; token?: string };
  fetch?: typeof fetch;
}) => {
  const request = options.fetch ?? fetch;
  return async (incoming: Request): Promise<Response> => {
    const url = new URL(incoming.url);
    const origin = incoming.headers.get('origin');
    if (!isAppUrl(url) || (origin && origin !== appOrigin))
      return errorResponse(403, 'Not an app request');
    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return errorResponse(400, 'Invalid path');
    }
    if (
      /%(?:2f|5c)/i.test(url.pathname) ||
      path.startsWith('//') ||
      /[\\\0?#]/.test(path) ||
      path
        .split('/')
        .some(
          (part) =>
            part.startsWith('.') &&
            !(options.devOrigin && ['.vite', '.pnpm'].includes(part)),
        )
    )
      return errorResponse(404, 'Not found');
    const { method, signal } = incoming;
    if (apiPaths.test(path)) {
      const methods = apiMethods(path);
      if (!methods) return errorResponse(404, 'Unknown API route');
      if (!methods.includes(method))
        return errorResponse(405, 'Method not allowed');
      try {
        const { origin, token } = options.api();
        if (!token) return errorResponse(401, 'Sign in to sync');
        const headers = pickHeaders(incoming.headers, requestHeaders);
        headers.set('Authorization', `Bearer ${token}`);
        const upstream = await request(new URL(path + url.search, origin), {
          method,
          headers,
          signal,
          redirect: 'manual',
          ...(incoming.body && {
            body: incoming.body,
            duplex: 'half' as const,
          }),
        });
        if (upstream.status >= 300 && upstream.status < 400) {
          await upstream.body?.cancel();
          return errorResponse(502, 'The API returned an unexpected redirect');
        }
        const received = pickHeaders(upstream.headers, responseHeaders);
        received.set('Content-Security-Policy', apiCsp);
        received.set('Cache-Control', 'no-store');
        received.set('X-Content-Type-Options', 'nosniff');
        if (idAt(path, '/attachments/')) {
          if (
            !/^image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon)$/i.test(
              received.get('content-type') ?? '',
            )
          ) {
            received.set('Content-Type', 'application/octet-stream');
            if (
              !/^attachment(?:;|$)/i.test(
                received.get('content-disposition') ?? '',
              )
            )
              received.set('Content-Disposition', 'attachment');
          }
        }
        const location = upstream.headers.get('location');
        if (
          method === 'POST' &&
          path === '/uploads' &&
          upstream.ok &&
          location
        ) {
          const target = new URL(location, origin);
          if (
            !idAt(target.pathname, '/uploads/') ||
            target.search ||
            target.hash
          ) {
            await upstream.body?.cancel();
            return errorResponse(502, 'The API returned an invalid upload URL');
          }
          received.set('Location', target.pathname);
        }
        return new Response(upstream.body, {
          status: upstream.status,
          headers: received,
        });
      } catch {
        return errorResponse(
          502,
          'Could not reach the notes server or unlock its credential',
        );
      }
    }
    if (method !== 'GET' && method !== 'HEAD')
      return errorResponse(405, 'Method not allowed');
    // Never serve executable app assets as an API response, or vice versa.
    const file = isPage(path) ? '/index.html' : path;
    const headers = new Headers({
      'Content-Security-Policy': shellCsp,
      'X-Content-Type-Options': 'nosniff',
    });
    if (path.startsWith('/system-fonts/')) {
      const font = Object.hasOwn(options.systemFonts ?? {}, path)
        ? options.systemFonts?.[path]
        : undefined;
      if (!font) return errorResponse(404, 'Not found');
      try {
        const body = await readFile(font);
        headers.set('Content-Type', types[extname(font)] ?? 'font/otf');
        headers.set('Cache-Control', 'max-age=86400');
        return new Response(method === 'HEAD' ? null : new Uint8Array(body), {
          headers,
        });
      } catch {
        return errorResponse(404, 'Not found');
      }
    }
    if (options.devOrigin) {
      try {
        const upstream = await request(
          new URL(file + url.search, options.devOrigin),
          {
            signal,
            method,
            redirect: 'error',
          },
        );
        const type = upstream.headers.get('content-type');
        if (type) headers.set('Content-Type', type);
        headers.set('Cache-Control', 'no-store');
        return new Response(upstream.body, {
          status: upstream.status,
          headers,
        });
      } catch {
        return errorResponse(503, 'Vite is not available');
      }
    }
    try {
      const root = await realpath(options.webRoot);
      const candidate = resolve(root, `.${file}`);
      if (!candidate.startsWith(root + sep))
        return errorResponse(404, 'Not found');
      const actual = await realpath(candidate);
      if (!actual.startsWith(root + sep) || !(await stat(actual)).isFile())
        return errorResponse(404, 'Not found');
      headers.set(
        'Content-Type',
        types[extname(candidate)] ?? 'application/octet-stream',
      );
      return new Response(
        method === 'HEAD' ? null : new Uint8Array(await readFile(actual)),
        { headers },
      );
    } catch {
      return errorResponse(404, 'Not found');
    }
  };
};
