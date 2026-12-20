import { liveQuery } from 'dexie';
import * as shared from '@note/shared';
import type {
  SyncChange,
  SyncOperation,
  SyncPullResponse,
  SyncPushResponse,
} from '@note/shared';
import {
  openLocalDatabase,
  type LocalDatabase,
  openLocalSessionDatabase,
  type LocalSessionDatabase,
  splitNote,
  summarizeOutbox,
  type LocalSession,
  type OutboxEntry,
} from './localDatabase.js';
import {
  prepareContent,
  localTextSearch,
  type createTextIndex,
} from './localContent.js';
import { apiTarget } from './api.js';
import { createBackgroundSearch } from './search-client.js';
import {
  byName,
  byPosition,
  live,
  LocalProjection,
  requireRow,
  summarize,
} from './localProjection.js';
import {
  apiError,
  ApiRepository,
  type BulkNoteOperation,
  type NoteFilters,
  type NotesRepository,
} from './repository.js';

type AuthClient = Pick<NotesRepository, 'me' | 'login' | 'logout'>;
type Scope = {
  db: LocalDatabase;
  session: LocalSession & { profile: NonNullable<LocalSession['profile']> };
};
const signIn = () => apiError(401, 'Sign in to open local notes');
const syncedKey = (kind: SyncChange['kind'], id: string) => `${kind}:${id}`;
const rowId = (change: SyncChange) =>
  change.kind === 'settings' ? change.row.userId : change.row.id;
/** The sync operation for one bulk change to a note. */
const bulkOperation = (change: BulkNoteOperation) => {
  if (change.action === 'move')
    return { action: 'move', input: { folderId: change.folderId } };
  if (change.action === 'pin')
    return { action: 'update', input: { pinned: change.pinned } };
  if (change.action === 'position')
    return { action: 'update', input: { position: change.position } };
  return { action: change.action };
};
const newer = (a: string, b: string) => BigInt(a) > BigInt(b);

const combine = (
  previous: OutboxEntry | undefined,
  next: OutboxEntry,
): OutboxEntry => {
  if (!previous || previous.sealed) return next;
  const { operation: a } = previous;
  const { operation: b } = next;
  if (a.kind !== b.kind || a.id !== b.id || a.action !== b.action) return next;
  if (
    !('input' in a) ||
    !('input' in b) ||
    !['rename', 'reorder', 'tag', 'update', 'image'].includes(b.action)
  )
    return next;
  if (
    a.action === 'tag' &&
    b.action === 'tag' &&
    a.input.tagId !== b.input.tagId
  )
    return next;
  if (
    a.kind === 'note' &&
    a.action === 'update' &&
    b.kind === 'note' &&
    b.action === 'update'
  ) {
    // The server can reject a stale body together with its metadata. Merging
    // a metadata change into that edit would change which fields can survive.
    if (a.input.body || b.input.body) {
      if (
        !a.input.body ||
        !b.input.body ||
        a.input.folderId !== undefined ||
        b.input.folderId !== undefined ||
        a.input.pinned !== undefined ||
        b.input.pinned !== undefined ||
        Date.parse(b.input.editedAt!) <= Date.parse(a.input.editedAt!)
      )
        return next;
    }
  }
  const input =
    b.action === 'update' && b.kind !== 'settings'
      ? { ...a.input, ...b.input }
      : b.input;
  const operation = shared.syncOperation.parse({ ...b, opId: a.opId, input });
  return {
    ...next,
    order: previous.order,
    opId: previous.opId,
    operation,
    bodyHash: next.bodyHash ?? previous.bodyHash,
  };
};

export class LocalRepository implements NotesRepository {
  private readonly sessions: LocalSessionDatabase;
  private readonly accounts = new Map<string, LocalDatabase>();
  private backgroundSearch: ReturnType<typeof createBackgroundSearch>;

  constructor(
    private readonly auth: AuthClient = new ApiRepository(),
    private readonly name = 'notex-local',
    private readonly requireDesktopCredential = false,
  ) {
    this.sessions = openLocalSessionDatabase(`${name}:session`);
  }

