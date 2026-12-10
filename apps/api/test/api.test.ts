import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  syncPullResponse,
  syncPushResponse,
  type SyncOperation,
} from '@note/shared';
import { desc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance, HTTPMethods } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.js';
import { bootstrapAdmin } from '../src/auth/auth.js';
import { connect, migrateDatabase } from '../src/database/db.js';
import { maintain } from '../src/database/maintenance.js';
import {
  attachments,
  authTokens,
  noteRevisions,
  notes,
  purgedNotes,
  sections,
  userSettings,
  users,
} from '../src/database/schema.js';

const email = 'admin@example.test';
const password = randomBytes(24).toString('hex');
const dbName = `notex_test_${randomBytes(8).toString('hex')}`;
const adminUrl =
  process.env.TEST_DATABASE_URL ??
  'postgres://notex:notex-local-only@127.0.0.1:5432/postgres';
const dbUrl = new URL(adminUrl);
dbUrl.pathname = `/${dbName}`;
const admin = postgres(adminUrl, { max: 1, connect_timeout: 5 });
const { db, close } = connect(dbUrl.href);
let app: FastifyInstance | undefined;
let created = false;
let cookie: string;

const paragraph = (text: string) => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});
const body = (...content: object[]) => ({ type: 'doc', content });
const editTime = (offset = 0) =>
  new Date(Date.UTC(2020, 0, 1) + offset).toISOString();
const login = (payload: object, remoteAddress?: string) =>
  app!.inject({ method: 'POST', url: '/auth/login', payload, remoteAddress });

const request = async (
  method: HTTPMethods,
  url: string,
  payload?: object,
  status = 200,
) => {
  const response = await app!.inject({
    method,
    url,
    payload,
    headers: { cookie },
  });
  expect(response.statusCode, response.body).toBe(status);
  return response;
};

const makeNote = async (
  text: string,
  placement: { folderId?: string; pinned?: boolean } = {},
) => {
  const id = randomUUID();
  await request(
    'POST',
    '/notes',
    { id, body: body(paragraph(text)), editedAt: editTime(), ...placement },
    201,
  );
  return id;
};

beforeAll(async () => {
  await admin`create database ${admin(dbName)}`;
  created = true;
  await migrateDatabase(dbUrl.href);
  await migrateDatabase(dbUrl.href);
  await bootstrapAdmin(db, email, password);
  await bootstrapAdmin(db, 'ignored@example.test', 'ignored-password');
  app = await buildApp(db, {
    secret: randomBytes(32).toString('hex'),
    secure: true,
  });
  const response = await login({ email, password });
  expect(response.statusCode, response.body).toBe(200);
  cookie = response.cookies
    .map(({ name, value }) => `${name}=${value}`)
    .join('; ');
}, 25_000);

afterAll(async () => {
  await app?.close();
  await close();
  try {
    if (created) await admin`drop database ${admin(dbName)}`;
  } finally {
    await admin.end();
  }
});

