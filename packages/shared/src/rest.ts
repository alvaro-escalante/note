import { z } from 'zod';

export const id = z.uuid().transform((value) => value.toLowerCase());
export const idParams = z.strictObject({ id });
export const instant = z.iso
  .datetime({ offset: true })
  .refine(
    (value) => Number.isFinite(Date.parse(value)),
    'Expected a valid ISO timestamp',
  );
export const login = z.strictObject({
  email: z
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(1024),
});

export const rename = z.strictObject({
  name: z.string().trim().min(1).max(200),
});
export const reorder = z.strictObject({
  position: z.int().min(0).max(2147483647),
});
export const sectionCreate = rename.extend({
  id: id,
  position: reorder.shape.position.optional(),
});
export const folderPlacement = z.strictObject({
  sectionId: id.nullable().optional(),
  parentId: id.nullable(),
});
export const folderCreate = sectionCreate.extend({
  ...folderPlacement.partial().shape,
});
// A folder's cover: a small thumbnail the client resizes before saving, kept
// inline so it renders offline with the folder row.
export const folderImageMaxLength = 96_000;
export const folderImage = z.strictObject({
  image: z
    .string()
    .max(folderImageMaxLength)
    .regex(/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/)
    .nullable(),
});

export type Json = z.infer<ReturnType<typeof z.json>>;
export type TipTapMark = { type: string; attrs?: Record<string, Json> };
export type TipTapNode = {
  type: string;
  attrs?: Record<string, Json>;
  marks?: TipTapMark[];
  content?: TipTapNode[];
  text?: string;
};
const attrs = z.record(z.string(), z.json());
const mark = z.strictObject({
  type: z.string().min(1),
  attrs: attrs.optional(),
});
const node: z.ZodType<TipTapNode> = z.strictObject({
  type: z.string().min(1),
  attrs: attrs.optional(),
  marks: z.array(mark).optional(),
  text: z.string().optional(),
  get content() {
    return z.array(node).optional();
  },
});
export const noteBody = z.strictObject({
  type: z.literal('doc'),
  attrs: attrs.optional(),
  content: z.array(node).optional(),
});
export type NoteBody = z.infer<typeof noteBody>;
/**
 * A locked note's body is ciphertext on the doc's attrs (the web app's
 * lock/crypto.ts) with only the title in plain text.
 */
export const isLockedNoteBody = (body: NoteBody) =>
  !!body.attrs?.locked &&
  typeof body.attrs.locked === 'object' &&
  !Array.isArray(body.attrs.locked);
/**
 * A note's or list's place in the manual order (smaller first). Null until
 * it is dragged; unplaced rows show above placed ones, newest first.
 */
export const manualPosition = z
  .int()
  .min(-2147483648)
  .max(2147483647)
  .nullable();
export const noteCreate = z.strictObject({
  id,
  folderId: id.nullable().optional(),
  body: noteBody,
  editedAt: instant,
  pinned: z.boolean().optional(),
  position: manualPosition.optional(),
});
export const noteUpdate = noteCreate
  .omit({ id: true })
  .partial()
  // Remove Lock: the one way to replace a locked body with plain text, sent
  // after the password was checked on the device.
  .extend({ unlock: z.literal(true).optional() })
  .refine(
    (value) => !value.unlock || value.body !== undefined,
    'unlock needs a body',
  )
  .refine(
    (value) => (value.body === undefined) === (value.editedAt === undefined),
    'body and editedAt must be provided together',
  )
  .refine(
    (value) => Object.keys(value).length > 0,
    'Supply at least one change',
  );

const queryBoolean = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');
const nullableFilter = z.union([id, z.literal('null').transform(() => null)]);
export const page = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(2147483647).default(0),
});
export const noteList = page.extend({
  sectionId: nullableFilter.optional(),
  folderId: nullableFilter.optional(),
  tagId: id.optional(),
  pinned: queryBoolean.optional(),
  deleted: queryBoolean.default(false),
  sort: z.enum(['edited', 'created', 'title']).default('edited'),
});
export type NoteList = z.output<typeof noteList>;
export const tagCreate = rename.extend({ id });
export const noteTagParams = idParams.extend({ tagId: id });
export const dateRange = z
  .strictObject({ from: instant.optional(), to: instant.optional() })
  .refine(
    ({ from, to }) => !from || !to || Date.parse(from) <= Date.parse(to),
    'from must not be later than to',
  );
export const smartFilter = z.strictObject({
  tags: z.array(id).max(50).optional(),
  pinned: z.boolean().optional(),
  text: z.string().trim().min(1).max(500).optional(),
  edited: dateRange.optional(),
  created: dateRange.optional(),
});
export type SmartFilter = z.infer<typeof smartFilter>;
export const smartFolderCreate = tagCreate.extend({
  sectionId: id.nullable().optional(),
  filter: smartFilter,
});
export const smartFolderUpdate = smartFolderCreate
  .omit({ id: true })
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    'Supply at least one change',
  );
export const searchQuery = page.extend({
  q: z.string().trim().min(1).max(500),
});
export const settingsUpdate = z.strictObject({ data: attrs });
export type SettingsData = z.infer<typeof settingsUpdate>['data'];