  private getSession = () => this.sessions.sessions.get('active');

  private dbFor(id: string) {
    let db = this.accounts.get(id);
    if (!db) {
      db = openLocalDatabase(`${this.name}:account:${id}`);
      this.accounts.set(id, db);
    }
    return db;
  }

  private async activate(
    profile: NonNullable<LocalSession['profile']>,
    expected?: string,
  ) {
    return this.sessions.transaction('rw', this.sessions.sessions, async () => {
      if ((await this.getSession())?.revision !== expected) return false;
      await this.sessions.sessions.put({
        key: 'active',
        profile,
        revision: crypto.randomUUID(),
      });
      this.backgroundSearch?.close();
      this.backgroundSearch = undefined;
      return true;
    });
  }

  async me() {
    const stored = await this.getSession();
    if (stored) {
      if (!stored.profile) throw signIn();
      if (
        this.requireDesktopCredential &&
        (await this.auth.me()).id !== stored.profile.id
      )
        throw signIn();
      return stored.profile;
    }
    const profile = await this.auth.me();
    if (await this.activate(profile)) return profile;
    const current = await this.getSession();
    if (!current?.profile) throw signIn();
    return current.profile;
  }

  async login(input: Parameters<NotesRepository['login']>[0]) {
    const expected = (await this.getSession())?.revision;
    const profile = await this.auth.login(input);
    if (!(await this.activate(profile, expected)))
      throw apiError(409, 'Local session changed; sign in again');
    return profile;
  }

  async logout() {
    if (this.requireDesktopCredential) await this.auth.logout();
    await this.sessions.sessions.put({
      key: 'active',
      profile: null,
      revision: crypto.randomUUID(),
    });
    this.backgroundSearch?.close();
    this.backgroundSearch = undefined;
    // Explicit logout must take effect offline even if the cookie cannot be revoked.
    if (!this.requireDesktopCredential)
      await this.auth.logout().catch(() => undefined);
  }

  private async scope(revision?: string): Promise<Scope> {
    const session = await this.getSession();
    if (
      !session?.profile ||
      (revision !== undefined && session.revision !== revision)
    )
      throw signIn();
    return {
      db: this.dbFor(session.profile.id),
      session: { ...session, profile: session.profile },
    };
  }

  async database() {
    return (await this.scope()).db;
  }

  close() {
    this.backgroundSearch?.close();
    this.backgroundSearch = undefined;
    for (const db of this.accounts.values()) db.close();
    this.accounts.clear();
    this.sessions.close();
  }

  private async projection(
    { db, session }: Scope,
    bodyId?: string,
    withSearch = false,
    backlinkTarget?: string,
  ) {
    const searchRows = () => {
      if (withSearch) return db.noteSearch.toArray();
      return bodyId
        ? db.noteSearch.get(bodyId).then((row) => (row ? [row] : []))
        : [];
    };
    const [entities, pending, loaded, body, search, backlinkIds] =
      await Promise.all([
        db.entities.toArray(),
        this.projectedOutbox(db, bodyId, withSearch),
        this.summaryRows(db, bodyId, backlinkTarget),
        bodyId ? db.noteBodies.get(bodyId) : undefined,
        searchRows(),
        backlinkTarget
          ? db.noteSearch.where('links').equals(backlinkTarget).primaryKeys()
          : [],
      ]);
    // A backlinks read only needs the notes that can link to the target:
    // those the search index lists and those with unsynced edits.
    const summaries = backlinkTarget
      ? await this.linkingSummaries(db, backlinkIds, pending)
      : loaded;
    const indexed = new Map(search.map((row) => [row.id, row]));
    for (const summary of summaries) {
      entities.push({
        key: syncedKey('note', summary.id),
        change: {
          kind: 'note',
          row: {
            ...summary,
            body: body?.id === summary.id ? body.body : { type: 'doc' },
            bodyText: indexed.get(summary.id)?.bodyText ?? '',
          },
        },
      });
    }
    return new LocalProjection(
      session.profile,
      entities,
      pending,
      backlinkTarget
        ? new Map(backlinkIds.map((id) => [id, [backlinkTarget]]))
        : new Map(search.map((row) => [row.id, row.links])),
    );
  }

