import { z } from 'zod';
import {
  folderCreate,
  folderImage,
  folderPlacement,
  id,
  instant,
  noteBody,
  noteCreate,
  noteUpdate,
  rename,
  reorder,
  sectionCreate,
  settingsUpdate,
  smartFilter,
  smartFolderCreate,
  smartFolderUpdate,
  tagCreate,
} from './rest.js';
import {
  listCreate,
  listItemCreate,
  listItemUpdate,
  listUpdate,
} from './lists.js';

const operation = z.strictObject({ opId: id, id });
const section = operation.extend({ kind: z.literal('section') });
const folder = operation.extend({ kind: z.literal('folder') });
const note = operation.extend({ kind: z.literal('note') });
const tag = operation.extend({ kind: z.literal('tag') });
const smartFolder = operation.extend({ kind: z.literal('smartFolder') });
const settings = operation.extend({ kind: z.literal('settings') });
const list = operation.extend({ kind: z.literal('list') });
const listItem = operation.extend({ kind: z.literal('listItem') });

export const syncOperation = z.discriminatedUnion('kind', [
  z.discriminatedUnion('action', [
    section.extend({
      action: z.literal('create'),
      input: sectionCreate.omit({ id: true }),
    }),
    section.extend({ action: z.literal('rename'), input: rename }),
    section.extend({ action: z.literal('reorder'), input: reorder }),
    section.extend({ action: z.literal('delete') }),
  ]),
  z.discriminatedUnion('action', [
    folder.extend({
      action: z.literal('create'),
      input: folderCreate.omit({ id: true }),
    }),
    folder.extend({ action: z.literal('rename'), input: rename }),
    folder.extend({ action: z.literal('reorder'), input: reorder }),
    folder.extend({ action: z.literal('move'), input: folderPlacement }),
    folder.extend({ action: z.literal('image'), input: folderImage }),
    folder.extend({ action: z.literal('delete') }),
  ]),
  z.discriminatedUnion('action', [
    note.extend({
      action: z.literal('create'),
      input: noteCreate.omit({ id: true }),
    }),
    note.extend({ action: z.literal('update'), input: noteUpdate }),
    note.extend({
      action: z.literal('move'),
      input: z.strictObject({ folderId: id.nullable() }),
    }),
    note.extend({ action: z.literal('delete') }),
    note.extend({ action: z.literal('restore') }),
    // Delete Immediately: only for a note already in Recently Deleted.
    note.extend({ action: z.literal('purge') }),
    note.extend({
      action: z.literal('tag'),
      input: z.strictObject({ tagId: id, attached: z.boolean() }),
    }),
  ]),
  z.discriminatedUnion('action', [
    tag.extend({
      action: z.literal('create'),
      input: tagCreate.omit({ id: true }),
    }),
    tag.extend({ action: z.literal('rename'), input: rename }),
    tag.extend({ action: z.literal('delete') }),
  ]),
  z.discriminatedUnion('action', [
    smartFolder.extend({
      action: z.literal('create'),
      input: smartFolderCreate.omit({ id: true }),
    }),
    smartFolder.extend({
      action: z.literal('update'),
      input: smartFolderUpdate,
    }),
    smartFolder.extend({ action: z.literal('delete') }),
  ]),
  settings.extend({ action: z.literal('update'), input: settingsUpdate }),
  z.discriminatedUnion('action', [
    list.extend({ action: z.literal('create'), input: listCreate }),
    list.extend({ action: z.literal('update'), input: listUpdate }),
    list.extend({ action: z.literal('delete') }),
    list.extend({ action: z.literal('restore') }),
    // Delete Immediately: only for a list already in Recently Deleted.
    list.extend({ action: z.literal('purge') }),
  ]),
  z.discriminatedUnion('action', [
    listItem.extend({ action: z.literal('create'), input: listItemCreate }),
    listItem.extend({ action: z.literal('update'), input: listItemUpdate }),
    listItem.extend({ action: z.literal('delete') }),
  ]),
]);
export type SyncOperation = z.infer<typeof syncOperation>;

export const syncCursor = z
  .string()
  .regex(/^(0|[1-9]\d{0,18})$/)
  .refine((value) => value.length < 19 || value <= '9223372036854775807');
export const syncPullQuery = z.strictObject({
  since: syncCursor.default('0'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const syncBatchLimit = 100;
export const syncPushRequest = z.strictObject({
  operations: z.array(syncOperation).max(syncBatchLimit),
});

const versioned = z.strictObject({
  version: z.int().nonnegative(),
  serverSeq: syncCursor,
  updatedAt: instant,
  deletedAt: instant.nullable(),
});
const named = versioned.extend({ id, name: z.string() });
const sectionRow = named.extend({ position: reorder.shape.position });
const folderRow = sectionRow.extend({
  sectionId: id.nullable(),
  parentId: id.nullable(),
  image: z.string().nullable().optional(),
});
const noteRow = versioned.extend({
  id,
  folderId: id.nullable(),
  title: z.string(),
  preview: z.string(),
  bodyHash: z.string(),
  pinned: z.boolean(),
  // Optional so a client still reads a server from before manual order.
  position: z.int().nullable().optional(),
  createdAt: instant,
  editedAt: instant,
  tagIds: z.array(id),
  body: noteBody,
  bodyText: z.string(),
});
const smartFolderRow = named.extend({
  sectionId: id.nullable(),
  filter: smartFilter,
});
const settingsRow = versioned.extend({
  userId: id,
  data: settingsUpdate.shape.data,
});
const attachmentRow = versioned.extend({
  id,
  noteId: id,
  sha256: z.string(),
  originalName: z.string(),
  size: z.int().nonnegative(),
  mime: z.string(),
  createdAt: instant,
});
const listRow = versioned.extend({
  id,
  folderId: id.nullable(),
  title: z.string(),
  pinned: z.boolean(),
  position: z.int().nullable().optional(),
  createdAt: instant,
});
const listItemRow = versioned.extend({
  id,
  listId: id,
  text: z.string(),
  position: z.int(),
  doneAt: instant.nullable(),
  createdAt: instant,
});
export const syncChange = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('section'), row: sectionRow }),
  z.strictObject({ kind: z.literal('folder'), row: folderRow }),
  z.strictObject({ kind: z.literal('note'), row: noteRow }),
  z.strictObject({ kind: z.literal('tag'), row: named }),
  z.strictObject({ kind: z.literal('smartFolder'), row: smartFolderRow }),
  z.strictObject({ kind: z.literal('settings'), row: settingsRow }),
  z.strictObject({ kind: z.literal('attachment'), row: attachmentRow }),
  z.strictObject({ kind: z.literal('list'), row: listRow }),
  z.strictObject({ kind: z.literal('listItem'), row: listItemRow }),
  z.strictObject({
    kind: z.literal('purgedNote'),
    row: z.strictObject({ id, serverSeq: syncCursor }),
  }),
]);
export type SyncChange = z.infer<typeof syncChange>;
export const syncPullResponse = z.strictObject({
  changes: z.array(syncChange),
  nextCursor: syncCursor,
  hasMore: z.boolean(),
  remaining: z.number().int().nonnegative().optional(),
});
export type SyncPullResponse = z.infer<typeof syncPullResponse>;

export const syncPushResult = z.strictObject({
  opId: id,
  status: z.enum(['applied', 'rejected']),
  current: syncChange.optional(),
  message: z.string().optional(),
});
export type SyncPushResult = z.infer<typeof syncPushResult>;
export const syncPushResponse = z.strictObject({
  results: z.array(syncPushResult),
});
export type SyncPushResponse = z.infer<typeof syncPushResponse>;
