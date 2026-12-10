import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir, rm } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, HTTPMethods } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.js';
import { bootstrapAdmin } from '../src/auth/auth.js';
import { connect, migrateDatabase } from '../src/database/db.js';
import { maintain } from '../src/database/maintenance.js';
import { notes, purgedNotes } from '../src/database/schema.js';

const database = `notex_attachments_${randomBytes(8).toString('hex')}`;
const adminUrl =
  process.env.TEST_DATABASE_URL ??
  'postgres://notex:notex-local-only@127.0.0.1:5432/postgres';
const dbUrl = new URL(adminUrl);
dbUrl.pathname = `/${database}`;
const admin = postgres(adminUrl, { max: 1, connect_timeout: 5 });
const { db, close } = connect(dbUrl.href);
const directory = join(process.cwd(), `.attachment-test-${randomUUID()}`);
const maxUploadBytes = 6 * 1024 * 1024;
const protocol = { 'tus-resumable': '1.0.0' };
const binary = { 'content-type': 'application/offset+octet-stream' };
let created = false;
let app: FastifyInstance | undefined;
let cookie: string;
let bearer: string;
let origin: string;

const metadata = (
  id: string,
  noteId: string,
  filename = 'sample.bin',
  filetype = 'application/octet-stream',
) =>
  Object.entries({ attachmentId: id, noteId, filename, filetype })
    .map(([key, value]) => `${key} ${Buffer.from(value).toString('base64')}`)
    .join(',');

const inject = (
  method: HTTPMethods,
  url: string,
  headers: Record<string, string> = {},
  payload?: Buffer,
) => {
  return app!.inject({ method, url, headers: { cookie, ...headers }, payload });
};

const note = async () => {
  const id = randomUUID();
  await db.insert(notes).values({
    id,
    title: '',
    body: { type: 'doc', content: [] },
    bodyText: '',
    bodyHash: '',
    editedAt: new Date(),
  });
  return id;
};

const create = (
  id: string,
  noteId: string,
  length: number,
  filename?: string,
  mime?: string,
) =>
  inject('POST', '/uploads', {
    ...protocol,
    'upload-length': String(length),
    'upload-metadata': metadata(id, noteId, filename, mime),
  });
const patch = (id: string, offset: number, payload: Buffer) =>
  inject(
    'PATCH',
    `/uploads/${id}`,
    { ...protocol, ...binary, 'upload-offset': String(offset) },
    payload,
  );
const head = (id: string) => inject('HEAD', `/uploads/${id}`, protocol);

beforeAll(async () => {
  await admin`create database ${admin(database)}`;
  created = true;
  await migrateDatabase(dbUrl.href);
  const credentials = {
    email: 'attachments@example.test',
    password: randomBytes(24).toString('hex'),
  };
  await bootstrapAdmin(db, credentials.email, credentials.password);
  app = await buildApp(db, {
    secret: randomBytes(32).toString('hex'),
    secure: false,
    attachments: { directory, maxUploadBytes },
  });
  origin = await app.listen({ port: 0, host: '127.0.0.1' });
  const login = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: credentials,
  });
  expect(login.statusCode).toBe(200);
  cookie = login.cookies
    .map(({ name, value }) => `${name}=${value}`)
    .join('; ');
  const token = await app.inject({
    method: 'POST',
    url: '/auth/token',
    payload: credentials,
  });
  expect(token.statusCode).toBe(201);
  bearer = `Bearer ${token.json().token}`;
}, 25_000);

afterAll(async () => {
  try {
    await app?.close();
    await close();
    if (created) await admin`drop database ${admin(database)}`;
  } finally {
    await admin.end();
    await rm(directory, { recursive: true, force: true });
  }
}, 25_000);

it('advertises tus and requires cookie or bearer authentication', async () => {
  const options = await app!.inject({ method: 'OPTIONS', url: '/uploads' });
  expect(options.statusCode).toBe(204);
  expect(options.headers['tus-extension']).toBe(
    'creation,expiration,termination',
  );
  expect(options.headers['tus-max-size']).toBe(String(maxUploadBytes));
  expect(
    (await app!.inject({ method: 'POST', url: '/uploads' })).statusCode,
  ).toBe(401);
  expect((await inject('POST', '/uploads')).statusCode).toBe(412);
  expect(
    (await app!.inject({ method: 'GET', url: '/attachments/config' }))
      .statusCode,
  ).toBe(401);
  const config = await app!.inject({
    method: 'GET',
    url: '/attachments/config',
    headers: { authorization: bearer },
  });
  expect(config.json()).toEqual({ maxUploadBytes });
});