  private summaryRows(
    db: LocalDatabase,
    bodyId?: string,
    backlinkTarget?: string,
  ) {
    if (bodyId)
      return db.noteSummaries.get(bodyId).then((row) => (row ? [row] : []));
    return backlinkTarget ? [] : db.noteSummaries.toArray();
  }

  private async linkingSummaries(
    db: LocalDatabase,
    indexed: string[],
    pending: OutboxEntry[],
  ) {
    const ids = new Set(indexed);
    for (const { operation } of pending)
      if (operation.kind === 'note') ids.add(operation.id);
    const rows = await db.noteSummaries.bulkGet([...ids]);
    return rows.filter((row) => row !== undefined);
  }

  private async projectedOutbox(
    db: LocalDatabase,
    bodyId?: string,
    withSearch = false,
  ) {
    if (withSearch) return db.outbox.orderBy('order').toArray();
    const pending = await db.outboxSummaries.orderBy('order').toArray();
    if (!bodyId) return pending;
    const relevant = pending.filter(
      ({ operation }) => operation.kind !== 'note' || operation.id === bodyId,
    );
    const orders = relevant.flatMap(({ order, operation }) =>
      operation.kind === 'note' ? [order] : [],
    );
    const full = new Map(
      (await db.outbox.bulkGet(orders)).map((entry) => [entry?.order, entry]),
    );
    return relevant.map((entry) => full.get(entry.order) ?? entry);
  }

  private async read<T>(
    read: (view: LocalProjection) => T,
    bodyId?: string,
    withSearch = false,
    backlinkTarget?: string,
    revision?: string,
  ) {
    const scope = await this.scope(revision);
    const { db } = scope;
    return db.transaction(
      'r',
      [
        db.entities,
        db.outbox,
        db.outboxSummaries,
        db.noteSummaries,
        ...(bodyId ? [db.noteBodies] : []),
        ...(withSearch || bodyId || backlinkTarget ? [db.noteSearch] : []),
      ],
      async () =>
        read(await this.projection(scope, bodyId, withSearch, backlinkTarget)),
    );
  }

  private async write<T>(
    kind: SyncOperation['kind'],
    action: SyncOperation['action'],
    id: string,
    input: unknown,
    read: (view: LocalProjection, id: string) => T,
    revision?: string,
    immediate = false,
  ) {
    const scope = await this.scope(revision);
    const { db } = scope;
    const target = shared.id.parse(id);
    const operation = shared.syncOperation.parse({
      opId: crypto.randomUUID(),
      kind,
      action,
      id: target,
      ...(input !== undefined && { input }),
    });
    const body =
      operation.kind === 'note' &&
      (operation.action === 'create' || operation.action === 'update')
        ? operation.input.body
        : undefined;
    const prepared = body && (await prepareContent(body, immediate));
    await this.scope(scope.session.revision);
    return db.transaction(
      'rw',
      [
        db.entities,
        db.outbox,
        db.outboxSummaries,
        db.meta,
        db.noteSummaries,
        db.noteBodies,
        db.noteSearch,
      ],
      async () => {
        const view = await this.projection(
          scope,
          kind === 'note' ? target : undefined,
        );
        // The entity a create names is already there (or purged).
        const exists = () => {
          switch (kind) {
            case 'note':
              return view.notes.has(target) || view.purgedNotes.has(target);
            case 'section':
              return view.sections.has(target);
            case 'folder':
              return view.folders.has(target);
            case 'tag':
              return view.tags.has(target);
            case 'list':
              return view.lists.has(target) || view.purgedNotes.has(target);
            case 'listItem':
              return view.listItems.has(target);
            default:
              return view.smartFolders.has(target);
          }
        };
        if (action === 'create' && exists())
          throw apiError(409, 'This ID is already in use');
        // A locked note only turns back into plain text through Remove Lock.
        // Any other plain edit (say, pending from before it was locked) is
        // dropped here, before it reaches the outbox.
        if (
          operation.kind === 'note' &&
          operation.action === 'update' &&
          operation.input.body &&
          !operation.input.unlock &&
          !shared.isLockedNoteBody(operation.input.body)
        ) {
          const current = view.notes.get(target);
          if (current && shared.isLockedNoteBody(current.body))
            return read(view, target);
        }
        const next = {
          operation,
          opId: operation.opId,
          sealed: false,
          at: new Date().toISOString(),
          ...prepared,
        };
        view.apply(next);
        const entry = combine(await db.outbox.orderBy('order').last(), next);
        const order = await db.outbox.put(entry);
        await db.outboxSummaries.put(summarizeOutbox(entry, order));
        await db.meta.put({ key: 'localWrite', value: crypto.randomUUID() });
        return read(view, target);
      },
    );
  }

