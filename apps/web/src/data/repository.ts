import * as shared from '@note/shared';
import { z } from 'zod';

const sync = z.object({
  id: shared.id,
  version: z.number().int(),
  serverSeq: z.string(),
  updatedAt: shared.instant,
  deletedAt: shared.instant.nullable(),
});
const named = sync.extend({ name: z.string() });
const section = named.extend({ position: z.number() });
const flatFolder = section.extend({
  sectionId: shared.id.nullable(),
  parentId: shared.id.nullable(),
  image: z.string().nullable().optional(),
});
export type Folder = z.output<typeof flatFolder> & { children: Folder[] };
const folder: z.ZodType<Folder> = flatFolder.extend({
  get children() {
    return z.array(folder);
  },
});
const smart = named.extend({
  sectionId: shared.id.nullable(),
  filter: shared.smartFilter,
});
const summary = sync.extend({
  folderId: shared.id.nullable(),
  title: z.string(),
  bodyHash: z.string(),
  pinned: z.boolean(),
  /** Manual order; null or missing until the note is dragged. */
  position: z.number().nullable().optional(),
  createdAt: shared.instant,
  editedAt: shared.instant,
  tagIds: z.array(shared.id),
  preview: z.string(),
  // Derived on this device from the body; the server never sends it.
  thumbnail: z
    .object({
      id: z.string(),
      mime: z.string(),
      size: z.number(),
      name: z.string(),
    })
    .optional(),
  // Derived on this device: the body is encrypted (lock/crypto.ts).
  locked: z.literal(true).optional(),
});
const note = summary.extend({ body: shared.noteBody, bodyText: z.string() });
const hit = summary.extend({ snippet: z.string(), rank: z.number() });
const user = z.object({ id: shared.id, email: z.email() });
const settings = z.object({
  userId: shared.id,
  data: shared.settingsUpdate.shape.data,
  version: z.number().int(),
});

type Synced = z.output<typeof sync>;
export type List = Synced & {
  folderId: string | null;
  title: string;
  pinned: boolean;
  /** Manual order; null or missing until the list is dragged. */
  position?: number | null;
  createdAt: string;
};
export type ListItem = Synced & {
  listId: string;
  text: string;
  position: number;
  doneAt: string | null;
  createdAt: string;
};
/** A list row in the folder column: the list plus its item counts. */
export type ListSummary = List & { total: number; done: number };
export type Section = z.output<typeof section>;
export type Tag = z.output<typeof named>;
export type SmartFolder = z.output<typeof smart>;
export type NoteSummary = z.output<typeof summary>;
export type Note = z.output<typeof note>;
export type SearchHit = z.output<typeof hit>;
export type NoteSort = shared.NoteList['sort'];
/** One step of a bulk change to selected notes. */
export type BulkNoteOperation =
  | { id: string; action: 'delete' | 'restore' | 'purge' }
  | { id: string; action: 'move'; folderId: string | null }
  | { id: string; action: 'pin'; pinned: boolean }
  | { id: string; action: 'position'; position: number | null };
export type NoteFilters = Partial<Omit<shared.NoteList, 'limit' | 'offset'>>;

