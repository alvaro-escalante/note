import { randomBytes, randomUUID } from 'node:crypto';
import { desc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance, HTTPMethods } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { bootstrapAdmin } from '../src/auth.js';
import { connect, migrateDatabase } from '../src/db.js';
import { maintain } from '../src/maintenance.js';
import { noteRevisions, notes, purgedNotes, sections } from '../src/schema.js';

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

async function request(
  method: HTTPMethods,
  url: string,
  payload?: object,
  status = 200,
) {
  const response = await app!.inject({
    method,
    url,
    payload,
    headers: { cookie },
  });
  expect(response.statusCode, response.body).toBe(status);
  return response;
}

async function makeNote(
  text: string,
  placement: { folderId?: string; pinned?: boolean } = {},
) {
  const id = randomUUID();
  await request(
    'POST',
    '/notes',
    { id, body: body(paragraph(text)), editedAt: editTime(), ...placement },
    201,
  );
  return id;
}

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

describe('Phase 1 API on PostgreSQL', () => {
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
      expect.objectContaining({ id: tagged, tagIds: [tag], version: 2 }),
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