  sections = () => this.read((view) => live(view.sections).sort(byPosition));
  createSection = ({
    id,
    ...input
  }: Parameters<NotesRepository['createSection']>[0]) =>
    this.write('section', 'create', id, input, (view, key) =>
      view.sections.get(key)!,
    );
  renameSection = (id: string, name: string) =>
    this.write('section', 'rename', id, { name }, (view, key) =>
      view.sections.get(key)!,
    );
  reorderSection = (id: string, position: number) =>
    this.write('section', 'reorder', id, { position }, (view, key) =>
      view.sections.get(key)!,
    );
  deleteSection = (id: string) =>
    this.write('section', 'delete', id, undefined, () => undefined);
  folders = () => this.read((view) => view.folderTree());
  createFolder = ({
    id,
    ...input
  }: Parameters<NotesRepository['createFolder']>[0]) =>
    this.write('folder', 'create', id, input, () => undefined);
  renameFolder = (id: string, name: string) =>
    this.write('folder', 'rename', id, { name }, () => undefined);
  reorderFolder = (id: string, position: number) =>
    this.write('folder', 'reorder', id, { position }, () => undefined);
  moveFolder = (
    id: string,
    input: Parameters<NotesRepository['moveFolder']>[1],
  ) => this.write('folder', 'move', id, input, () => undefined);
  setFolderImage = (id: string, image: string | null) =>
    this.write('folder', 'image', id, { image }, () => undefined);
  deleteFolder = (id: string) =>
    this.write('folder', 'delete', id, undefined, () => undefined);