export interface NotesRepository {
  me(): Promise<z.output<typeof user>>;
  login(input: z.input<typeof shared.login>): Promise<z.output<typeof user>>;
  logout(): Promise<void>;
  sections(): Promise<Section[]>;
  createSection(input: z.input<typeof shared.sectionCreate>): Promise<Section>;
  renameSection(id: string, name: string): Promise<Section>;
  reorderSection(id: string, position: number): Promise<Section>;
  deleteSection(id: string): Promise<void>;
  folders(): Promise<Folder[]>;
  createFolder(input: z.input<typeof shared.folderCreate>): Promise<void>;
  renameFolder(id: string, name: string): Promise<void>;
  reorderFolder(id: string, position: number): Promise<void>;
  moveFolder(
    id: string,
    input: z.input<typeof shared.folderPlacement>,
  ): Promise<void>;
  setFolderImage(id: string, image: string | null): Promise<void>;
  deleteFolder(id: string): Promise<void>;
  notes(filters?: NoteFilters): Promise<NoteSummary[]>;
  note(id: string): Promise<Note>;
  createNote(input: z.input<typeof shared.noteCreate>): Promise<Note>;
  updateNote(
    id: string,
    input: z.input<typeof shared.noteUpdate>,
    options?: { immediate?: boolean },
  ): Promise<Note>;
  deleteNote(id: string): Promise<void>;
  restoreNote(id: string): Promise<Note>;
  /** Delete Immediately, from Recently Deleted only. */
  purgeNote(id: string): Promise<void>;
  /** Several note changes saved together, when the store supports it. */
  bulkNotes?(operations: BulkNoteOperation[]): Promise<void>;
  backlinks(id: string): Promise<NoteSummary[]>;
  tags(): Promise<Tag[]>;
  createTag(input: z.input<typeof shared.tagCreate>): Promise<Tag>;
  renameTag(id: string, name: string): Promise<Tag>;
  /** Deletes the tag and takes it off every note. */
  deleteTag(id: string): Promise<void>;
  tagNote(id: string, tagId: string, attached: boolean): Promise<void>;
  smartFolders(): Promise<SmartFolder[]>;
  createSmartFolder(
    input: z.input<typeof shared.smartFolderCreate>,
  ): Promise<SmartFolder>;
  updateSmartFolder(
    id: string,
    input: z.input<typeof shared.smartFolderUpdate>,
  ): Promise<SmartFolder>;
  deleteSmartFolder(id: string): Promise<void>;
  smartNotes(id: string): Promise<NoteSummary[]>;
  search(q: string, offset?: number): Promise<SearchHit[]>;
  settings(): Promise<z.output<typeof settings>>;
  updateSettings(data: shared.SettingsData): Promise<z.output<typeof settings>>;
  // Lists live only in the local-first store; they reach the server by sync.
  /** A folder's lists, the unfiled ones (null), or every list (undefined). */
  lists?(folderId?: string | null): Promise<ListSummary[]>;
  /** Lists in Recently Deleted. */
  deletedLists?(): Promise<ListSummary[]>;
  list?(id: string): Promise<{ list: List; items: ListItem[] }>;
  createList?(input: { id: string } & shared.ListCreate): Promise<List>;
  updateList?(id: string, input: shared.ListUpdate): Promise<List>;
  deleteList?(id: string): Promise<void>;
  restoreList?(id: string): Promise<void>;
  purgeList?(id: string): Promise<void>;
  createListItem?(
    input: { id: string } & shared.ListItemCreate,
  ): Promise<ListItem>;
  updateListItem?(id: string, input: shared.ListItemUpdate): Promise<ListItem>;
  deleteListItem?(id: string): Promise<void>;
}

export type ApiError = Error & { status: number };

const apiErrors = new WeakSet<Error>();

export const apiError = (status: number, message: string): ApiError => {
  const error = Object.assign(new Error(message), { status });
  apiErrors.add(error);
  return error;
};

export const isApiError = (value: unknown): value is ApiError =>
  value instanceof Error && apiErrors.has(value);

const failure = z.object({ message: z.string() });
const pathId = (id: string) => shared.id.parse(id);
const query = (input: Record<string, unknown>) =>
  new URLSearchParams(
    Object.entries(input).flatMap(([key, value]) =>
      value === undefined ? [] : [[key, String(value)]],
    ),
  ).toString();

export class ApiRepository implements NotesRepository {
  constructor(
    private transport: typeof fetch = globalThis.fetch.bind(globalThis),
  ) {}

