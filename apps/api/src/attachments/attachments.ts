import { AsyncLocalStorage } from 'node:async_hooks';
import { link, open } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { TextDecoder } from 'node:util';
import { DataStore, Server, Upload as TusUpload } from '@tus/server';
import { eq, isNull, and, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db, Tx } from '../database/db.js';
import { HttpError, synced } from '../server/http.js';
import { attachments } from '../database/schema.js';
import {
  availableNote,
  hashPayload,
  isInlineType,
  missing,
  readUpload,
  removeUpload,
  saveUpload,
  storage,
  uploadLifetimeMs,
  uuidPattern,
  withUploadLock,
  type Storage,
  type Upload,
} from './storage.js';

const tus = '1.0.0';
const binary = 'application/offset+octet-stream';
const opaque = 'application/octet-stream';
type Header = string | string[] | undefined;
type Attachment = typeof attachments.$inferSelect;

const uuid = (value: Header) => {
  if (typeof value !== 'string' || !uuidPattern.test(value))
    throw new HttpError(400, 'Invalid UUID');
  return value.toLowerCase();
};

const uint = (value: Header) => {
  if (
    typeof value !== 'string' ||
    !/^[0-9]+$/.test(value) ||
    !Number.isSafeInteger(Number(value))
  )
    throw new HttpError(400, 'Invalid upload length or offset');
  return Number(value);
};

const cleanName = (value: string) => {
  return (
    Array.from(
      value
        .split(/[/\\]/)
        .at(-1)!
        .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '_')
        .trim(),
    )
      .slice(0, 180)
      .join('')
      .replace(/^\.+$/, '') || 'attachment'
  );
};