  notes = (filters?: NoteFilters) =>
    this.read((view) => view.listNotes(filters).map(summarize));
  note = (id: string) =>
    this.read(
      (view) => requireRow(view.notes, shared.id.parse(id), 'Note', true),
      id,
    );
  createNote = ({
    id,
    ...input
  }: Parameters<NotesRepository['createNote']>[0]) =>
    this.write('note', 'create', id, input, (view, key) =>
      view.notes.get(key)!,
    );
  updateNote = (
    id: string,
    input: Parameters<NotesRepository['updateNote']>[1],
    options?: { immediate?: boolean },
  ) =>
    this.write(
      'note',
      'update',
      id,
      input,
      (view, key) => view.notes.get(key)!,
      undefined,
      options?.immediate,
    );
  deleteNote = (id: string) =>
    this.write('note', 'delete', id, undefined, () => undefined);
  restoreNote = (id: string) =>
    this.write('note', 'restore', id, undefined, (view, key) =>
      view.notes.get(key)!,
    );
  purgeNote = (id: string) =>
    this.write('note', 'purge', id, undefined, () => undefined);
  /** Bulk actions on selected notes: one local transaction for all. */
  bulkNotes = async (changes: BulkNoteOperation[]) => {
    if (!changes.length) return;
    const scope = await this.scope();
    const { db } = scope;
    const at = new Date().toISOString();
    const operations = changes.map((change) =>
      shared.syncOperation.parse({
        opId: crypto.randomUUID(),
        kind: 'note',
        id: shared.id.parse(change.id),
        ...bulkOperation(change),
      }),
    );
    await db.transaction(
      'rw',
      [
        db.entities,
        db.outbox,
        db.outboxSummaries,
        db.meta,
        db.noteSummaries,
        db.noteBodies,
        db.noteSearch,
      ],
      async () => {
        const view = await this.projection(scope);
        let last = await db.outbox.orderBy('order').last();
        for (const operation of operations) {
          const next = { operation, opId: operation.opId, sealed: false, at };
          view.apply(next);
          const entry = combine(last, next);
          const order = await db.outbox.put(entry);
          await db.outboxSummaries.put(summarizeOutbox(entry, order));
          last = { ...entry, order };
        }
        await db.meta.put({ key: 'localWrite', value: crypto.randomUUID() });
      },
    );
  };
  backlinks = async (id: string) => {
    const key = shared.id.parse(id);
    return this.read(
      (view) =>
        view
          .listNotes()
          .filter((note) => view.linksTo(note, key))
          .map(summarize),
      undefined,
      false,
      key,
    );
  };

  tags = () => this.read((view) => live(view.tags).sort(byName));
  createTag = ({ id, ...input }: Parameters<NotesRepository['createTag']>[0]) =>
    this.write('tag', 'create', id, input, (view, key) => view.tags.get(key)!);
  renameTag = (id: string, name: string) =>
    this.write('tag', 'rename', id, { name }, (view, key) =>
      view.tags.get(key)!,
    );
  deleteTag = (id: string) =>
    this.write('tag', 'delete', id, undefined, () => undefined);
  tagNote = (id: string, tagId: string, attached: boolean) =>
    this.write('note', 'tag', id, { tagId, attached }, () => undefined);
  smartFolders = () =>
    this.read((view) => live(view.smartFolders).sort(byName));
  createSmartFolder = ({
    id,
    ...input
  }: Parameters<NotesRepository['createSmartFolder']>[0]) =>
    this.write('smartFolder', 'create', id, input, (view, key) =>
      view.smartFolders.get(key)!,
    );
  updateSmartFolder = (
    id: string,
    input: Parameters<NotesRepository['updateSmartFolder']>[1],
  ) =>
    this.write('smartFolder', 'update', id, input, (view, key) =>
      view.smartFolders.get(key)!,
    );
  deleteSmartFolder = (id: string) =>
    this.write('smartFolder', 'delete', id, undefined, () => undefined);
  smartNotes = (id: string) =>
    this.read(
      (view) => {
        const { filter } = requireRow(
          view.smartFolders,
          shared.id.parse(id),
          'Smart folder',
        );
        const match = filter.text ? localTextSearch(filter.text) : undefined;
        const within = (
          value: string,
          range?: { from?: string; to?: string },
        ) =>
          (!range?.from || Date.parse(value) >= Date.parse(range.from)) &&
          (!range?.to || Date.parse(value) <= Date.parse(range.to));
        return view
          .listNotes({ pinned: filter.pinned })
          .filter(
            (row) =>
              (filter.tags?.every((tag) => row.tagIds.includes(tag)) ?? true) &&
              (!match || match(row.bodyText)) &&
              within(row.createdAt, filter.created) &&
              within(row.editedAt, filter.edited),
          )
          .map(summarize);
      },
      undefined,
      true,
    );
  search = async (q: string, offset = 0) => {
    shared.searchQuery.parse({ q, offset });
    const {
      session: { revision },
    } = await this.scope();
    let worker: typeof this.backgroundSearch;
    try {
      worker = this.backgroundSearch ??= createBackgroundSearch();
      if (worker) {
        const hits = await worker.search({
          database: this.name,
          revision,
          query: q,
          offset,
        });
        await this.scope(revision);
        return hits;
      }
    } catch (error) {
      await this.scope(revision);
      if (worker && this.backgroundSearch === worker) {
        worker.close();
        this.backgroundSearch = undefined;
      }
      console.warn(
        'Local search worker unavailable; searching without it.',
        error,
      );
    }
    return this.searchLocal(q, offset, revision);
  };

