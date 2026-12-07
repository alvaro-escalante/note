import type { NoteBody, SettingsData, SmartFilter } from '@note/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

const time = (name: string) =>
  timestamp(name, { withTimezone: true, precision: 3 });
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });
export const changeSequence = pgSequence('server_change_seq');

const syncColumns = () => ({
  version: integer('version').notNull().default(1),
  updatedAt: time('updated_at').notNull().defaultNow(),
  deletedAt: time('deleted_at'),
  serverSeq: bigint('server_seq', { mode: 'bigint' })
    .notNull()
    .default(sql`0`),
});

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
});

export const sections = pgTable(
  'sections',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    position: integer('position').notNull().default(0),
    ...syncColumns(),
  },
  (t) => [index('sections_seq_idx').on(t.serverSeq)],
);

export const folders = pgTable(
  'folders',
  {
    id: uuid('id').primaryKey(),
    sectionId: uuid('section_id').references(() => sections.id),
    parentId: uuid('parent_id').references((): AnyPgColumn => folders.id),
    name: text('name').notNull(),
    position: integer('position').notNull().default(0),
    image: text('image'),
    ...syncColumns(),
  },
  (t) => [
    index('folders_seq_idx').on(t.serverSeq),
    index('folders_section_idx').on(t.sectionId),
    index('folders_parent_idx').on(t.parentId),
    check('folders_not_own_parent', sql`${t.id} <> ${t.parentId}`),
  ],
);

export const notes = pgTable(
  'notes',
  {
    id: uuid('id').primaryKey(),
    folderId: uuid('folder_id').references(() => folders.id),
    title: text('title').notNull(),
    body: jsonb('body').$type<NoteBody>().notNull(),
    bodyText: text('body_text').notNull(),
    bodyHash: text('body_hash').notNull(),
    pinned: boolean('pinned').notNull().default(false),
    // Manual order (smaller first); null until the note is dragged.
    position: integer('position'),
    createdAt: time('created_at').notNull().defaultNow(),
    editedAt: time('edited_at').notNull(),
    ...syncColumns(),
    searchVector: tsvector('search_vector')
      .notNull()
      .generatedAlwaysAs(
        sql`setweight(to_tsvector('simple'::regconfig, title), 'A') || setweight(to_tsvector('simple'::regconfig, body_text), 'B')`,
      ),
  },
  (t) => [
    index('notes_seq_idx').on(t.serverSeq),
    index('notes_folder_idx').on(t.folderId),
    index('notes_deleted_idx')
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} is not null`),
    index('notes_search_idx').using('gin', t.searchVector),
  ],
);

export const lists = pgTable(
  'lists',
  {
    id: uuid('id').primaryKey(),
    folderId: uuid('folder_id').references(() => folders.id),
    title: text('title').notNull(),
    pinned: boolean('pinned').notNull().default(false),
    position: integer('position'),
    createdAt: time('created_at').notNull().defaultNow(),
    ...syncColumns(),
  },
  (t) => [
    index('lists_seq_idx').on(t.serverSeq),
    index('lists_folder_idx').on(t.folderId),
  ],
);

export const listItems = pgTable(
  'list_items',
  {
    id: uuid('id').primaryKey(),
    listId: uuid('list_id')
      .notNull()
      .references(() => lists.id),
    text: text('text').notNull(),
    position: integer('position').notNull().default(0),
    doneAt: time('done_at'),
    createdAt: time('created_at').notNull().defaultNow(),
    ...syncColumns(),
  },
  (t) => [
    index('list_items_seq_idx').on(t.serverSeq),
    index('list_items_list_idx').on(t.listId),
  ],
);

export const tags = pgTable(
  'tags',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    ...syncColumns(),
  },
  (t) => [index('tags_seq_idx').on(t.serverSeq)],
);

export const noteTags = pgTable(
  'note_tags',
  {
    noteId: uuid('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id),
  },
  (t) => [
    primaryKey({ columns: [t.noteId, t.tagId] }),
    index('note_tags_tag_idx').on(t.tagId),
  ],
);

export const noteLinks = pgTable(
  'note_links',
  {
    fromNoteId: uuid('from_note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    toNoteId: uuid('to_note_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.fromNoteId, t.toNoteId] }),
    index('note_links_target_idx').on(t.toNoteId),
  ],
);

export const smartFolders = pgTable(
  'smart_folders',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    sectionId: uuid('section_id').references(() => sections.id),
    filter: jsonb('filter').$type<SmartFilter>().notNull(),
    ...syncColumns(),
  },
  (t) => [
    index('smart_folders_seq_idx').on(t.serverSeq),
    index('smart_folders_section_idx').on(t.sectionId),
  ],
);

export const noteRevisions = pgTable(
  'note_revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    noteId: uuid('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    body: jsonb('body').$type<NoteBody>().notNull(),
    editedAt: time('edited_at'),
    superseded: boolean('superseded').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 6 })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (t) => [
    index('note_revisions_history_idx').on(
      t.noteId,
      t.createdAt.desc(),
      t.id.desc(),
    ),
  ],
);

export const attachments = pgTable(
  'attachments',
  {
    id: uuid('id').primaryKey(),
    sha256: text('sha256').notNull(),
    originalName: text('original_name').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    mime: text('mime').notNull(),
    noteId: uuid('note_id')
      .notNull()
      .references(() => notes.id),
    createdAt: time('created_at').notNull().defaultNow(),
    ...syncColumns(),
  },
  (t) => [
    index('attachments_seq_idx').on(t.serverSeq),
    index('attachments_note_idx').on(t.noteId),
    index('attachments_sha_idx').on(t.sha256),
    check('attachments_size_nonnegative', sql`${t.size} >= 0`),
  ],
);

export const userSettings = pgTable(
  'user_settings',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    data: jsonb('data').$type<SettingsData>().notNull(),
    ...syncColumns(),
  },
  (t) => [index('user_settings_seq_idx').on(t.serverSeq)],
);

export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: time('expires_at').notNull(),
  },
  (t) => [index('sessions_expiry_idx').on(t.expiresAt)],
);

export const authTokens = pgTable(
  'auth_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tokenHash: text('token_hash').notNull().unique(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: time('created_at').notNull().defaultNow(),
    expiresAt: time('expires_at').notNull(),
  },
  (t) => [index('auth_tokens_expiry_idx').on(t.expiresAt)],
);

export const purgedNotes = pgTable(
  'purged_notes',
  {
    id: uuid('id').primaryKey(),
    serverSeq: bigint('server_seq', { mode: 'bigint' })
      .notNull()
      .default(sql`nextval('server_change_seq')`),
  },
  (t) => [index('purged_notes_seq_idx').on(t.serverSeq)],
);

export const syncOperations = pgTable(
  'sync_operations',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    opId: uuid('op_id').notNull(),
    digest: text('digest').notNull(),
    applied: boolean('applied').notNull(),
    message: text('message'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.opId] })],
);
