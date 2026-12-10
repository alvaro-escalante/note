// @vitest-environment node
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import type { NoteBody, SyncChange } from '@note/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalRepository } from './localRepository.js';
import { ApiError } from './repository.js';
import { createVerifier, lockBody } from '../features/lock/crypto.js';

const a = { id: crypto.randomUUID(), email: 'a@example.com' };
const b = { id: crypto.randomUUID(), email: 'b@example.com' };
const at = '2025-01-01T10:00:00.000Z';
const text = (value: string): NoteBody => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
});
const stamps = (serverSeq: string) => ({
  version: 1,
  serverSeq,
  updatedAt: at,
  deletedAt: null,
});
const section = (id: string, name: string, seq: string): SyncChange => ({
  kind: 'section',
  row: { id, name, position: 0, ...stamps(seq) },
});
const instances: LocalRepository[] = [];
const names = new Set<string>();

const open = (name = crypto.randomUUID()) => {
  const auth = {
    me: vi.fn().mockRejectedValue(new ApiError(401, 'No cookie')),
    login: vi.fn().mockResolvedValue(a),
    logout: vi.fn().mockRejectedValue(new TypeError('Offline')),
  };
  const repo = new LocalRepository(auth, name);
  names.add(name);
  instances.push(repo);
  return { repo, auth, name };
};
const credentials = { email: a.email, password: 'example' };

afterEach(async () => {
  for (const repo of instances.splice(0)) repo.close();
  for (const name of names) {
    await Promise.all(
      [':session', `:account:${a.id}`, `:account:${b.id}`].map((suffix) =>
        Dexie.delete(`${name}${suffix}`),
      ),
    );
  }
  names.clear();
});