  private async request<T>(
    path: string,
    schema: z.ZodType<T>,
    method = 'GET',
    body?: unknown,
  ): Promise<T> {
    const response = await this.transport(path, {
      method,
      credentials: 'include',
      headers:
        body === undefined
          ? { Accept: 'application/json' }
          : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const payload = failure.safeParse(
        await response.json().catch(() => undefined),
      );
      throw apiError(
        response.status,
        payload.success
          ? payload.data.message
          : `Request failed (${response.status})`,
      );
    }
    return schema.parse(
      response.status === 204 ? undefined : await response.json(),
    );
  }

  private async all<T>(
    path: string,
    schema: z.ZodType<T>,
    filters: Record<string, unknown> = {},
  ) {
    const rows: T[] = [];
    for (let offset = 0; ; offset += 100) {
      const batch = await this.request(
        `${path}?${query({ ...filters, limit: 100, offset })}`,
        z.array(schema),
      );
      rows.push(...batch);
      if (batch.length < 100) return rows;
    }
  }

  me = () => this.request('/me', user);
  login = (input: z.input<typeof shared.login>) =>
    this.request('/auth/login', user, 'POST', shared.login.parse(input));
  logout = () => this.request('/auth/logout', z.void(), 'POST');
  sections = () => this.request('/sections', z.array(section));
  createSection = (input: z.input<typeof shared.sectionCreate>) =>
    this.request(
      '/sections',
      section,
      'POST',
      shared.sectionCreate.parse(input),
    );
  renameSection = (id: string, name: string) =>
    this.request(
      `/sections/${pathId(id)}`,
      section,
      'PATCH',
      shared.rename.parse({ name }),
    );
  reorderSection = (id: string, position: number) =>
    this.request(
      `/sections/${pathId(id)}/reorder`,
      section,
      'PATCH',
      shared.reorder.parse({ position }),
    );
  deleteSection = (id: string) =>
    this.request(`/sections/${pathId(id)}`, z.void(), 'DELETE');
  folders = () => this.request('/folders', z.array(folder));
  createFolder = async (input: z.input<typeof shared.folderCreate>) => {
    await this.request(
      '/folders',
      flatFolder,
      'POST',
      shared.folderCreate.parse(input),
    );
  };
  renameFolder = async (id: string, name: string) => {
    await this.request(
      `/folders/${pathId(id)}`,
      flatFolder,
      'PATCH',
      shared.rename.parse({ name }),
    );
  };
  reorderFolder = async (id: string, position: number) => {
    await this.request(
      `/folders/${pathId(id)}/reorder`,
      flatFolder,
      'PATCH',
      shared.reorder.parse({ position }),
    );
  };
  moveFolder = async (
    id: string,
    input: z.input<typeof shared.folderPlacement>,
  ) => {
    await this.request(
      `/folders/${pathId(id)}/move`,
      flatFolder,
      'PATCH',
      shared.folderPlacement.parse(input),
    );
  };
  setFolderImage = async (id: string, image: string | null) => {
    await this.request(
      `/folders/${pathId(id)}/image`,
      flatFolder,
      'PATCH',
      shared.folderImage.parse({ image }),
    );
  };
  deleteFolder = (id: string) =>
    this.request(`/folders/${pathId(id)}`, z.void(), 'DELETE');
  notes = (filters?: NoteFilters) => this.all('/notes', summary, filters);
  note = (id: string) => this.request(`/notes/${pathId(id)}`, note);
  createNote = (input: z.input<typeof shared.noteCreate>) =>
    this.request('/notes', note, 'POST', shared.noteCreate.parse(input));
  updateNote = (id: string, input: z.input<typeof shared.noteUpdate>) =>
    this.request(
      `/notes/${pathId(id)}`,
      note,
      'PATCH',
      shared.noteUpdate.parse(input),
    );
  deleteNote = (id: string) =>
    this.request(`/notes/${pathId(id)}`, z.void(), 'DELETE');
  restoreNote = (id: string) =>
    this.request(`/notes/${pathId(id)}/restore`, note, 'POST');
  purgeNote = (id: string) =>
    this.request(`/notes/${pathId(id)}/purge`, z.void(), 'POST');
  backlinks = (id: string) =>
    this.all(`/notes/${pathId(id)}/backlinks`, summary);
  tags = () => this.request('/tags', z.array(named));
  createTag = (input: z.input<typeof shared.tagCreate>) =>
    this.request('/tags', named, 'POST', shared.tagCreate.parse(input));
  renameTag = (id: string, name: string) =>
    this.request(
      `/tags/${pathId(id)}`,
      named,
      'PATCH',
      shared.rename.parse({ name }),
    );
  deleteTag = (id: string) =>
    this.request(`/tags/${pathId(id)}`, z.void(), 'DELETE');
  tagNote = (id: string, tagId: string, attached: boolean) =>
    this.request(
      `/notes/${pathId(id)}/tags/${pathId(tagId)}`,
      z.void(),
      attached ? 'PUT' : 'DELETE',
    );
  smartFolders = () => this.request('/smart-folders', z.array(smart));
  createSmartFolder = (input: z.input<typeof shared.smartFolderCreate>) =>
    this.request(
      '/smart-folders',
      smart,
      'POST',
      shared.smartFolderCreate.parse(input),
    );
  updateSmartFolder = (
    id: string,
    input: z.input<typeof shared.smartFolderUpdate>,
  ) =>
    this.request(
      `/smart-folders/${pathId(id)}`,
      smart,
      'PATCH',
      shared.smartFolderUpdate.parse(input),
    );
  deleteSmartFolder = (id: string) =>
    this.request(`/smart-folders/${pathId(id)}`, z.void(), 'DELETE');
  smartNotes = (id: string) =>
    this.all(`/smart-folders/${pathId(id)}/notes`, summary);
  search = (q: string, offset = 0) =>
    this.request(
      `/search?${query(shared.searchQuery.parse({ q, offset, limit: 50 }))}`,
      z.array(hit),
    );
  settings = () => this.request('/settings', settings);
  updateSettings = (data: shared.SettingsData) =>
    this.request(
      '/settings',
      settings,
      'PUT',
      shared.settingsUpdate.parse({ data }),
    );
}