const registerSyncTests = () => {
  describe('sync API', () => {
    const pullPath = '/sync/pull';
    const pushPath = '/sync/push';
    const push = async (...operations: SyncOperation[]) =>
      syncPushResponse.parse(
        (await request('POST', pushPath, { operations })).json(),
      ).results;
    const pull = async (since: string, limit = 100) =>
      syncPullResponse.parse(
        (
          await request('GET', `${pullPath}?since=${since}&limit=${limit}`)
        ).json(),
      );

    it('requires authentication, validates cursors, and protects persisted account scope', async () => {
      expect((await app!.inject(pullPath)).statusCode).toBe(401);
      expect(
        (
          await app!.inject({
            method: 'POST',
            url: pushPath,
            payload: { operations: [] },
          })
        ).statusCode,
      ).toBe(401);
      for (const since of ['-1', '1e2', '9223372036854775808']) {
        await request('GET', `${pullPath}?since=${since}`, undefined, 400);
      }
      const wrongAccount = { cookie, 'x-notex-account': randomUUID() };
      expect(
        (await app!.inject({ url: pullPath, headers: wrongAccount }))
          .statusCode,
      ).toBe(403);
      expect(
        (
          await app!.inject({
            method: 'POST',
            url: pushPath,
            headers: wrongAccount,
            payload: { operations: [] },
          })
        ).statusCode,
      ).toBe(403);
      const settings = (await request('GET', '/settings')).json();
      const otherId = randomUUID();
      await db.insert(users).values({
        id: otherId,
        email: `${otherId}@example.test`,
        passwordHash: 'fixture',
      });
      await db
        .insert(userSettings)
        .values({ userId: otherId, data: { private: true } });
      const [saved, forbidden] = await push(
        {
          kind: 'settings',
          action: 'update',
          id: settings.userId,
          opId: randomUUID(),
          input: { data: { theme: 'dark' } },
        },
        {
          kind: 'settings',
          action: 'update',
          id: otherId,
          opId: randomUUID(),
          input: { data: { overwritten: true } },
        },
      );
      expect(saved).toMatchObject({
        status: 'applied',
        current: {
          kind: 'settings',
          row: { userId: settings.userId, data: { theme: 'dark' } },
        },
      });
      expect(forbidden?.status).toBe('rejected');
      expect(
        (await pull('0')).changes.filter(({ kind }) => kind === 'settings'),
      ).toEqual([saved?.current]);
    });

    it('deduplicates concurrently, rejects individual operations and pages mixed current rows', async () => {
      const start = (await pull('0')).nextCursor;
      const section = randomUUID();
      const folder = randomUUID();
      const child = randomUUID();
      const note = randomUUID();
      const tag = randomUUID();
      const create: SyncOperation = {
        opId: randomUUID(),
        kind: 'section',
        action: 'create',
        id: section,
        input: { name: 'Shared' },
      };
      const [first, replay] = await Promise.all([push(create), push(create)]);
      expect(first).toEqual(replay);
      expect(first[0]).toMatchObject({
        status: 'applied',
        current: { row: { id: section, version: 1 } },
      });
      const invalidMove: SyncOperation = {
        opId: randomUUID(),
        kind: 'folder',
        action: 'move',
        id: folder,
        input: { parentId: child },
      };
      const results = await push(
        {
          opId: randomUUID(),
          kind: 'section',
          action: 'create',
          id: section,
          input: { name: 'Duplicate' },
        },
        {
          opId: randomUUID(),
          kind: 'folder',
          action: 'create',
          id: folder,
          input: { name: 'Parent', sectionId: section },
        },
        {
          opId: randomUUID(),
          kind: 'folder',
          action: 'create',
          id: child,
          input: { name: 'Child', parentId: folder },
        },
        invalidMove,
        {
          opId: randomUUID(),
          kind: 'note',
          action: 'create',
          id: note,
          input: {
            body: { type: 'doc' },
            editedAt: editTime(),
            folderId: folder,
          },
        },
        {
          opId: randomUUID(),
          kind: 'tag',
          action: 'create',
          id: tag,
          input: { name: 'Sync' },
        },
        {
          opId: randomUUID(),
          kind: 'note',
          action: 'tag',
          id: note,
          input: { tagId: tag, attached: true },
        },
        {
          opId: randomUUID(),
          kind: 'smartFolder',
          action: 'create',
          id: randomUUID(),
          input: {
            name: 'Synced smart folder',
            sectionId: section,
            filter: {},
          },
        },
      );
      expect(results.map(({ status }) => status)).toEqual([
        'rejected',
        'applied',
        'applied',
        'rejected',
        'applied',
        'applied',
        'applied',
        'applied',
      ]);
      expect(results[0]).toMatchObject({ current: first[0]?.current });
      expect(results[3]).toMatchObject({
        current: { kind: 'folder', row: { id: folder, parentId: null } },
      });
      expect(await push(invalidMove)).toEqual([results[3]]);
      expect(results[6]).toMatchObject({
        current: { kind: 'note', row: { id: note, tagIds: [tag] } },
      });
      const changes = [];
      let since = start;
      for (;;) {
        const page = await pull(since, 2);
        expect(page.changes.length).toBeLessThanOrEqual(2);
        for (const change of page.changes) {
          expect(BigInt(change.row.serverSeq)).toBeGreaterThan(BigInt(since));
          since = change.row.serverSeq;
          changes.push(change);
        }
        expect(page.nextCursor).toBe(since);
        if (!page.hasMore) break;
      }
      expect(changes.map(({ kind }) => kind)).toEqual([
        'section',
        'folder',
        'folder',
        'tag',
        'note',
        'smartFolder',
      ]);
      expect(await pull(since)).toEqual({
        changes: [],
        nextCursor: since,
        hasMore: false,
      });
      const full = await pull('0');
      const progress = syncPullResponse.parse(
        (
          await app!.inject({
            url: `${pullPath}?since=0&limit=2`,
            headers: { cookie, 'x-notex-sync-progress': '1' },
          })
        ).json(),
      );
      expect(progress.hasMore).toBe(true);
      expect(progress.remaining).toBe(
        full.changes.length - progress.changes.length,
      );
      await push({
        opId: randomUUID(),
        kind: 'tag',
        action: 'delete',
        id: tag,
      });
      expect((await pull(since)).changes).toMatchObject([
        { kind: 'tag', row: { id: tag, deletedAt: expect.any(String) } },
        { kind: 'note', row: { id: note, tagIds: [] } },
      ]);
    });

    it('keeps the losing body in both arrival orders, without duplicating it on retry', async () => {
      const losing = {
        type: 'doc' as const,
        content: [paragraph('Losing offline edit')],
      };
      const winning = {
        type: 'doc' as const,
        content: [paragraph('Winning offline edit')],
      };
      for (const order of [
        [0, 1],
        [1, 0],
      ]) {
        const id = await makeNote('Base');
        const updates = [losing, winning].map((body, index): SyncOperation => ({
          opId: randomUUID(),
          kind: 'note',
          action: 'update',
          id,
          input: { body, editedAt: editTime(index + 1) },
        }));
        const results = await push(...order.map((index) => updates[index]!));
        expect(results.map(({ status }) => status)).toEqual(
          order[0] === 0 ? ['applied', 'applied'] : ['applied', 'rejected'],
        );
        expect((await push(updates[0]!))[0]?.current).toMatchObject({
          kind: 'note',
          row: { body: winning },
        });
        const revisions = await db
          .select()
          .from(noteRevisions)
          .where(eq(noteRevisions.noteId, id));
        expect(
          revisions.filter((revision) =>
            JSON.stringify(revision.body).includes('Losing offline edit'),
          ),
        ).toMatchObject([
          { editedAt: new Date(editTime(1)), superseded: true },
        ]);
        expect(
          revisions.filter((revision) =>
            JSON.stringify(revision.body).includes('Losing offline edit'),
          ),
        ).toHaveLength(1);
      }
    });

    it('drops plain-text pushes to a locked note unless they remove the lock', async () => {
      const id = randomUUID();
      const locked = {
        type: 'doc' as const,
        attrs: { locked: { v: 1, iv: 'aXY=', data: 'Y2lwaGVy' } },
        content: [paragraph('Locked title')],
      };
      const update = (input: object) =>
        push({
          kind: 'note',
          action: 'update',
          id,
          opId: randomUUID(),
          input,
        } as SyncOperation);
      await push({
        kind: 'note',
        action: 'create',
        id,
        opId: randomUUID(),
        input: { body: body(paragraph('Plain')), editedAt: editTime(0) },
      });
      expect(
        (await update({ body: locked, editedAt: editTime(10) }))[0]?.status,
      ).toBe('applied');
      for (const offset of [5, 20]) {
        const [result] = await update({
          body: body(paragraph(`plain edit ${offset}`)),
          editedAt: editTime(offset),
        });
        expect(result).toMatchObject({
          status: 'rejected',
          current: { row: { body: locked } },
          message: expect.stringContaining('locked'),
        });
      }
      const [unlocked] = await update({
        body: body(paragraph('Unlocked')),
        editedAt: editTime(30),
        unlock: true,
      });
      expect(unlocked).toMatchObject({
        status: 'applied',
        current: { row: { body: body(paragraph('Unlocked')) } },
      });
      const stored = await db
        .select()
        .from(noteRevisions)
        .where(eq(noteRevisions.noteId, id));
      expect(JSON.stringify(stored)).not.toContain('plain edit');
    });

    it('deletes a note from Recently Deleted immediately, and only from there', async () => {
      const id = randomUUID();
      await push({
        kind: 'note',
        action: 'create',
        id,
        opId: randomUUID(),
        input: { body: body(paragraph('Doomed')), editedAt: editTime(0) },
      });
      const purge = () =>
        push({ kind: 'note', action: 'purge', id, opId: randomUUID() });
      expect((await purge())[0]?.status).toBe('rejected');
      await push({ kind: 'note', action: 'delete', id, opId: randomUUID() });
      const [purged] = await purge();
      expect(purged).toMatchObject({
        status: 'applied',
        current: { kind: 'purgedNote', row: { id } },
      });
      await request('GET', `/notes/${id}`, undefined, 404);
      const rest = randomUUID();
      await request(
        'POST',
        '/notes',
        {
          id: rest,
          body: body(paragraph('Doomed too')),
          editedAt: editTime(0),
        },
        201,
      );
      await request('POST', `/notes/${rest}/purge`, undefined, 409);
      await request('DELETE', `/notes/${rest}`, undefined, 204);
      await request('POST', `/notes/${rest}/purge`, undefined, 204);
      await request('GET', `/notes/${rest}`, undefined, 404);
    });

    it('pulls permanent deletions and rejects both restoration and ID reuse', async () => {
      const id = await makeNote('Permanently removed');
      const start = (await pull('0')).nextCursor;
      await push({ kind: 'note', action: 'delete', opId: randomUUID(), id });
      expect((await pull(start)).changes).toMatchObject([
        { kind: 'note', row: { id, deletedAt: expect.any(String) } },
      ]);
      // Trash age can be seeded without waiting for the real retention window.
      await db
        .update(notes)
        .set({ deletedAt: new Date(0) })
        .where(eq(notes.id, id));
      await maintain(db);
      const page = await pull(start);
      const tombstone = page.changes.find(
        ({ kind, row }) => kind === 'purgedNote' && row.id === id,
      );
      expect(tombstone).toBeDefined();
      const results = await push(
        { kind: 'note', action: 'restore', opId: randomUUID(), id },
        {
          kind: 'note',
          action: 'create',
          opId: randomUUID(),
          id,
          input: { body: { type: 'doc' }, editedAt: editTime() },
        },
      );
      expect(results).toMatchObject([
        { status: 'rejected', current: tombstone },
        { status: 'rejected', current: tombstone },
      ]);
    });

    it('pulls attachment metadata and a subsequent soft-delete tombstone', async () => {
      const noteId = await makeNote('Attachment owner');
      const id = randomUUID();
      const since = (await pull('0')).nextCursor;
      await db.insert(attachments).values({
        id,
        noteId,
        originalName: 'file.txt',
        mime: 'text/plain',
        sha256: 'a'.repeat(64),
        size: 12,
      });
      const first = await pull(since);
      expect(first.changes).toMatchObject([
        { kind: 'attachment', row: { id, noteId, size: 12, deletedAt: null } },
      ]);
      await db
        .update(attachments)
        .set({ deletedAt: new Date() })
        .where(eq(attachments.id, id));
      expect((await pull(first.nextCursor)).changes).toMatchObject([
        {
          kind: 'attachment',
          row: { id, version: 2, deletedAt: expect.any(String) },
        },
      ]);
    });
  });
};