describe('LocalRepository', () => {
  it('migrates a v1 note without losing its body, search text or cursor', async () => {
    const { repo, name } = open();
    await repo.login(credentials);
    const id = crypto.randomUUID();
    const body = text('Migration sentinel');
    const previous = new Dexie(`${name}:account:${a.id}`);
    previous.version(1).stores({
      entities: 'key',
      outbox: '++order,&opId',
      meta: 'key',
      attachments: 'id,noteId',
      pendingAttachments: 'id,noteId,state',
      attachmentImages: 'id,noteId,accessedAt',
    });
    try {
      await previous.table('entities').add({
        key: `note:${id}`,
        change: {
          kind: 'note',
          row: {
            ...stamps('8'),
            id,
            body,
            bodyHash: '',
            bodyText: 'Migration sentinel',
            title: 'Migration sentinel',
            preview: '',
            editedAt: at,
            createdAt: at,
            folderId: null,
            pinned: false,
            tagIds: [],
          },
        },
      });
      await previous.table('meta').add({ key: 'cursor', value: '8' });
    } finally {
      previous.close();
    }
    expect(await repo.note(id)).toMatchObject({
      body,
      bodyText: 'Migration sentinel',
    });
    expect(await repo.notes()).toMatchObject([
      { id, title: 'Migration sentinel' },
    ]);
    expect(await repo.search('sentinel')).toMatchObject([{ id }]);
    expect(await repo.getCursor()).toBe('8');
    expect(await (await repo.database()).entities.count()).toBe(0);
  });
  it('migrates a sealed v2 outbox without loading its full body for the list', async () => {
    const { repo, name } = open();
    await repo.login(credentials);
    const previous = new Dexie(`${name}:account:${a.id}`);
    previous.version(2).stores({
      entities: 'key',
      outbox: '++order,&opId',
      meta: 'key',
      attachments: 'id,noteId',
      pendingAttachments: 'id,noteId,state',
      attachmentImages: 'id,noteId,accessedAt',
      noteSummaries: 'id',
      noteBodies: 'id',
      noteSearch: 'id',
    });
    const id = crypto.randomUUID();
    const opId = crypto.randomUUID();
    const body = text('Draft title\nOffline migration sentinel');
    const operation = {
      kind: 'note',
      action: 'create',
      id,
      opId,
      input: { body, editedAt: at },
    };
    try {
      await previous.table('outbox').add({
        operation,
        opId,
        sealed: true,
        at,
        bodyHash: 'draft-hash',
      });
    } finally {
      previous.close();
    }
    const db = await repo.database();
    expect(await repo.notes()).toMatchObject([{ id, title: 'Draft title' }]);
    expect(await db.outboxSummaries.toArray()).toMatchObject([
      {
        operation: { input: { body: { type: 'doc' } } },
        content: { bodyText: '' },
      },
    ]);
    expect(await repo.note(id)).toMatchObject({ body });
    expect(await repo.search('sentinel')).toMatchObject([{ id }]);
    expect(await repo.takeBatch(1)).toEqual([operation]);
    const sync = await repo.bindSync();
    expect(await sync.pendingNote(id)).toBe(true);
    await sync.applyPush({ results: [{ opId, status: 'applied' }] });
    expect(await sync.pendingNote(id)).toBe(false);
  });
  it('reopens the correct account offline, observes logout and rejects stale sync handles', async () => {
    const { repo, name } = open();
    const second = open(name);
    await expect(repo.me()).rejects.toMatchObject({ status: 401 });
    await expect(repo.sections()).rejects.toMatchObject({ status: 401 });
    await repo.login(credentials);
    const active = await repo.bindSync();
    const id = crypto.randomUUID();
    await repo.createSection({ id, name: 'Local' });
    await expect(second.repo.me()).resolves.toEqual(a);
    expect(second.auth.me).not.toHaveBeenCalled();
    expect((await second.repo.sections()).map((row) => row.id)).toEqual([id]);
    const listener = vi.fn();
    const stop = second.repo.observeSession(listener);
    try {
      await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
      await second.repo.logout();
      await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(2));
      await expect(second.repo.me()).rejects.toMatchObject({ status: 401 });
      second.auth.login.mockResolvedValueOnce(b);
      await second.repo.login(credentials);
      // The persisted outbox for A is neither visible nor lost while B is active.
      expect(await second.repo.sections()).toEqual([]);
      expect(await second.repo.pendingCount()).toBe(0);
      await expect(
        active.applyPull({
          nextCursor: '4',
          hasMore: false,
          changes: [section(id, 'Foreign', '4')],
        }),
      ).rejects.toMatchObject({ status: 401 });
      await second.repo.login(credentials);
      expect(await second.repo.pendingCount()).toBe(1);
      expect((await second.repo.sections())[0]?.name).toBe('Local');
    } finally {
      stop();
    }
  });

  it('seals retryable batches across tabs and rebases new writes over results', async () => {
    const { repo, name } = open();
    await repo.login(credentials);
    const { repo: other } = open(name);
    const id = crypto.randomUUID();
    await repo.createSection({ id, name: 'Local' });
    const [create] = await repo.takeBatch(10);
    expect(create).toMatchObject({
      kind: 'section',
      id,
      input: { name: 'Local' },
    });
    expect(create).not.toHaveProperty('input.id');
    await repo.renameSection(id, 'First');
    await other.renameSection(id, 'Second');
    expect(await repo.pendingCount()).toBe(2);
    expect(await other.takeBatch(10)).toEqual([create]);
    await repo.applyPush({
      results: [
        {
          opId: create!.opId,
          status: 'applied',
          current: section(id, 'Local', '2'),
        },
      ],
    });
    const [rename] = await other.takeBatch(10);
    expect(rename).toMatchObject({ input: { name: 'Second' } });
    await repo.renameSection(id, 'Third');
    expect(await other.takeBatch(10)).toEqual([rename]);
    await other.applyPush({
      results: [
        {
          opId: rename!.opId,
          status: 'rejected',
          current: section(id, 'Remote', '3'),
        },
      ],
    });
    expect((await repo.sections())[0]?.name).toBe('Third');
    const [third] = await repo.takeBatch(10);
    await repo.applyPull({
      nextCursor: '10',
      hasMore: false,
      changes: [section(id, 'Newest', '10')],
    });
    await repo.applyPush({
      results: [
        {
          opId: third!.opId,
          status: 'applied',
          current: section(id, 'Third', '9'),
        },
      ],
    });
    expect((await repo.sections())[0]?.name).toBe('Newest');
    expect(await repo.pendingCount()).toBe(0);
  });

  it('observes writes and rollbacks from another connection', async () => {
    const { repo, name } = open();
    await repo.login(credentials);
    const { repo: other } = open(name);
    const id = crypto.randomUUID();
    const listener = vi.fn();
    const stop = other.observeChanges(listener);
    try {
      await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
      await repo.createSection({ id, name: 'Temporary' });
      await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(2));
      const [op] = await repo.takeBatch(1);
      await repo.applyPush({
        results: [{ opId: op!.opId, status: 'rejected' }],
      });
      await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(3));
      expect(await other.sections()).toEqual([]);
    } finally {
      stop();
    }
  });

  it('applies pages and results atomically and never rewinds the cursor', async () => {
    const { repo } = open();
    await repo.login(credentials);
    const id = crypto.randomUUID();
    await expect(
      repo.applyPull({
        nextCursor: '4',
        hasMore: false,
        changes: [
          section(id, 'Must roll back', '3'),
          { kind: 'settings', row: { userId: b.id, data: {}, ...stamps('4') } },
        ],
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await repo.sections()).toEqual([]);
    expect(await repo.getCursor()).toBe('0');
    await repo.applyPull({
      nextCursor: '4',
      hasMore: true,
      changes: [section(id, 'Confirmed', '4')],
    });
    await repo.applyPull({
      nextCursor: '3',
      hasMore: false,
      changes: [section(id, 'Old', '3')],
    });
    expect(await repo.getCursor()).toBe('4');
    await repo.renameSection(id, 'Pending');
    await repo.reorderSection(id, 7);
    const [rename, reorder] = await repo.takeBatch(10);
    await expect(
      repo.applyPush({
        results: [
          {
            opId: rename!.opId,
            status: 'applied',
            current: section(id, 'Must roll back', '5'),
          },
          {
            opId: reorder!.opId,
            status: 'applied',
            current: section(crypto.randomUUID(), 'Mismatched ID', '6'),
          },
        ],
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await repo.pendingCount()).toBe(2);
    await repo.applyPush({
      results: [
        { opId: rename!.opId, status: 'rejected' },
        { opId: reorder!.opId, status: 'rejected' },
      ],
    });
    expect(await repo.sections()).toMatchObject([
      { name: 'Confirmed', position: 0 },
    ]);
  });

  it('projects folder moves, filters, full-text matches, backlinks, and settings offline', async () => {
    const { repo } = open();
    await repo.login(credentials);
    const [sectionId, folderId, childId, noteId, linkedId, tagId, smartId] =
      Array.from({ length: 7 }, () => crypto.randomUUID());
    await repo.createSection({ id: sectionId!, name: 'Work' });
    await repo.createFolder({ id: folderId!, sectionId, name: 'Parent' });
    await repo.createFolder({
      id: childId!,
      parentId: folderId,
      name: 'Child',
    });

    await expect(
      repo.moveFolder(folderId!, { parentId: childId! }),
    ).rejects.toMatchObject({ status: 400 });
    const body = text('Project notes');
    body.content!.push({
      type: 'paragraph',
      content: [
        { type: 'noteLink', attrs: { noteId: linkedId!, label: 'Meeting' } },
      ],
    });
    const note = await repo.createNote({
      id: noteId!,
      body,
      folderId: childId,
      editedAt: at,
      pinned: true,
    });
    expect(note).toMatchObject({
      title: 'Project notes',
      preview: 'Project notes\nMeeting',
    });
    expect(note.bodyHash).toMatch(/^[a-f0-9]{64}$/);
    await repo.createTag({ id: tagId!, name: 'Planning' });
    await repo.tagNote(noteId!, tagId!, true);
    await repo.createSmartFolder({
      id: smartId!,
      name: 'Projects',
      filter: {
        tags: [tagId!],
        text: '"project notes"',
        pinned: true,
        edited: { from: at, to: at },
      },
    });
    expect(await repo.smartNotes(smartId!)).toMatchObject([{ id: noteId }]);
    expect(await repo.backlinks(linkedId!)).toMatchObject([{ id: noteId }]);
    expect(await repo.search('NOTES -missing')).toMatchObject([
      { snippet: 'Project [[notes]]\nMeeting' },
    ]);
    expect(await repo.notes({ sectionId })).toHaveLength(1);
    await repo.moveFolder(folderId!, { parentId: null });
    expect(await repo.notes({ sectionId })).toHaveLength(0);
    expect(await repo.notes({ sectionId: null })).toHaveLength(1);
    await repo.deleteFolder(childId!);
    expect(await repo.note(noteId!)).toMatchObject({ folderId });
    await repo.deleteNote(noteId!);
    expect(await repo.notes()).toEqual([]);
    expect(await repo.notes({ deleted: true })).toHaveLength(1);
    await repo.restoreNote(noteId!);
    expect(await repo.notes()).toHaveLength(1);
    await repo.updateSettings({ theme: 'dark', extra: 1 });
    await repo.updateSettings({ theme: 'light' });
    expect(await repo.settings()).toMatchObject({ data: { theme: 'light' } });
    expect((await repo.settings()).data).not.toHaveProperty('extra');
  });

  it('deletes a tag and takes it off its notes', async () => {
    const { repo } = open();
    await repo.login(credentials);
    const [noteId, tagId, keepId] = Array.from({ length: 3 }, () =>
      crypto.randomUUID(),
    );
    await repo.createNote({ id: noteId!, body: text('Tagged'), editedAt: at });
    await repo.createTag({ id: tagId!, name: 'handover' });
    await repo.createTag({ id: keepId!, name: 'keep' });
    await repo.tagNote(noteId!, tagId!, true);
    await repo.tagNote(noteId!, keepId!, true);
    await repo.deleteTag(tagId!);
    expect(await repo.tags()).toMatchObject([{ id: keepId, name: 'keep' }]);
    expect((await repo.note(noteId!)).tagIds).toEqual([keepId]);
  });

  it('stores a locked note as ciphertext with only its title readable', async () => {
    const { repo, name } = open();
    await repo.login(credentials);
    const id = crypto.randomUUID();
    const { key } = await createVerifier('hunter22', undefined, 1000);
    const plain = text('Diary');
    plain.content!.push({
      type: 'paragraph',
      content: [{ type: 'text', text: 'secret-sentinel words' }],
    });
    await repo.createNote({ id, body: text('Diary'), editedAt: at });
    await repo.updateNote(id, {
      body: await lockBody(key, id, plain),
      editedAt: '2025-01-01T10:00:01.000Z',
    });
    // A pending plain edit from before the lock is dropped, not stored.
    const dropped = await repo.updateNote(id, {
      body: text('Diary plain-sentinel'),
      editedAt: '2025-01-01T10:00:02.000Z',
    });
    expect(dropped.body.attrs).toHaveProperty('locked');
    const [summary] = await repo.notes();
    expect(summary).toMatchObject({
      id,
      title: 'Diary',
      preview: '',
      locked: true,
    });
    expect(await repo.search('sentinel')).toEqual([]);
    expect(await repo.search('diary')).toMatchObject([{ id }]);
    const db = new Dexie(`${name}:account:${a.id}`);
    await db.open();
    try {
      const rows = await Promise.all(db.tables.map((table) => table.toArray()));
      expect(JSON.stringify(rows)).not.toContain('sentinel');
    } finally {
      db.close();
    }
    // Remove Lock is explicit, and is applied.
    const unlocked = await repo.updateNote(id, {
      body: text('Diary again'),
      editedAt: '2025-01-01T10:00:03.000Z',
      unlock: true,
    });
    expect(unlocked.body).toEqual(text('Diary again'));
    expect((await repo.notes())[0]).not.toHaveProperty('locked');
  });

  it('applies bulk note changes in one write and purges only deleted notes', async () => {
    const { repo } = open();
    await repo.login(credentials);
    const ids = [crypto.randomUUID(), crypto.randomUUID()];
    for (const id of ids)
      await repo.createNote({ id, body: text(`Note ${id}`), editedAt: at });
    await repo.bulkNotes(
      ids.map((id) => ({ id, action: 'pin', pinned: true })),
    );
    expect((await repo.notes()).every((note) => note.pinned)).toBe(true);
    await expect(repo.purgeNote(ids[0]!)).rejects.toMatchObject({
      status: 409,
    });
    await repo.bulkNotes(ids.map((id) => ({ id, action: 'delete' })));
    expect(await repo.notes()).toEqual([]);
    await repo.bulkNotes(ids.map((id) => ({ id, action: 'purge' })));
    expect(await repo.notes({ deleted: true })).toEqual([]);
  });

  it('keeps a dragged position locally and queues only the position', async () => {
    const { repo } = open();
    await repo.login(credentials);
    const ids = [crypto.randomUUID(), crypto.randomUUID()];
    for (const id of ids)
      await repo.createNote({ id, body: text(`Note ${id}`), editedAt: at });
    await repo.bulkNotes([
      { id: ids[0]!, action: 'position', position: 2048 },
      { id: ids[1]!, action: 'position', position: 1024 },
    ]);
    const positions = async () =>
      Object.fromEntries((await repo.notes()).map((n) => [n.id, n.position]));
    expect(await positions()).toEqual({ [ids[0]!]: 2048, [ids[1]!]: 1024 });
    // Queued as position-only updates, so nothing else is sent.
    const queued = (await repo.takeBatch(10)).filter(
      (op) => op.action === 'update',
    );
    expect(queued.map((op) => 'input' in op && op.input)).toEqual([
      { position: 2048 },
      { position: 1024 },
    ]);
  });

  it('an edit puts a dragged note back on top', async () => {
    const { repo } = open();
    await repo.login(credentials);
    const id = crypto.randomUUID();
    await repo.createNote({ id, body: text('Before'), editedAt: at });
    await repo.bulkNotes([{ id, action: 'position', position: 4096 }]);
    await repo.updateNote(id, { pinned: true });
    expect((await repo.notes())[0]?.position).toBe(4096);
    await repo.updateNote(id, {
      body: text('After'),
      editedAt: '2025-01-01T10:00:05.000Z',
    });
    expect((await repo.notes())[0]?.position).toBeNull();
  });

  it('sets, coalesces and clears a folder cover image offline', async () => {
    const { repo } = open();
    await repo.login(credentials);
    const id = crypto.randomUUID();
    await repo.createFolder({ id, name: 'Covered' });
    const first = 'data:image/webp;base64,AAAA';
    const second = 'data:image/jpeg;base64,BBBB';
    await repo.setFolderImage(id, first);
    await repo.setFolderImage(id, second);
    expect((await repo.folders())[0]!.image).toBe(second);
    await repo.setFolderImage(id, null);
    expect((await repo.folders())[0]!.image).toBeNull();
    await expect(
      repo.setFolderImage(id, 'javascript:alert(1)'),
    ).rejects.toThrow();
  });

  it('keeps lists per folder, orders items and syncs each item on its own', async () => {
    const { repo } = open();
    await repo.login(credentials);
    const folder = crypto.randomUUID();
    const parent = crypto.randomUUID();
    await repo.createFolder({ id: parent, name: 'Home' });
    await repo.createFolder({ id: folder, name: 'Shop', parentId: parent });
    const list = crypto.randomUUID();
    await repo.createList({ id: list, folderId: folder, title: 'Groceries' });
    const [milk, eggs, bread] = [1, 2, 3].map(() => crypto.randomUUID());
    await repo.createListItem({
      id: milk!,
      listId: list,
      text: 'milk',
      position: 0,
    });
    await repo.createListItem({
      id: eggs!,
      listId: list,
      text: 'eggs',
      position: 1,
    });
    await repo.createListItem({
      id: bread!,
      listId: list,
      text: 'bread',
      position: 2,
    });
    await repo.updateListItem(milk!, { doneAt: '2025-01-01T10:00:00.000Z' });
    await repo.updateListItem(bread!, { doneAt: '2025-01-01T11:00:00.000Z' });
    await repo.updateListItem(eggs!, { text: 'free range eggs' });
    const { items } = await repo.list(list);
    expect(items.map((item) => item.text)).toEqual([
      'free range eggs',
      'milk',
      'bread',
    ]);
    expect(await repo.lists(folder)).toMatchObject([
      { id: list, title: 'Groceries', total: 3, done: 2 },
    ]);
    expect(await repo.lists(null)).toEqual([]);
    // Each item keeps its own operation, so one tick never carries another
    // item's edit with it.
    const batch = await repo.takeBatch(50);
    expect(
      batch.filter((op) => op.kind === 'listItem').map((op) => op.id),
    ).toEqual([milk, eggs, bread, milk, bread, eggs]);
    await repo.deleteListItem(eggs!);
    expect((await repo.list(list)).items).toHaveLength(2);
    // Deleting the folder moves its lists up to the parent, like notes.
    await repo.deleteFolder(folder);
    expect((await repo.lists(parent)).map((row) => row.id)).toEqual([list]);
    await repo.deleteList(list);
    expect(await repo.lists(parent)).toEqual([]);
    await repo.restoreList(list);
    expect(await repo.lists(parent)).toHaveLength(1);
    // Delete Immediately only works from Recently Deleted.
    await expect(repo.purgeList(list)).rejects.toThrow();
    await repo.deleteList(list);
    expect(await repo.deletedLists()).toHaveLength(1);
    await repo.purgeList(list);
    expect(await repo.deletedLists()).toEqual([]);
    await expect(repo.list(list)).rejects.toThrow();
  });

  it('drops a list and its items when another device deletes it for good', async () => {
    const { repo } = open();
    await repo.login(credentials);
    const list = crypto.randomUUID();
    const item = crypto.randomUUID();
    await repo.applyPull({
      changes: [
        {
          kind: 'list',
          row: {
            ...stamps('1'),
            id: list,
            folderId: null,
            title: 'Old',
            pinned: false,
            createdAt: at,
          },
        },
        {
          kind: 'listItem',
          row: {
            ...stamps('2'),
            id: item,
            listId: list,
            text: 'x',
            position: 0,
            doneAt: null,
            createdAt: at,
          },
        },
        { kind: 'purgedNote', row: { id: list, serverSeq: '3' } },
      ],
      nextCursor: '3',
      hasMore: false,
    });
    expect(await repo.lists(null)).toEqual([]);
    const db = await repo.database();
    expect(await db.entities.get(`listItem:${item}`)).toBeUndefined();
  });

  it('looks up synced backlinks by index and overlays queued link removals', async () => {
    const { repo } = open();
    await repo.login(credentials);
    const id = crypto.randomUUID();
    const target = crypto.randomUUID();
    const db = await repo.database();
    await db.noteSummaries.put({
      ...stamps('1'),
      id,
      bodyHash: 'synced',
      title: 'Source',
      preview: '',
      editedAt: at,
      createdAt: at,
      folderId: null,
      pinned: false,
      tagIds: [],
    });
    await db.noteSearch.put({ id, bodyText: 'Source', links: [target] });
    expect(await repo.backlinks(target)).toMatchObject([{ id }]);
    await repo.updateNote(id, { body: text('Link removed'), editedAt: at });
    expect(await repo.backlinks(target)).toEqual([]);
  });

  it('gates uploads on confirmed live notes and removes blobs on attachment tombstones and note purge', async () => {
    const { repo } = open();
    await repo.login(credentials);
    const noteId = crypto.randomUUID();
    const id = crypto.randomUUID();
    const note = await repo.createNote({
      id: noteId,
      editedAt: at,
      body: text('Photo'),
    });
    expect(await repo.noteOnServer(noteId)).toBe(false);
    const [create] = await repo.takeBatch(1);
    const confirmed: SyncChange = {
      kind: 'note',
      row: { ...note, ...stamps('1') },
    };
    await repo.applyPush({
      results: [{ opId: create!.opId, status: 'applied', current: confirmed }],
    });
    expect(await repo.noteOnServer(noteId)).toBe(true);
    const db = await repo.database();
    const blob = new Blob(['image']);
    const item = {
      id,
      noteId,
      originalName: 'a.png',
      size: blob.size,
      mime: 'image/png',
    };
    await db.pendingAttachments.add({
      ...item,
      blob,
      createdAt: 0,
      state: 'queued',
      acceptedBytes: 0,
    });
    await db.attachmentImages.add({
      id,
      noteId,
      blob,
      size: blob.size,
      accessedAt: 0,
    });
    await repo.applyPull({
      nextCursor: '2',
      hasMore: false,
      changes: [
        {
          kind: 'attachment',
          row: {
            ...item,
            sha256: 'digest',
            createdAt: at,
            ...stamps('2'),
            deletedAt: at,
          },
        },
      ],
    });
    expect(await db.pendingAttachments.count()).toBe(0);
    expect(await db.attachmentImages.count()).toBe(0);
    const second = { ...item, id: crypto.randomUUID() };
    await db.pendingAttachments.add({
      ...second,
      blob,
      createdAt: 0,
      state: 'queued',
      acceptedBytes: 0,
    });
    await repo.deleteNote(noteId);
    expect(await repo.noteOnServer(noteId)).toBe(false);
    await repo.applyPull({
      nextCursor: '3',
      hasMore: false,
      changes: [{ kind: 'purgedNote', row: { id: noteId, serverSeq: '3' } }],
    });
    expect(await db.attachments.count()).toBe(0);
    expect(await db.pendingAttachments.count()).toBe(0);
    await repo.applyPull({
      nextCursor: '4',
      hasMore: false,
      changes: [{ ...confirmed, row: { ...confirmed.row, serverSeq: '4' } }],
    });
    await expect(repo.note(noteId)).rejects.toMatchObject({ status: 404 });
    await expect(repo.restoreNote(noteId)).rejects.toMatchObject({
      status: 404,
    });
  });
});