  async searchLocal(
    q: string,
    offset = 0,
    revision?: string,
    index?: ReturnType<typeof createTextIndex>,
  ) {
    const query = shared.searchQuery.parse({ q, offset });
    const hits = await this.read(
      (view) => {
        const match = localTextSearch(query.q, index);
        return view
          .listNotes()
          .flatMap((note) => {
            const hit = match(note.bodyText);
            return hit ? [{ ...summarize(note), ...hit }] : [];
          })
          .sort((a, b) => b.rank - a.rank)
          .slice(query.offset, query.offset + query.limit);
      },
      undefined,
      true,
      undefined,
      revision,
    );
    if (revision) await this.scope(revision);
    return hits;
  }
  lists = (folderId?: string | null) =>
    this.read((view) => view.listsIn(folderId));
  deletedLists = () => this.read((view) => view.listsIn(null, true));
  list = (id: string) =>
    this.read((view) => {
      const list = requireRow(view.lists, shared.id.parse(id), 'List', true);
      return { list, items: view.itemsOf(list.id) };
    });
  createList = ({ id, ...input }: { id: string } & shared.ListCreate) =>
    this.write('list', 'create', id, input, (view, key) =>
      view.lists.get(key)!,
    );
  updateList = (id: string, input: shared.ListUpdate) =>
    this.write('list', 'update', id, input, (view, key) =>
      view.lists.get(key)!,
    );
  deleteList = (id: string) =>
    this.write('list', 'delete', id, undefined, () => undefined);
  restoreList = (id: string) =>
    this.write('list', 'restore', id, undefined, () => undefined);
  /** Delete Immediately, from Recently Deleted only. */
  purgeList = (id: string) =>
    this.write('list', 'purge', id, undefined, () => undefined);
  createListItem = ({ id, ...input }: { id: string } & shared.ListItemCreate) =>
    this.write('listItem', 'create', id, input, (view, key) =>
      view.listItems.get(key)!,
    );
  updateListItem = (id: string, input: shared.ListItemUpdate) =>
    this.write('listItem', 'update', id, input, (view, key) =>
      view.listItems.get(key)!,
    );
  deleteListItem = (id: string) =>
    this.write('listItem', 'delete', id, undefined, () => undefined);

  settings = () => this.read((view) => view.settings);
  updateSettings = async (data: shared.SettingsData) => {
    const { session } = await this.scope();
    return this.write(
      'settings',
      'update',
      session.profile.id,
      { data },
      (view) => view.settings,
      session.revision,
    );
  };

  async noteOnServer(id: string, database?: LocalDatabase) {
    const scope = await this.scope();
    const { db } = scope;
    if (database && database !== db) return false;
    return db.transaction(
      'r',
      [db.entities, db.outbox, db.outboxSummaries, db.noteSummaries],
      async () => {
        const key = shared.id.parse(id);
        const base = await db.noteSummaries.get(key);
        return (
          base?.deletedAt === null &&
          (await this.projection(scope)).notes.get(key)?.deletedAt === null
        );
      },
    );
  }