describe('Phase 1 API on PostgreSQL', () => {
  it('issues hash-only bearer credentials, lists metadata, expires and revokes tokens', async () => {
    const issue = () =>
      app!.inject({
        method: 'POST',
        url: '/auth/token',
        payload: { email, password },
        remoteAddress: '192.0.2.3',
      });
    const response = await issue();
    expect(response.statusCode).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.cookies).toEqual([]);
    const { token, ...metadata } = response.json();
    const { id, createdAt, expiresAt } = metadata;
    expect(Date.parse(expiresAt) - Date.parse(createdAt)).toBeGreaterThan(
      364 * 86_400_000,
    );
    const [stored] = await db
      .select()
      .from(authTokens)
      .where(eq(authTokens.id, id));
    expect(stored?.tokenHash).toBe(
      createHash('sha256').update(token).digest('hex'),
    );
    const headers = { authorization: `Bearer ${token}` };
    expect((await app!.inject({ url: '/me', headers })).json()).toMatchObject({
      email,
    });
    expect((await app!.inject({ url: '/notes', headers })).statusCode).toBe(
      200,
    );
    expect(
      (await app!.inject({ url: '/auth/tokens', headers })).json(),
    ).toEqual([metadata]);
    expect(
      (
        await app!.inject({
          url: '/me',
          headers: { cookie, authorization: 'Bearer invalid' },
        })
      ).statusCode,
    ).toBe(401);
    await request('DELETE', `/auth/tokens/${id}`, undefined, 204);
    expect((await app!.inject({ url: '/me', headers })).statusCode).toBe(401);
    expect((await request('GET', '/auth/tokens')).json()).toEqual([]);

    const expired = (await issue()).json();
    await db
      .update(authTokens)
      .set({ expiresAt: new Date(0) })
      .where(eq(authTokens.id, expired.id));
    expect(
      (
        await app!.inject({
          url: '/me',
          headers: { authorization: `Bearer ${expired.token}` },
        })
      ).statusCode,
    ).toBe(401);
    expect((await request('GET', '/auth/tokens')).json()).toEqual([]);
    const current = (await issue()).json();
    const currentHeaders = { authorization: `Bearer ${current.token}` };
    expect(
      (
        await app!.inject({
          method: 'POST',
          url: '/auth/logout',
          headers: currentHeaders,
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (await app!.inject({ url: '/me', headers: currentHeaders })).statusCode,
    ).toBe(401);
  });

  it('allows CORS for the Android app origin only, without credentials', async () => {
    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/sync/push',
      headers: {
        origin: 'https://localhost',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization, content-type',
      },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe(
      'https://localhost',
    );
    expect(preflight.headers['access-control-allow-headers']).toContain(
      'authorization',
    );
    expect(
      preflight.headers['access-control-allow-credentials'],
    ).toBeUndefined();
    const anonymous = await app.inject({
      method: 'GET',
      url: '/me',
      headers: { origin: 'https://localhost' },
    });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.headers['access-control-allow-origin']).toBe(
      'https://localhost',
    );
    const other = await app.inject({
      method: 'OPTIONS',
      url: '/sync/push',
      headers: {
        origin: 'https://evil.example',
        'access-control-request-method': 'POST',
      },
    });
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('shares the five-attempt credential limit between token issuance and login', async () => {
    const remoteAddress = '192.0.2.4';
    const issue = (password: string) =>
      app!.inject({
        method: 'POST',
        url: '/auth/token',
        payload: { email, password },
        remoteAddress,
      });
    for (let attempt = 0; attempt < 4; attempt++) {
      expect((await issue('wrong')).statusCode).toBe(401);
    }
    expect(
      (await login({ email, password: 'wrong' }, remoteAddress)).statusCode,
    ).toBe(401);
    expect((await issue(password)).statusCode).toBe(429);
  });

  it('serves the SPA and assets without masking protected routes or missing files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'notex-web-'));
    const assets = join(root, 'assets');
    const index = join(root, 'index.html');
    const script = join(assets, 'bundle.js');
    const html = '<!doctype html><title>notex fixture</title>';
    await mkdir(assets);
    await writeFile(index, html);
    await writeFile(script, 'console.log("notex");');
    await writeFile(`${script}.gz`, gzipSync('console.log("notex");'));
    let web: FastifyInstance | undefined;
    try {
      web = await buildApp(db, {
        secret: randomBytes(32).toString('hex'),
        secure: false,
        webDistDir: root,
      });
      expect((await web.inject('/')).body).toBe(html);
      const asset = await web.inject('/assets/bundle.js');
      expect(asset.body).toBe('console.log("notex");');
      expect(asset.headers['cache-control']).toBe(
        'public, max-age=31536000, immutable',
      );
      const compressed = await web.inject({
        url: '/assets/bundle.js',
        headers: { 'accept-encoding': 'gzip' },
      });
      expect(compressed.headers['content-encoding']).toBe('gzip');
      expect(gunzipSync(compressed.rawPayload).toString()).toBe(
        'console.log("notex");',
      );
      expect((await web.inject('/')).headers['cache-control']).toBe('no-cache');
      const headers = { accept: 'text/html' };
      expect(
        (await web.inject({ url: '/app/deep/link?tab=1', headers })).body,
      ).toBe(html);
      expect(
        (await web.inject({ url: '/assets/missing.js', headers })).statusCode,
      ).toBe(404);
      expect(
        (await web.inject({ url: '/assets/missing', headers })).statusCode,
      ).toBe(404);
      expect(
        (await web.inject({ url: '/auth/unknown', headers })).statusCode,
      ).toBe(404);
      expect((await web.inject({ url: '/notes', headers })).statusCode).toBe(
        401,
      );
      expect((await web.inject('/health')).json()).toEqual({ status: 'ok' });
    } finally {
      await web?.close();
      await Promise.all([
        unlink(index),
        unlink(script),
        unlink(`${script}.gz`),
      ]);
      await rmdir(assets);
      await rmdir(root);
    }
  });
  it('probes readiness, signs secure sessions, revokes logout, and limits failed logins', async () => {
    expect((await app!.inject('/health')).json()).toEqual({ status: 'ok' });
    expect((await app!.inject('/notes')).statusCode).toBe(401);
    expect((await request('GET', '/me')).json()).toMatchObject({ email });
    const response = await login(
      { email: email.toUpperCase(), password },
      '192.0.2.1',
    );
    expect(response.statusCode).toBe(200);
    expect(response.cookies[0]).toMatchObject({
      name: '__Host-notex',
      secure: true,
      httpOnly: true,
      sameSite: 'Strict',
    });
    const otherCookie = response.cookies
      .map(({ name, value }) => `${name}=${value}`)
      .join('; ');
    expect(
      (
        await app!.inject({
          url: '/me',
          headers: { cookie: `${otherCookie}tampered` },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app!.inject({
          method: 'POST',
          url: '/auth/logout',
          headers: { cookie: otherCookie },
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (await app!.inject({ url: '/me', headers: { cookie: otherCookie } }))
        .statusCode,
    ).toBe(401);
    for (let attempt = 0; attempt < 5; attempt++) {
      expect(
        (await login({ email, password: 'no' }, '192.0.2.2')).statusCode,
      ).toBe(401);
    }
    expect((await login({ email, password }, '192.0.2.2')).statusCode).toBe(
      429,
    );
  });

  it('maintains a nested sidebar through moves, reorders, and non-cascading deletion', async () => {
    const a = randomUUID(),
      b = randomUUID(),
      root = randomUUID(),
      child = randomUUID();
    const initial = (
      await request('POST', '/sections', { id: a, name: 'Work' }, 201)
    ).json();
    await request('POST', '/sections', { id: a, name: 'Duplicate' }, 409);
    await request('POST', '/sections', { id: b, name: 'Home' }, 201);
    const renamed = (
      await request('PATCH', `/sections/${a}`, { name: 'Studio' })
    ).json();
    expect(renamed).toMatchObject({ name: 'Studio', version: 2 });
    expect(BigInt(renamed.serverSeq)).toBeGreaterThan(
      BigInt(initial.serverSeq),
    );
    await request('PATCH', `/sections/${a}/reorder`, { position: 11 });
    expect((await request('GET', '/sections')).json()[0].id).toBe(b);
    await request(
      'POST',
      '/folders',
      { id: root, sectionId: a, name: 'Root' },
      201,
    );
    await request(
      'POST',
      '/folders',
      { id: child, parentId: root, name: 'Child' },
      201,
    );
    await request('PATCH', `/folders/${child}`, { name: 'Nested' });
    await request('PATCH', `/folders/${child}/reorder`, { position: 7 });
    await request('PATCH', `/folders/${root}/move`, { parentId: child }, 400);
    await request('PATCH', `/folders/${root}/move`, {
      parentId: null,
      sectionId: b,
    });
    expect((await request('GET', '/folders')).json()).toContainEqual(
      expect.objectContaining({
        id: root,
        sectionId: b,
        children: [
          expect.objectContaining({
            id: child,
            sectionId: b,
            name: 'Nested',
            position: 7,
          }),
        ],
      }),
    );
    const id = await makeNote('folder semantics', { folderId: root });
    expect(
      (await request('GET', `/notes?sectionId=${b}&folderId=${root}`))
        .json()
        .map(({ id }: { id: string }) => id),
    ).toEqual([id]);
    await request('DELETE', `/sections/${b}`, undefined, 204);
    expect((await request('GET', '/folders')).json()).toContainEqual(
      expect.objectContaining({
        id: root,
        sectionId: null,
        children: [
          expect.objectContaining({
            id: child,
            sectionId: null,
            parentId: root,
          }),
        ],
      }),
    );
    await request('DELETE', `/folders/${root}`, undefined, 204);
    expect((await request('GET', '/folders')).json()).toContainEqual(
      expect.objectContaining({ id: child, parentId: null }),
    );
    expect((await request('GET', `/notes/${id}`)).json()).toMatchObject({
      folderId: null,
    });
  });

  it('uses the first line and resolves body edits by meaningful edit time, not arrival', async () => {
    const id = randomUUID();
    const original = body(
      {
        type: 'heading',
        content: [
          { type: 'text', text: 'My ' },
          { type: 'text', text: 'title' },
          { type: 'hardBreak' },
          { type: 'text', text: 'subtitle' },
        ],
      },
      paragraph('next'),
    );
    const created = (
      await request(
        'POST',
        '/notes',
        { id, body: original, editedAt: editTime() },
        201,
      )
    ).json();
    expect(created).toMatchObject({
      title: 'My title',
      bodyText: 'My title\nsubtitle\nnext',
      version: 1,
    });
    const same = (
      await request('PATCH', `/notes/${id}`, {
        body: original,
        editedAt: editTime(100),
      })
    ).json();
    expect(same.serverSeq).toBe(created.serverSeq);
    const later = (
      await request('PATCH', `/notes/${id}`, {
        body: body(paragraph('New')),
        editedAt: editTime(50),
        pinned: true,
      })
    ).json();
    expect(later).toMatchObject({
      title: 'New',
      editedAt: editTime(50),
      pinned: true,
      version: 2,
    });
    const stale = (
      await request('PATCH', `/notes/${id}`, {
        body: original,
        editedAt: editTime(10),
      })
    ).json();
    expect(stale).toEqual(later);
    const metadata = (
      await request('PATCH', `/notes/${id}`, { pinned: false })
    ).json();
    expect(metadata).toMatchObject({
      editedAt: editTime(50),
      pinned: false,
      version: 3,
    });
    // Dragging a note sets its manual position without touching editedAt.
    const placed = (
      await request('PATCH', `/notes/${id}`, { position: -2048 })
    ).json();
    expect(placed).toMatchObject({
      editedAt: editTime(50),
      position: -2048,
      version: 4,
    });
    const unplaced = (
      await request('PATCH', `/notes/${id}`, { position: null })
    ).json();
    expect(unplaced).toMatchObject({ position: null, version: 5 });
    // Editing the note puts it back on top: it loses its dragged place.
    await request('PATCH', `/notes/${id}`, { position: 4096 });
    const edited = (
      await request('PATCH', `/notes/${id}`, {
        body: body(paragraph('Edited after the drag')),
        editedAt: editTime(60),
      })
    ).json();
    expect(edited).toMatchObject({ position: null, version: 7 });
    await request('PATCH', `/notes/${id}`, { body: original }, 400);
    const future = (
      await request('PATCH', `/notes/${id}`, {
        body: body(paragraph('Future')),
        editedAt: '2099-01-01T00:00:00Z',
      })
    ).json();
    expect(Date.parse(future.editedAt)).toBeLessThanOrEqual(Date.now());
  });

  it('coalesces revisions within a burst and keeps just the newest 20 bursts', async () => {
    const id = await makeNote('snapshot 0');
    const revisions = () =>
      db
        .select()
        .from(noteRevisions)
        .where(eq(noteRevisions.noteId, id))
        .orderBy(desc(noteRevisions.createdAt));
    await request('PATCH', `/notes/${id}`, {
      body: body(paragraph('same burst')),
      editedAt: editTime(1),
    });
    expect(await revisions()).toMatchObject([
      { body: body(paragraph('same burst')) },
    ]);
    for (let version = 2; version <= 23; version++) {
      await db
        .update(noteRevisions)
        .set({
          createdAt: sql`${noteRevisions.createdAt} - interval '1 minute'`,
        })
        .where(eq(noteRevisions.noteId, id));
      await request('PATCH', `/notes/${id}`, {
        body: body(paragraph(`snapshot ${version}`)),
        editedAt: editTime(version),
      });
    }
    const history = await revisions();
    expect(history).toHaveLength(20);
    expect(history[0]?.body).toEqual(body(paragraph('snapshot 23')));
    expect(history[19]?.body).toEqual(body(paragraph('snapshot 4')));
  });

  it('deletes plain-text revisions once a note is locked, and keeps none after', async () => {
    const id = await makeNote('secret plan');
    const path = `/notes/${id}`;
    const revisions = () =>
      db.select().from(noteRevisions).where(eq(noteRevisions.noteId, id));
    await db
      .update(noteRevisions)
      .set({ createdAt: sql`${noteRevisions.createdAt} - interval '1 minute'` })
      .where(eq(noteRevisions.noteId, id));
    await request('PATCH', path, {
      body: body(paragraph('secret plan, more detail')),
      editedAt: editTime(1),
    });
    expect((await revisions()).length).toBeGreaterThan(1);
    const locked = {
      type: 'doc' as const,
      attrs: { locked: { v: 1, iv: 'aXY=', data: 'Y2lwaGVy' } },
      content: [paragraph('secret plan')],
    };
    const saved = (
      await request('PATCH', path, { body: locked, editedAt: editTime(2) })
    ).json();
    expect(saved.body).toEqual(locked);
    const history = await revisions();
    expect(history.length).toBeGreaterThan(0);
    expect(JSON.stringify(history)).not.toContain('more detail');
    // A stale plain-text edit from an offline device does not stay behind.
    await request('PATCH', path, {
      body: body(paragraph('secret plan, offline copy')),
      editedAt: editTime(-5),
    });
    expect(JSON.stringify(await revisions())).not.toContain('offline copy');
    // Idempotent: saving the same locked body again changes nothing.
    await request('PATCH', path, { body: locked, editedAt: editTime(2) });
    expect(await revisions()).toHaveLength(history.length);
    // A newer plain-text edit cannot unlock it either.
    const newer = (
      await request('PATCH', path, {
        body: body(paragraph('secret plan, newer plain edit')),
        editedAt: editTime(50),
      })
    ).json();
    expect(newer.body).toEqual(locked);
    expect(JSON.stringify(await revisions())).not.toContain('newer plain');
    // Remove Lock says so explicitly, and is accepted.
    const unlocked = (
      await request('PATCH', path, {
        body: body(paragraph('secret plan, unlocked')),
        editedAt: editTime(60),
        unlock: true,
      })
    ).json();
    expect(unlocked.body).toEqual(body(paragraph('secret plan, unlocked')));
  });

  it('retains rejected edits with their original edit time and prunes the oldest snapshots across both kinds', async () => {
    const id = await makeNote('original');
    const path = `/notes/${id}`;
    const current = (
      await request('PATCH', path, {
        body: body(paragraph('current')),
        editedAt: editTime(100),
      })
    ).json();
    expect(
      (
        await request('PATCH', path, {
          body: body(paragraph('stale 0')),
          editedAt: editTime(-1),
          pinned: true,
        })
      ).json(),
    ).toEqual(current);
    const revisions = () =>
      db
        .select()
        .from(noteRevisions)
        .where(eq(noteRevisions.noteId, id))
        .orderBy(desc(noteRevisions.createdAt), desc(noteRevisions.id));
    expect(await revisions()).toMatchObject([
      {
        body: body(paragraph('stale 0')),
        editedAt: new Date(editTime(-1)),
        superseded: true,
      },
      {
        body: body(paragraph('current')),
        editedAt: new Date(editTime(100)),
        superseded: false,
      },
    ]);
    const accepted = (
      await request('PATCH', path, {
        body: body(paragraph('newer')),
        editedAt: editTime(200),
      })
    ).json();
    expect(await revisions()).toMatchObject([
      { body: body(paragraph('stale 0')), superseded: true },
      {
        body: body(paragraph('newer')),
        editedAt: new Date(editTime(200)),
        superseded: false,
      },
    ]);
    for (let i = 1; i <= 20; i++) {
      expect(
        (
          await request('PATCH', path, {
            body: body(paragraph(`stale ${i}`)),
            editedAt: editTime(-i - 1),
          })
        ).json(),
      ).toEqual(accepted);
    }
    const retained = await revisions();
    expect(retained).toHaveLength(20);
    expect(retained[0]).toMatchObject({
      body: body(paragraph('stale 20')),
      superseded: true,
    });
    expect(retained[19]).toMatchObject({
      body: body(paragraph('stale 1')),
      superseded: true,
    });
  });
  it('records forward links, deduplicates backlinks, and rebuilds on save', async () => {
    const target = randomUUID(),
      source = randomUUID();
    const linked = body(
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Link',
            marks: [
              { type: 'link', attrs: { href: `notex://note/${target}` } },
            ],
          },
        ],
      },
      { type: 'noteLink', attrs: { noteId: target, label: 'Duplicate' } },
    );
    await request(
      'POST',
      '/notes',
      { id: source, body: linked, editedAt: editTime() },
      201,
    );
    await request(
      'POST',
      '/notes',
      { id: target, body: body(paragraph('Target')), editedAt: editTime() },
      201,
    );
    expect((await request('GET', `/notes/${target}/backlinks`)).json()).toEqual(
      [expect.objectContaining({ id: source })],
    );
    await request('PATCH', `/notes/${source}`, {
      body: body(paragraph('Unlinked')),
      editedAt: editTime(5),
    });
    expect((await request('GET', `/notes/${target}/backlinks`)).json()).toEqual(
      [],
    );
  });

  it('changes tag membership and settings, evaluates smart filters, and ranks search with snippets', async () => {
    const tag = randomUUID(),
      smart = randomUUID();
    const tagged = await makeNote('Quokka search test', { pinned: true });
    const untagged = randomUUID();
    await request(
      'POST',
      '/notes',
      {
        id: untagged,
        body: body(paragraph('Another title'), paragraph('Quokka body')),
        editedAt: editTime(),
      },
      201,
    );
    await request('POST', '/tags', { id: tag, name: 'Animals' }, 201);
    await request('PATCH', `/tags/${tag}`, { name: 'Marsupials' });
    expect((await request('GET', '/tags')).json()).toContainEqual(
      expect.objectContaining({ id: tag, name: 'Marsupials' }),
    );
    await request('PUT', `/notes/${tagged}/tags/${tag}`, undefined, 204);
    expect(
      (await request('GET', `/notes?tagId=${tag}&pinned=true`)).json(),
    ).toEqual([
      expect.objectContaining({
        id: tagged,
        tagIds: [tag],
        version: 2,
        preview: expect.stringContaining('Quokka'),
      }),
    ]);
    await request(
      'POST',
      '/smart-folders',
      {
        id: smart,
        name: 'Pinned animals',
        filter: {
          tags: [tag],
          pinned: true,
          text: 'quokka',
          edited: { from: editTime(-1), to: editTime(1) },
        },
      },
      201,
    );
    expect(
      (await request('GET', `/smart-folders/${smart}/notes`)).json(),
    ).toEqual([expect.objectContaining({ id: tagged })]);
    const hits = (await request('GET', '/search?q=quokka')).json();
    expect(hits.slice(0, 2)).toEqual([
      expect.objectContaining({
        id: tagged,
        snippet: expect.stringContaining('[[Quokka]]'),
      }),
      expect.objectContaining({ id: untagged }),
    ]);
    await request('DELETE', `/notes/${tagged}/tags/${tag}`, undefined, 204);
    expect(
      (await request('GET', `/smart-folders/${smart}/notes`)).json(),
    ).toEqual([]);
    await request('PATCH', `/smart-folders/${smart}`, { name: 'Renamed' });
    expect(
      (await request('GET', `/smart-folders/${smart}`)).json(),
    ).toMatchObject({ name: 'Renamed' });
    await request('DELETE', `/smart-folders/${smart}`, undefined, 204);
    await request('GET', `/smart-folders/${smart}`, undefined, 404);
    expect((await request('GET', '/settings')).json()).toMatchObject({
      data: {},
      version: 0,
    });
    await request('PUT', '/settings', { data: { theme: 'dark' } });
    await request('PUT', '/settings', { data: { theme: 'light' } });
    expect((await request('GET', '/settings')).json()).toMatchObject({
      data: { theme: 'light' },
      version: 2,
    });
  });

  it('keeps recently deleted notes restorable, purges expired content, and retains cursor tombstones', async () => {
    const id = await makeNote('perishablenote'),
      recent = await makeNote('recentnote');
    await request('DELETE', `/notes/${id}`, undefined, 204);
    await request('DELETE', `/notes/${recent}`, undefined, 204);
    expect((await request('GET', '/notes?deleted=true')).json()).toEqual(
      expect.arrayContaining([expect.objectContaining({ id })]),
    );
    expect((await request('GET', '/search?q=perishablenote')).json()).toEqual(
      [],
    );
    expect(
      (await request('POST', `/notes/${id}/restore`)).json(),
    ).toMatchObject({ id, deletedAt: null, version: 3 });
    await request('DELETE', `/notes/${id}`, undefined, 204);
    const now = new Date();
    const [expired] = await db
      .update(notes)
      .set({ deletedAt: new Date(now.getTime() - 30 * 86_400_000) })
      .where(eq(notes.id, id))
      .returning();
    expect(await maintain(db, now)).toBe(1);
    await request('GET', `/notes/${id}`, undefined, 404);
    expect(
      (await request('GET', `/notes/${recent}`)).json().deletedAt,
    ).not.toBeNull();
    expect(
      await db.select().from(noteRevisions).where(eq(noteRevisions.noteId, id)),
    ).toEqual([]);
    const [tombstone] = await db
      .select()
      .from(purgedNotes)
      .where(eq(purgedNotes.id, id));
    expect(tombstone?.serverSeq).toBeGreaterThan(expired!.serverSeq);
    await request(
      'POST',
      '/notes',
      { id, body: body(paragraph('Reused')), editedAt: editTime() },
      409,
    );
  });

  it('does not expose a later cursor until the previous writer commits', async () => {
    let unblock!: () => void;
    let didWrite!: () => void;
    const hold = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    const active = new Promise<void>((resolve) => {
      didWrite = resolve;
    });
    const pending = db.transaction(async (tx) => {
      const [row] = await tx
        .insert(sections)
        .values({ id: randomUUID(), name: 'First writer' })
        .returning();
      didWrite();
      await hold;
      return row!;
    });
    await active;
    const otherId = randomUUID();
    const second = request(
      'POST',
      '/sections',
      { id: otherId, name: 'Second writer' },
      201,
    );
    try {
      expect((await request('GET', '/sections')).json()).not.toContainEqual(
        expect.objectContaining({ id: otherId }),
      );
    } finally {
      unblock();
      await Promise.all([pending, second]);
    }
    expect(BigInt((await second).json().serverSeq)).toBeGreaterThan(
      (await pending).serverSeq,
    );
  });
});

registerSyncTests();
