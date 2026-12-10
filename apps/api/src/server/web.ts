import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import { access, constants } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';

const apiPath =
  /^\/(?:auth|health|me|sections|folders|notes|tags|smart-folders|search|settings|sync|uploads|attachments)(?:\/|$)/;

export const registerWeb = async (app: FastifyInstance, root: string) => {
  try {
    await access(join(root, 'index.html'), constants.R_OK);
  } catch (cause) {
    throw new Error(
      'WEB_DIST_DIR must contain a readable index.html; build apps/web first',
      { cause },
    );
  }
  const assets = join(root, 'assets', sep);
  await app.register(fastifyStatic, {
    root,
    allowedPath: (path) => !apiPath.test(`/${path.replace(/^\/+/, '')}`),
    // The Docker build writes .br/.gz copies (scripts/precompress.mjs), so
    // files go out compressed without any per-request CPU work.
    preCompressed: true,
    // Vite puts a content hash in every asset name, so those never change:
    // browsers keep them for a year. index.html, sw.js and the manifest
    // always revalidate so updates show up.
    cacheControl: false,
    setHeaders: (response, path) =>
      response.setHeader(
        'cache-control',
        path.startsWith(assets)
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      ),
  });
  app.setNotFoundHandler((request, reply) => {
    const rawPath = request.url.split('?', 1)[0] ?? '/';
    let path: string;
    try {
      path = decodeURIComponent(rawPath);
    } catch (error) {
      if (!(error instanceof URIError)) throw error;
      return reply.code(400).send({ message: 'Invalid URL path' });
    }
    if (
      (request.method === 'GET' || request.method === 'HEAD') &&
      /(?:^|,)\s*text\/html\s*(?:[;,]|$)/i.test(request.headers.accept ?? '') &&
      !apiPath.test(path) &&
      !/^\/assets(?:\/|$)/.test(path) &&
      !path.split('/').some((part) => part.startsWith('.')) &&
      !extname(path.replace(/\/+$/, ''))
    ) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({
      message: `Route ${request.method}:${request.url} not found`,
      error: 'Not Found',
      statusCode: 404,
    });
  });
};
