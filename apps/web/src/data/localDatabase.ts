import Dexie, { type Table } from 'dexie';
import type { SyncChange, SyncOperation } from '@note/shared';
import { deriveContent, type NoteThumbnail } from './localContent.js';
import type {
  CachedAttachmentImage,
  PendingAttachment,
} from '../features/attachments/storage.js';

type EntityChange = Exclude<SyncChange, { kind: 'attachment' }>;
type AttachmentRow = Extract<SyncChange, { kind: 'attachment' }>['row'];
type NoteRow = Extract<SyncChange, { kind: 'note' }>['row'];
export type StoredNoteSummary = Omit<NoteRow, 'body' | 'bodyText'> & {
  thumbnail?: NoteThumbnail;
  locked?: true;
};
type StoredNoteBody = Pick<NoteRow, 'id' | 'body'>;
type StoredNoteSearch = Pick<NoteRow, 'id' | 'bodyText'> & { links: string[] };

export const splitNote = ({
  body,
  bodyText,
  ...row
}: NoteRow & { thumbnail?: NoteThumbnail }) => {
  const { links, thumbnail, locked } = deriveContent(body);
  const summary: StoredNoteSummary = { ...row };
  if (thumbnail) summary.thumbnail = thumbnail;
  else delete summary.thumbnail;
  // The server's preview of a locked note is its title: show none instead.
  if (locked) Object.assign(summary, { locked, preview: '' });
  else delete summary.locked;
  return {
    summary,
    body: { id: summary.id, body },
    search: { id: summary.id, bodyText: locked ? row.title : bodyText, links },
  };
};

export type LocalEntity = { key: string; change: EntityChange };
export type OutboxEntry = {
  order?: number;
  operation: SyncOperation;
  opId: string;
  sealed: boolean;
  at: string;
  bodyHash?: string;
  content?: ReturnType<typeof deriveContent>;
};

export const summarizeOutbox = (
  entry: OutboxEntry,
  order: number,
): OutboxEntry & { order: number } => {
  const { operation } = entry;
  if (
    operation.kind !== 'note' ||
    (operation.action !== 'create' && operation.action !== 'update') ||
    !operation.input.body
  )
    return { ...entry, order };
  const content = entry.content ?? deriveContent(operation.input.body);
  const body = { type: 'doc' as const };
  const lightweight: SyncOperation =
    operation.action === 'create'
      ? { ...operation, input: { ...operation.input, body } }
      : { ...operation, input: { ...operation.input, body } };
  return {
    ...entry,
    order,
    operation: lightweight,
    content: { ...content, bodyText: '' },
  };
};

export class LocalDatabase extends Dexie {
  entities!: Table<LocalEntity, string>;
  outbox!: Table<OutboxEntry, number>;
  outboxSummaries!: Table<OutboxEntry & { order: number }, number>;
  meta!: Table<{ key: string; value: string }, string>;
  attachments!: Table<AttachmentRow, string>;
  pendingAttachments!: Table<PendingAttachment, string>;
  attachmentImages!: Table<CachedAttachmentImage, string>;
  noteSummaries!: Table<StoredNoteSummary, string>;
  noteBodies!: Table<StoredNoteBody, string>;
  noteSearch!: Table<StoredNoteSearch, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      entities: 'key',
      outbox: '++order,&opId',
      meta: 'key',
      attachments: 'id,noteId',
      pendingAttachments: 'id,noteId,state',
      attachmentImages: 'id,noteId,accessedAt',
    });
    this.version(2)
      .stores({ noteSummaries: 'id', noteBodies: 'id', noteSearch: 'id' })
      .upgrade(async (tx) => {
        const entities = tx.table<LocalEntity, string>('entities');
        const notes = entities.where('key').startsWith('note:');
        for (let offset = 0; ; offset += 50) {
          const batch = await notes.clone().offset(offset).limit(50).toArray();
          if (!batch.length) break;
          const rows = batch.flatMap(({ change }) =>
            change.kind === 'note' ? [splitNote(change.row)] : [],
          );
          await tx
            .table('noteSummaries')
            .bulkPut(rows.map((row) => row.summary));
          await tx.table('noteBodies').bulkPut(rows.map((row) => row.body));
          await tx.table('noteSearch').bulkPut(rows.map((row) => row.search));
        }
        await notes.delete();
      });
    this.version(3)
      .stores({ outboxSummaries: 'order,[operation.kind+operation.id]' })
      .upgrade(async (tx) => {
        const outbox = tx.table<OutboxEntry, number>('outbox');
        const summaries = tx.table('outboxSummaries');
        let order = 0;
        for (;;) {
          const entries = await outbox
            .where('order')
            .above(order)
            .limit(20)
            .toArray();
          if (!entries.length) break;
          await summaries.bulkPut(
            entries.map((entry) => summarizeOutbox(entry, entry.order!)),
          );
          order = entries.at(-1)!.order!;
        }
      });
    this.version(4).stores({ noteSearch: 'id,*links' });
    // Note list thumbnails: derive them once for notes saved before.
    this.version(5).upgrade(async (tx) => {
      const bodies = tx.table<StoredNoteBody, string>('noteBodies');
      const summaries = tx.table<StoredNoteSummary, string>('noteSummaries');
      for (let offset = 0; ; offset += 50) {
        const batch = await bodies.offset(offset).limit(50).toArray();
        if (!batch.length) break;
        for (const { id, body } of batch) {
          const { thumbnail } = deriveContent(body);
          if (thumbnail) await summaries.update(id, { thumbnail });
        }
      }
    });
  }
}

export type Profile = { id: string; email: string };
export type LocalSession = {
  key: 'active';
  revision: string;
  profile: Profile | null;
};

export class LocalSessionDatabase extends Dexie {
  sessions!: Table<LocalSession, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({ sessions: 'key' });
  }
}