it('streams binary patches, resumes by offset, and publishes synced metadata idempotently', async () => {
  const id = randomUUID();
  const parent = await note();
  const bytes = Buffer.alloc(maxUploadBytes, 0xee);
  expect((await create(id, parent, maxUploadBytes + 1)).statusCode).toBe(413);
  const initial = await create(id, parent, bytes.length, '../test.bin');
  expect(initial.statusCode).toBe(201);
  expect(initial.headers.location).toBe(`/uploads/${id}`);
  expect(initial.headers['upload-expires']).toBeTruthy();
  expect((await patch(id, 1, Buffer.from('bad'))).statusCode).toBe(409);
  expect((await patch(id, 0, bytes.subarray(0, 3))).statusCode).toBe(204);
  expect(
    (await create(id, parent, bytes.length, '../test.bin')).statusCode,
  ).toBe(201);
  expect((await head(id)).headers['upload-offset']).toBe('3');
  expect((await patch(id, 3, bytes)).statusCode).toBe(413);
  const completed = await fetch(`${origin}/uploads/${id}`, {
    method: 'PATCH',
    headers: {
      ...protocol,
      ...binary,
      'Upload-Offset': '3',
      authorization: bearer,
    },
    body: new Uint8Array(bytes.subarray(3)),
  });
  expect(completed.status).toBe(204);
  expect(completed.headers.get('upload-offset')).toBe(String(bytes.length));
  expect((await patch(id, 3, bytes.subarray(3))).statusCode).toBe(409);
  expect((await head(id)).headers['upload-offset']).toBe(String(bytes.length));
  const response = await inject('GET', `/attachments/${id}/metadata`);
  expect(response.statusCode).toBe(200);
  const row = response.json();
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  expect(row).toMatchObject({
    id,
    noteId: parent,
    sha256,
    originalName: 'test.bin',
    size: bytes.length,
    version: 1,
  });
  expect(BigInt(row.serverSeq)).toBeGreaterThan(0n);
  expect((await readFile(join(directory, 'blobs', sha256))).equals(bytes)).toBe(
    true,
  );
  expect(
    (await create(id, parent, bytes.length, '../test.bin')).statusCode,
  ).toBe(201);
  expect((await create(id, parent, 1)).statusCode).toBe(409);
  expect((await inject('GET', `/attachments/${id}/metadata`)).json()).toEqual(
    row,
  );
});

