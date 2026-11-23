import Dexie, { type Table } from 'dexie';
import type { SyncChange, SyncOperation } from '@notex/shared';
import type { deriveContent } from './localContent.js';
import type {
  CachedAttachmentImage,
  PendingAttachment,
} from '../attachments/storage.js';

type EntityChange = Exclude<SyncChange, { kind: 'attachment' }>;
type AttachmentRow = Extract<SyncChange, { kind: 'attachment' }>['row'];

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

export class LocalDatabase extends Dexie {
  entities!: Table<LocalEntity, string>;
  outbox!: Table<OutboxEntry, number>;
  meta!: Table<{ key: string; value: string }, string>;
  attachments!: Table<AttachmentRow, string>;
  pendingAttachments!: Table<PendingAttachment, string>;
  attachmentImages!: Table<CachedAttachmentImage, string>;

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