const parseMetadata = (header: Header) => {
  if (typeof header !== 'string')
    throw new HttpError(400, 'Upload-Metadata is required');
  const fields = new Map<string, string>();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (const field of header.split(',')) {
    const [, key, encoded] =
      /^([!-~]+)(?: ([A-Za-z0-9+/]+={0,2}))?$/.exec(field.trim()) ?? [];
    if (!key || fields.has(key))
      throw new HttpError(400, 'Invalid Upload-Metadata');
    const bytes = Buffer.from(encoded ?? '', 'base64');
    if (encoded && bytes.toString('base64') !== encoded)
      throw new HttpError(400, 'Invalid Upload-Metadata');
    try {
      fields.set(key, decoder.decode(bytes));
    } catch {
      throw new HttpError(400, 'Invalid Upload-Metadata text');
    }
  }
  if (!fields.get('filename')) throw new HttpError(400, 'Filename is required');
  const mime = fields.get('filetype')?.toLowerCase() ?? '';
  return {
    id: uuid(fields.get('attachmentId')),
    noteId: uuid(fields.get('noteId')),
    originalName: cleanName(fields.get('filename')!),
    mime: /^[a-z0-9!#$&^_.+-]{1,63}\/[a-z0-9!#$&^_.+-]{1,63}$/.test(mime)
      ? mime
      : opaque,
  };
};

const uploadMetadata = (
  upload: Pick<Upload, 'id' | 'noteId' | 'originalName' | 'mime'>,
) => {
  return {
    attachmentId: upload.id,
    noteId: upload.noteId,
    filename: upload.originalName,
    filetype: upload.mime,
  };
};

const activeUpload = async (store: Storage, id: string, owner: string) => {
  const upload = await readUpload(store, id);
  if (!upload || upload.owner !== owner)
    throw new HttpError(404, 'Upload not found');
  if (upload.expires <= Date.now()) {
    await removeUpload(store, id);
    throw new HttpError(410, 'Upload expired');
  }
  return upload;
};

const attachment = async (db: Db | Tx, id: string) => {
  const [row] = await db
    .select()
    .from(attachments)
    .where(eq(attachments.id, id));
  return row;
};

const finalize = async (tx: Tx, store: Storage, upload: Upload) => {
  const result = await hashPayload(store.payload(upload.id), upload.mime);
  // Same commit ordering as every other synchronized write, and mutually
  // exclusive with content-addressed blob collection.
  await tx.execute(sql`select pg_advisory_xact_lock(230412, 2)`);
  await availableNote(tx, upload.noteId);
  try {
    await link(store.payload(upload.id), store.blob(result.sha256));
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST'))
      throw error;
  }
  const directory = await open(store.blobs, 'r');
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
  await tx.insert(attachments).values({
    id: upload.id,
    noteId: upload.noteId,
    originalName: upload.originalName,
    size: upload.size,
    ...result,
    serverSeq: sql`nextval('server_change_seq')`,
  });
};

const transfer = async (
  payload: Readable,
  path: string,
  offset: number,
  remaining: number,
) => {
  const file = await open(path, 'r+');
  let written = 0;
  try {
    for await (const chunk of payload.iterator({
      destroyOnReturn: false,
    }) as AsyncIterable<Buffer>) {
      if (chunk.length > remaining - written)
        throw new HttpError(413, 'Upload exceeds declared length');
      for (let at = 0; at < chunk.length;) {
        const { bytesWritten } = await file.write(
          chunk,
          at,
          chunk.length - at,
          offset + written,
        );
        if (!bytesWritten) throw new Error('Empty attachment write');
        written += bytesWritten;
        at += bytesWritten;
      }
    }
    await file.sync();
    return offset + written;
  } catch (error) {
    await file.truncate(offset);
    throw error;
  } finally {
    await file.close();
  }
};

const tusServer = (store: Storage, maxSize: number) => {
  const running = new AsyncLocalStorage<{
    tx: Tx;
    owner: string;
    method: string;
    data?: ReturnType<typeof parseMetadata>;
  }>();

  class AttachmentStore extends DataStore {
    override extensions = ['creation', 'expiration', 'termination'];

    override getExpiration() {
      return uploadLifetimeMs;
    }

    override async create(upload: TusUpload) {
      const { tx, owner, data } = running.getStore()!;
      if (!data || upload.size === undefined)
        throw new HttpError(400, 'Upload metadata and size are required');
      upload.metadata = uploadMetadata(data);
      const completed = await attachment(tx, upload.id);
      const pending = completed
        ? undefined
        : await readUpload(store, upload.id);
      const active =
        pending && pending.expires > Date.now() ? pending : undefined;
      if (active && active.owner !== owner)
        throw new HttpError(404, 'Upload not found');
      const existing = completed ?? active;
      if (
        existing &&
        (existing.noteId !== data.noteId ||
          existing.size !== upload.size ||
          existing.originalName !== data.originalName ||
          (existing.mime !== data.mime &&
            !(completed && completed.mime === opaque)) ||
          completed?.deletedAt)
      )
        throw new HttpError(409, 'Attachment ID already exists');
      if (completed) {
        upload.creation_date = undefined;
        return upload;
      }

      await availableNote(tx, data.noteId);
      const expires = active?.expires ?? Date.now() + uploadLifetimeMs;
      if (!active) {
        await removeUpload(store, upload.id);
        const file = await open(store.payload(upload.id), 'wx', 0o600);
        await file.close();
        await saveUpload(store, { ...data, owner, size: upload.size, expires });
      }
      upload.creation_date = new Date(expires - uploadLifetimeMs).toISOString();
      return upload;
    }

    override async getUpload(id: string) {
      const { tx, owner, method } = running.getStore()!;
      const completed = await attachment(tx, id);
      if (completed?.deletedAt) throw new HttpError(404, 'Upload not found');
      if (completed) {
        return new TusUpload({
          id,
          size: completed.size,
          offset: completed.size,
          metadata: uploadMetadata(completed),
        });
      }
      const upload = await activeUpload(store, id, owner);
      await availableNote(tx, upload.noteId);
      const file = await open(store.payload(id), 'r');
      let offset: number;
      try {
        offset = (await file.stat()).size;
      } finally {
        await file.close();
      }
      if (method === 'HEAD' && offset === upload.size)
        await finalize(tx, store, upload);
      return new TusUpload({
        id,
        size: upload.size,
        offset,
        metadata: uploadMetadata(upload),
        creation_date: new Date(
          upload.expires - uploadLifetimeMs,
        ).toISOString(),
      });
    }

    override async write(stream: Readable, id: string, offset: number) {
      const { tx, owner } = running.getStore()!;
      const completed = await attachment(tx, id);
      if (completed) {
        for await (const chunk of stream as AsyncIterable<Buffer>)
          if (chunk.length)
            throw new HttpError(413, 'Upload exceeds declared length');
        return completed.size;
      }
      const upload = await activeUpload(store, id, owner);
      const end = await transfer(
        stream,
        store.payload(id),
        offset,
        upload.size - offset,
      );
      if (end === upload.size) await finalize(tx, store, upload);
      return end;
    }

    override async remove(id: string) {
      const { tx, owner } = running.getStore()!;
      if (await attachment(tx, id))
        throw new HttpError(409, 'Attachment is already complete');
      await activeUpload(store, id, owner);
      await removeUpload(store, id);
    }
  }

  const server = new Server({
    path: '/uploads',
    datastore: new AttachmentStore(),
    maxSize,
    allowedOrigins: [],
    namingFunction: () => running.getStore()!.data!.id,
    generateUrl: (_request, { id }) => `/uploads/${id}`,
    onResponseError: (_request, error) => {
      if (error instanceof HttpError)
        return { status_code: error.statusCode, body: `${error.message}\n` };
    },
  });
  return { server, running };
};

export const byteRange = (header: Header, size: number) => {
  if (typeof header !== 'string') return undefined;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || (!match[1] && !match[2])) return undefined;
  const length = BigInt(size);
  if (!match[1]) {
    const suffix = BigInt(match[2]!);
    if (!suffix || !length) return null;
    return {
      start: Number(suffix < length ? length - suffix : 0n),
      end: size - 1,
    };
  }
  const start = BigInt(match[1]);
  const end = match[2] ? BigInt(match[2]) : length - 1n;
  if (start >= length || end < start) return null;
  return { start: Number(start), end: end < length ? Number(end) : size - 1 };
};

