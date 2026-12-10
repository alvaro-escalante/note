import type { FastifyInstance } from 'fastify';

/**
 * The Android app is served from the device (https://localhost) and calls the
 * API with a bearer token. Only those origins get CORS; no credentials are
 * allowed, so cookie sessions stay same-origin.
 */
export const appOrigins = ['https://localhost'];

const allowHeaders = [
  'authorization',
  'content-type',
  'range',
  'tus-resumable',
  'upload-length',
  'upload-offset',
  'upload-metadata',
  'upload-defer-length',
  'x-notex-account',
  'x-notex-sync-progress',
  'x-notex-manual-order',
].join(', ');
const exposeHeaders = [
  'location',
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
  'www-authenticate',
  'retry-after',
].join(', ');

export const registerCors = (app: FastifyInstance, origins = appOrigins) => {
  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (!origin || !origins.includes(origin)) return;
    reply.header('Access-Control-Allow-Origin', origin);
    reply.header('Vary', 'Origin');
    reply.header('Access-Control-Expose-Headers', exposeHeaders);
    if (
      request.method === 'OPTIONS' &&
      request.headers['access-control-request-method']
    ) {
      reply.header(
        'Access-Control-Allow-Methods',
        'GET, HEAD, POST, PATCH, PUT, DELETE',
      );
      reply.header('Access-Control-Allow-Headers', allowHeaders);
      reply.header('Access-Control-Max-Age', '600');
      return reply.code(204).send();
    }
  });
};