it('rejects a chunked overrun without advancing the resumable offset', async () => {
  const id = randomUUID();
  expect((await create(id, await note(), 3)).statusCode).toBe(201);
  const status = await new Promise<number | undefined>((resolve, reject) => {
    const request = httpRequest(
      `${origin}/uploads/${id}`,
      {
        method: 'PATCH',
        headers: { ...protocol, ...binary, 'upload-offset': '0', cookie },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    );
    request.on('error', reject);
    request.write('12');
    request.end('34');
  });
  expect(status).toBe(413);
  expect((await head(id)).headers['upload-offset']).toBe('0');
  expect((await patch(id, 0, Buffer.from('123'))).statusCode).toBe(204);
});

it('returns correct byte ranges and never renders active content inline', async () => {
  const id = randomUUID();
  const pdf = Buffer.from('%PDF-1.6\nhello');
  const parent = await note();
  expect(
    (await create(id, parent, pdf.length, '../říšé\r\n.pdf', 'application/pdf'))
      .statusCode,
  ).toBe(201);
  expect((await patch(id, 0, pdf)).statusCode).toBe(204);
  const url = `/attachments/${id}`;
  const full = await inject('GET', url);
  expect(full.rawPayload).toEqual(pdf);
  expect(full.headers['content-type']).toBe('application/pdf');
  expect(full.headers['content-disposition']).toMatch(
    /^inline;.*filename\*=UTF-8''%/,
  );
  expect((await inject('HEAD', url)).headers['content-length']).toBe(
    String(pdf.length),
  );
  for (const [range, from, to] of [
    ['bytes=0-4', 0, 4],
    ['bytes=8-', 8, pdf.length - 1],
    ['bytes=-3', pdf.length - 3, pdf.length - 1],
    ['bytes=9-999', 9, pdf.length - 1],
  ] as const) {
    const result = await inject('GET', url, { range });
    expect(result.statusCode).toBe(206);
    expect(result.rawPayload).toEqual(pdf.subarray(from, to + 1));
    expect(result.headers['content-range']).toBe(
      `bytes ${from}-${to}/${pdf.length}`,
    );
    expect(Number(result.headers['content-length'])).toBe(to - from + 1);
  }
  const unsatisfiable = await inject('GET', url, {
    range: 'bytes=10000000000000000000000-',
  });
  expect(unsatisfiable.statusCode).toBe(416);
  expect(unsatisfiable.headers['content-range']).toBe(`bytes */${pdf.length}`);
  expect(
    (await inject('GET', url, { range: 'bytes=2-3', 'if-range': '"wrong"' }))
      .statusCode,
  ).toBe(200);
  expect(
    (await inject('GET', url, { range: 'bytes=0-1,4-5' })).statusCode,
  ).toBe(200);
  for (const mime of ['image/svg+xml', 'text/html', 'image/png']) {
    const unsafe = randomUUID();
    const bytes = Buffer.from('<svg></svg>');
    expect(
      (await create(unsafe, parent, bytes.length, 'unsafe.svg', mime))
        .statusCode,
    ).toBe(201);
    expect((await patch(unsafe, 0, bytes)).statusCode).toBe(204);
    const response = await inject('GET', `/attachments/${unsafe}`);
    expect(response.headers['content-type']).toBe('application/octet-stream');
    expect(response.headers['content-disposition']).toMatch(/^attachment;/);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  }
});

it('publishes a zero-byte upload on creation and handles an empty representation', async () => {
  const id = randomUUID();
  const parent = await note();
  expect((await create(id, parent, 0)).statusCode).toBe(201);
  expect((await create(id, parent, 0)).statusCode).toBe(201);
  expect((await head(id)).headers['upload-offset']).toBe('0');
  const url = `/attachments/${id}`;
  const response = await inject('GET', url);
  expect(response.statusCode).toBe(200);
  expect(response.headers['content-length']).toBe('0');
  const range = await inject('GET', url, { range: 'bytes=0-' });
  expect(range.statusCode).toBe(416);
  expect(range.headers['content-range']).toBe('bytes */0');
});

it('expires or terminates pending uploads and purges bytes only after the last reference', async () => {
  const left = await note();
  const right = await note();
  const first = randomUUID();
  const second = randomUUID();
  const bytes = Buffer.from('shared file');
  const sha = createHash('sha256').update(bytes).digest('hex');
  for (const [id, parent] of [
    [first, left],
    [second, right],
  ] as const) {
    expect((await create(id, parent, bytes.length)).statusCode).toBe(201);
    expect((await patch(id, 0, bytes)).statusCode).toBe(204);
  }
  expect(
    (await readdir(join(directory, 'blobs'))).filter((name) => name === sha),
  ).toEqual([sha]);
  const terminated = randomUUID();
  expect((await create(terminated, right, 2)).statusCode).toBe(201);
  expect(
    (await inject('DELETE', `/uploads/${terminated}`, protocol)).statusCode,
  ).toBe(204);
  expect((await head(terminated)).statusCode).toBe(404);
  const expired = randomUUID();
  expect((await create(expired, right, 2)).statusCode).toBe(201);
  const now = new Date(Date.now() + 2 * 86_400_000);
  await db
    .update(notes)
    .set({ deletedAt: new Date(0) })
    .where(eq(notes.id, left));
  expect((await create(randomUUID(), left, 1)).statusCode).toBe(409);
  expect(await maintain(db, now, directory)).toBe(1);
  expect((await head(expired)).statusCode).toBe(404);
  expect(
    await db.select().from(purgedNotes).where(eq(purgedNotes.id, left)),
  ).toHaveLength(1);
  expect((await inject('GET', `/attachments/${first}`)).statusCode).toBe(404);
  expect((await inject('GET', `/attachments/${second}`)).rawPayload).toEqual(
    bytes,
  );
  await db
    .update(notes)
    .set({ deletedAt: new Date(0) })
    .where(eq(notes.id, right));
  expect(await maintain(db, now, directory)).toBe(1);
  expect(await readdir(join(directory, 'blobs'))).not.toContain(sha);
});