const serve = async (
  store: Storage,
  row: Attachment,
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const inline = isInlineType(row.mime);
  const name = encodeURIComponent(cleanName(row.originalName)).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  const etag = `"${row.sha256}"`;
  reply
    .header('Accept-Ranges', 'bytes')
    .header('ETag', etag)
    .header('X-Content-Type-Options', 'nosniff')
    .header('Content-Security-Policy', "sandbox; default-src 'none'")
    .header('Cache-Control', 'private, no-store');
  const range =
    request.method === 'GET' &&
    (!request.headers['if-range'] || request.headers['if-range'] === etag)
      ? byteRange(request.headers.range, row.size)
      : undefined;
  if (range === null)
    return reply
      .code(416)
      .header('Content-Range', `bytes */${row.size}`)
      .send();

  const file = await open(store.blob(row.sha256), 'r').catch(
    (error: unknown) => {
      if (missing(error))
        throw new HttpError(404, 'Attachment bytes not found');
      throw error;
    },
  );
  reply
    .type(inline ? row.mime : opaque)
    .header(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="attachment"; filename*=UTF-8''${name}`,
    );
  if (range)
    reply
      .code(206)
      .header('Content-Range', `bytes ${range.start}-${range.end}/${row.size}`)
      .header('Content-Length', String(range.end - range.start + 1));
  else reply.header('Content-Length', String(row.size));
  if (request.method === 'HEAD') {
    await file.close();
    return reply.send();
  }
  return reply.send(file.createReadStream(range));
};

export const attachmentRoutes = async (
  app: FastifyInstance,
  db: Db,
  authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>,
  options: { directory: string; maxUploadBytes: number },
) => {
  const { maxUploadBytes } = options;
  const store = storage(options.directory);
  await store.prepare();
  await app.register(async (api) => {
    const params = (request: FastifyRequest) =>
      uuid((request.params as { id: string }).id);
    api.get('/attachments/config', { onRequest: authenticate }, async () => ({
      maxUploadBytes,
    }));
    api.get(
      '/attachments/:id/metadata',
      { onRequest: authenticate },
      async (request, reply) => {
        const row = await attachment(db, params(request));
        if (!row || row.deletedAt)
          throw new HttpError(404, 'Attachment not found');
        reply.header('Cache-Control', 'private, no-store');
        return synced(row);
      },
    );
    api.route({
      method: ['GET', 'HEAD'],
      url: '/attachments/:id',
      exposeHeadRoute: false,
      onRequest: authenticate,
      handler: async (request, reply) => {
        const [row] = await db
          .select()
          .from(attachments)
          .where(
            and(
              eq(attachments.id, params(request)),
              isNull(attachments.deletedAt),
            ),
          );
        if (!row) throw new HttpError(404, 'Attachment not found');
        return serve(store, row, request, reply);
      },
    });

    await api.register(async (uploads) => {
      uploads.addHook('onRequest', async (request, reply) => {
        reply.header('Cache-Control', 'no-store');
        if (request.method === 'OPTIONS') return;
        reply.header('Tus-Resumable', tus);
        await authenticate(request, reply);
        if (request.headers['tus-resumable'] !== tus) {
          reply.header('Tus-Version', tus);
          throw new HttpError(
            412,
            'Unsupported or missing Tus-Resumable version',
          );
        }
      });
      const streams = new WeakMap<FastifyRequest, Readable>();
      uploads.addContentTypeParser(binary, (request, payload, done) => {
        streams.set(request, payload);
        done(null, undefined);
      });
      const { server, running } = tusServer(store, maxUploadBytes);
      const handle = async (request: FastifyRequest, reply: FastifyReply) => {
        try {
          const method = request.method;
          const headers = new Headers();
          for (const [key, values] of Object.entries(request.headers)) {
            for (const value of typeof values === 'string'
              ? [values]
              : (values ?? []))
              headers.append(key, value);
          }
          const withBody = method === 'PATCH';
          if (withBody && request.headers['content-type'] !== binary)
            throw new HttpError(415, 'Invalid upload content type');
          if (
            method === 'POST' &&
            (headers.has('transfer-encoding') ||
              Number(headers.get('content-length')) > 0)
          )
            throw new HttpError(
              400,
              'Creation with upload bytes is unsupported',
            );
          if (method === 'POST') uint(request.headers['upload-length']);
          if (withBody) uint(request.headers['upload-offset']);
          const data =
            method === 'POST'
              ? parseMetadata(request.headers['upload-metadata'])
              : undefined;
          const id =
            method === 'OPTIONS' ? undefined : (data?.id ?? params(request));
          if (method === 'POST') headers.delete('content-type');
          const url = `http://localhost/uploads${id && method !== 'POST' ? `/${id}` : ''}`;
          const run = () => {
            const init: RequestInit & { duplex?: 'half' } = { method, headers };
            if (withBody) {
              init.duplex = 'half';
              const stream = streams.get(request) ?? request.raw;
              init.body = Readable.toWeb(stream, {
                strategy: {
                  highWaterMark: stream.readableHighWaterMark ?? 65_536,
                  size: (chunk: Uint8Array) => chunk.byteLength,
                },
              }) as ReadableStream<Uint8Array>;
            }
            return server.handleWeb(new Request(url, init));
          };
          const response = id
            ? await withUploadLock(db, id, (tx) =>
                running.run({ tx, owner: request.userId, method, data }, run),
              )
            : await run();
          response.headers.forEach((value, key) => {
            // Let Fastify set framing and close behavior for its own connection.
            if (key !== 'connection' && key !== 'content-length')
              reply.header(key, value);
          });
          reply.code(response.status);
          return method === 'HEAD' || !response.body
            ? reply.send()
            : reply.send(await response.text());
        } finally {
          request.raw.resume();
        }
      };

      uploads.route({
        method: ['POST', 'OPTIONS'],
        url: '/uploads',
        handler: handle,
      });
      uploads.route({
        method: ['HEAD', 'PATCH', 'DELETE', 'OPTIONS'],
        url: '/uploads/:id',
        handler: handle,
      });
    });
  });
};
