import cookie from '@fastify/cookie';
import compress from '@fastify/compress';
import rateLimit from '@fastify/rate-limit';
import { sql } from 'drizzle-orm';
import Fastify, { LogController } from 'fastify';
import { authRoutes } from '../auth/auth.js';
import { attachmentRoutes } from '../attachments/attachments.js';
import { registerCors } from './cors.js';
import type { Db } from '../database/db.js';
import { HttpError, setErrorHandler } from './http.js';
import { metadataRoutes } from '../tags/tags-and-smart-folders.js';
import { noteRoutes } from '../notes/notes.js';
import { sidebarRoutes } from '../sidebar/sidebar.js';
import { syncRoutes } from '../sync/sync.js';
import { registerWeb } from './web.js';

const validateJson = (value: unknown, depth = 0): void => {
  if (depth > 100)
    throw new HttpError(400, 'Request exceeds maximum JSON nesting');
  if (typeof value === 'string') {
    if (value.includes('\0') || /[\uD800-\uDFFF]/u.test(value))
      throw new HttpError(400, 'Request contains invalid Unicode text');
  } else if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      validateJson(key, depth + 1);
      validateJson(child, depth + 1);
    }
  }
};

export const buildApp = async (
  db: Db,
  options: {
    secret: string;
    secure: boolean;
    logger?: boolean;
    webDistDir?: string;
    attachments?: { directory: string; maxUploadBytes: number };
  },
) => {
  const app = Fastify({
    logger: options.logger ?? false,
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: options.secure ? (_address, hop) => hop === 0 : false,
    bodyLimit: 5 * 1024 * 1024,
  });
  app.decorateRequest('userId', '');
  setErrorHandler(app);
  registerCors(app);
  await app.register(cookie, { secret: options.secret });
  await app.register(rateLimit, { global: false });
  app.addHook('preValidation', async (request) => {
    for (const input of [request.body, request.query, request.params])
      validateJson(input);
  });
  app.get('/health', async (request, reply) => {
    try {
      await db.execute(sql`select 1`);
      return { status: 'ok' };
    } catch (error) {
      request.log.warn(
        { type: error instanceof Error ? error.name : typeof error },
        'Database readiness probe failed',
      );
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
  const authenticate = await authRoutes(app, db, options.secure);
  if (options.attachments)
    await attachmentRoutes(app, db, authenticate, options.attachments);
  await app.register(async (secured) => {
    await secured.register(compress, {
      encodings: ['br', 'gzip'],
      global: true,
      globalDecompression: false,
    });
    secured.addHook('onRequest', authenticate);
    sidebarRoutes(secured, db);
    noteRoutes(secured, db);
    metadataRoutes(secured, db);
    syncRoutes(secured, db);
  });
  if (options.webDistDir) await registerWeb(app, options.webDistDir);
  return app;
};