  private async storeChange(
    db: LocalDatabase,
    change: SyncChange,
    userId: string,
  ) {
    const id = rowId(change);
    const seq = change.row.serverSeq;
    const key = syncedKey(change.kind, id);
    if (change.kind === 'settings' && id !== userId)
      throw apiError(409, 'Settings belong to another account');
    if (change.kind === 'attachment') {
      const existing = await db.attachments.get(id);
      if (existing && !newer(seq, existing.serverSeq)) return;
      if (await db.entities.get(syncedKey('purgedNote', change.row.noteId)))
        return;
      await db.attachments.put(change.row);
      if (change.row.deletedAt) {
        await db.attachmentImages.delete(id);
        await db.pendingAttachments.delete(id);
      }
      return;
    }
    const existing =
      change.kind === 'note'
        ? (await db.noteSummaries.get(id))?.serverSeq
        : (await db.entities.get(key))?.change.row.serverSeq;
    if (existing !== undefined && !newer(seq, existing)) return;
    if (
      (change.kind === 'note' || change.kind === 'list') &&
      (await db.entities.get(syncedKey('purgedNote', id)))
    )
      return;
    if (
      change.kind === 'listItem' &&
      (await db.entities.get(syncedKey('purgedNote', change.row.listId)))
    )
      return;
    if (change.kind === 'note') {
      const { summary, body, search } = splitNote(change.row);
      await db.noteSummaries.put(summary);
      await db.noteBodies.put(body);
      await db.noteSearch.put(search);
    } else {
      await db.entities.put({ key, change });
    }
    if (change.kind === 'purgedNote') {
      // The same tombstone retires a list (Delete Immediately) and its items.
      await db.entities.delete(syncedKey('list', id));
      await db.entities
        .where('key')
        .startsWith('listItem:')
        .filter(
          ({ change: item }) =>
            item.kind === 'listItem' && item.row.listId === id,
        )
        .delete();
      await db.noteSummaries.delete(id);
      await db.noteBodies.delete(id);
      await db.noteSearch.delete(id);
      await db.attachments.where('noteId').equals(id).delete();
      await db.pendingAttachments.where('noteId').equals(id).delete();
      await db.attachmentImages.where('noteId').equals(id).delete();
    } else if (change.kind === 'note' && change.row.deletedAt) {
      await db.attachmentImages.where('noteId').equals(id).delete();
    }
  }

  private async inSyncTransaction(
    callback: (scope: Scope) => Promise<void>,
    revision?: string,
  ) {
    const scope = await this.scope(revision);
    const { db } = scope;
    await db.transaction(
      'rw',
      [
        db.entities,
        db.meta,
        db.outbox,
        db.outboxSummaries,
        db.attachments,
        db.attachmentImages,
        db.pendingAttachments,
        db.noteSummaries,
        db.noteBodies,
        db.noteSearch,
      ],
      () => callback(scope),
    );
  }

  async takeBatch(
    limit: number,
    revision?: string,
    hold?: ReadonlySet<SyncOperation['kind']>,
  ): Promise<SyncOperation[]> {
    if (!Number.isSafeInteger(limit) || limit < 1)
      throw new RangeError('Expected positive batch limit');
    const { db } = await this.scope(revision);
    return db.transaction('rw', db.outbox, async () => {
      // Held kinds (a server without lists yet) wait in the outbox while
      // everything else goes ahead.
      const head = await db.outbox
        .orderBy('order')
        .filter((entry) => !hold?.has(entry.operation.kind))
        .limit(Math.min(limit, shared.syncBatchLimit))
        .toArray();
      const batch = head[0]?.sealed
        ? head.filter((entry) => entry.sealed)
        : head;
      if (batch.length && !batch[0]!.sealed)
        await db.outbox.bulkPut(
          batch.map((entry) => ({ ...entry, sealed: true })),
        );
      return batch.map(({ operation }) => operation);
    });
  }

  async applyPush(response: SyncPushResponse, revision?: string) {
    const data = shared.syncPushResponse.parse(response);
    await this.inSyncTransaction(async ({ db, session }) => {
      let changed = false;
      for (const result of data.results) {
        const entry = await db.outbox.get({ opId: result.opId });
        if (!entry?.sealed) continue;
        if (result.current) {
          const { kind, id } = entry.operation;
          if (
            rowId(result.current) !== id ||
            (result.current.kind !== kind &&
              !(
                (kind === 'note' || kind === 'list') &&
                result.current.kind === 'purgedNote'
              ))
          )
            throw apiError(409, 'Sync result does not match pending operation');
          await this.storeChange(db, result.current, session.profile.id);
        }
        await db.outbox.delete(entry.order!);
        await db.outboxSummaries.delete(entry.order!);
        changed = true;
      }
      if (changed)
        await db.meta.put({ key: 'remoteWrite', value: crypto.randomUUID() });
    }, revision);
  }

  async getCursor(revision?: string) {
    const { db } = await this.scope(revision);
    return (await db.meta.get('cursor'))?.value ?? '0';
  }

  async lastPulledAt(revision?: string) {
    const { db } = await this.scope(revision);
    const value = (await db.meta.get('lastPulledAt'))?.value;
    return value === undefined ? undefined : Number(value);
  }

  async applyPull(response: SyncPullResponse, revision?: string) {
    const data = shared.syncPullResponse.parse(response);
    await this.inSyncTransaction(async ({ db, session }) => {
      const cursor = (await db.meta.get('cursor'))?.value ?? '0';
      if (!data.hasMore && BigInt(data.nextCursor) >= BigInt(cursor))
        await db.meta.put({ key: 'lastPulledAt', value: String(Date.now()) });
      if (!newer(data.nextCursor, cursor)) return;
      let last = '0';
      for (const change of data.changes) {
        if (!newer(change.row.serverSeq, last))
          throw apiError(409, 'Sync page is not ordered by server sequence');
        last = change.row.serverSeq;
        await this.storeChange(db, change, session.profile.id);
      }
      if (last !== data.nextCursor)
        throw apiError(409, 'Sync page does not match its cursor');
      await db.meta.bulkPut([
        { key: 'cursor', value: data.nextCursor },
        { key: 'remoteWrite', value: crypto.randomUUID() },
      ]);
    }, revision);
  }

  async pendingCount(revision?: string) {
    return (await this.scope(revision)).db.outbox.count();
  }

  observeChanges(listener: () => void): () => void {
    return this.observe(listener, true);
  }

  observeLocalWrites(listener: () => void): () => void {
    return this.observe(listener, false);
  }

  observeSession(listener: () => void): () => void {
    const subscription = liveQuery(this.getSession).subscribe({
      next: listener,
      error: (error: unknown) =>
        console.error('Local session observation failed', error),
    });
    return () => subscription.unsubscribe();
  }

  private observe(listener: () => void, includeRemote: boolean): () => void {
    const subscription = liveQuery(async () => {
      const session = await this.getSession();
      if (!session?.profile) return;
      const { meta } = this.dbFor(session.profile.id);
      await meta.get('localWrite');
      if (includeRemote) await meta.get('remoteWrite');
    }).subscribe({
      next: listener,
      error: (error: unknown) =>
        console.error('Local notes observation failed', error),
    });
    return () => subscription.unsubscribe();
  }

  // Capture the session before a network round trip; a late response from
  // a previous login must never be applied to the newly selected account.
  async bindSync() {
    const {
      session: { revision, profile },
    } = await this.scope();
    return {
      workerBinding: {
        revision,
        database: this.name,
        account: profile.id,
        api: apiTarget(),
      },
      takeBatch: (limit: number, hold?: ReadonlySet<SyncOperation['kind']>) =>
        this.takeBatch(limit, revision, hold),
      applyPush: (response: SyncPushResponse) =>
        this.applyPush(response, revision),
      getCursor: () => this.getCursor(revision),
      lastPulledAt: () => this.lastPulledAt(revision),
      applyPull: (response: SyncPullResponse) =>
        this.applyPull(response, revision),
      pendingCount: () => this.pendingCount(revision),
      pendingNote: async (id: string) => {
        const { db } = await this.scope(revision);
        return (
          (await db.outboxSummaries
            .where('[operation.kind+operation.id]')
            .equals(['note', id])
            .limit(1)
            .count()) > 0
        );
      },
      observeChanges: (listener: () => void) => this.observeChanges(listener),
    };
  }
}
