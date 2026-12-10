import * as shared from '@note/shared';
import type { LocalEntity, OutboxEntry, Profile } from './localDatabase.js';
import { deriveContent, readContent } from './localContent.js';
import {
  ApiError,
  type Folder,
  type List,
  type ListItem,
  type ListSummary,
  type Note,
  type NoteFilters,
  type NoteSummary,
  type Section,
  type SmartFolder,
  type Tag,
} from './repository.js';

// No image, no key: rows stay valid sync rows.
const noteContent = ({
  bodyText,
  title,
  preview,
  thumbnail,
  locked,
}: ReturnType<typeof deriveContent>) => ({
  bodyText,
  title,
  preview,
  ...(thumbnail && { thumbnail }),
  ...(locked && { locked }),
});

type FlatFolder = Omit<Folder, 'children'>;
type Settings = { userId: string; version: number; data: shared.SettingsData };
type SyncFields = Pick<
  Section,
  'id' | 'version' | 'serverSeq' | 'updatedAt' | 'deletedAt'
>;

const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
export const byPosition = (a: Section, b: Section) =>
  a.position - b.position || byId(a, b);
export const byName = (a: Tag, b: Tag) =>
  a.name.localeCompare(b.name) || byId(a, b);
export const live = <T extends { deletedAt: string | null }>(
  rows: Map<string, T>,
) => [...rows.values()].filter((row) => row.deletedAt === null);

export const requireRow = <T extends { deletedAt: string | null }>(
  rows: Map<string, T>,
  id: string,
  name: string,
  allowDeleted = false,
) => {
  const row = rows.get(id);
  if (!row || (row.deletedAt && !allowDeleted))
    throw new ApiError(404, `${name} not found`);
  return row;
};

export const summarize = (note: Note): NoteSummary => {
  const { body: _body, bodyText: _bodyText, ...summary } = note;
  void _body;
  void _bodyText;
  return summary;
};

const assign = <T>(rows: Map<string, T>, id: string, fields: Partial<T>) => {
  rows.set(id, { ...rows.get(id)!, ...fields });
};

export class LocalProjection {
  sections = new Map<string, Section>();
  folders = new Map<string, FlatFolder>();
  notes = new Map<string, Note>();
  private pendingLinks: Map<string, string[]>;
  tags = new Map<string, Tag>();
  smartFolders = new Map<string, SmartFolder>();
  lists = new Map<string, List>();
  listItems = new Map<string, ListItem>();
  purgedNotes = new Set<string>();
  settings: Settings;

  linksTo(note: Note, target: string) {
    return (
      this.pendingLinks.get(note.id)?.includes(target) ??
      readContent(note.body).links.has(target)
    );
  }

  constructor(
    profile: Profile,
    entities: LocalEntity[],
    pending: OutboxEntry[],
    indexedLinks = new Map<string, string[]>(),
  ) {
    this.pendingLinks = indexedLinks;
    this.settings = { userId: profile.id, version: 0, data: {} };
    for (const { change } of entities) {
      switch (change.kind) {
        case 'section':
          this.sections.set(change.row.id, change.row);
          break;
        case 'folder':
          this.folders.set(change.row.id, change.row);
          break;
        case 'note':
          this.notes.set(change.row.id, change.row);
          break;
        case 'tag':
          this.tags.set(change.row.id, change.row);
          break;
        case 'smartFolder':
          this.smartFolders.set(change.row.id, change.row);
          break;
        case 'settings':
          this.settings = change.row;
          break;
        case 'purgedNote':
          this.purgedNotes.add(change.row.id);
          break;
        case 'list':
          this.lists.set(change.row.id, change.row);
          break;
        case 'listItem':
          this.listItems.set(change.row.id, change.row);
          break;
      }
    }
    for (const entry of pending) {
      try {
        this.apply(entry);
      } catch (error) {
        // A remote change can invalidate a dependency. Keep the durable
        // operation so the server can settle it, but don't project it.
        if (!(error instanceof ApiError)) throw error;
      }
    }
  }

  private section(id: string | null) {
    if (id !== null) requireRow(this.sections, id, 'Section');
    return id;
  }

  private placement(parentId: string | null, sectionId?: string | null) {
    if (parentId === null)
      return { parentId, sectionId: this.section(sectionId ?? null) };
    const parent = requireRow(this.folders, parentId, 'Folder');
    if (sectionId !== undefined && sectionId !== parent.sectionId)
      throw new ApiError(400, 'Parent is in a different section');
    return { parentId, sectionId: parent.sectionId };
  }

  apply({ operation, at, bodyHash, content }: OutboxEntry) {
    const { id, kind, action } = operation;
    const stamp: SyncFields = {
      id,
      updatedAt: at,
      deletedAt: null,
      version: 0,
      serverSeq: '0',
    };
    const touch = { updatedAt: at };
    const remove = { ...touch, deletedAt: at };
    switch (kind) {
      case 'section':
        if (action === 'create') {
          if (this.sections.has(id)) return;
          const value = operation.input;
          this.sections.set(id, {
            ...stamp,
            name: value.name,
            position: value.position ?? 0,
          });
          return;
        }
        requireRow(this.sections, id, 'Section');
        if (action === 'rename')
          assign(this.sections, id, { ...touch, ...operation.input });
        if (action === 'reorder')
          assign(this.sections, id, { ...touch, ...operation.input });
        if (action === 'delete') {
          assign(this.sections, id, remove);
          for (const folder of this.folders.values())
            if (folder.sectionId === id)
              assign(this.folders, folder.id, { ...touch, sectionId: null });
          for (const smart of this.smartFolders.values())
            if (smart.sectionId === id)
              assign(this.smartFolders, smart.id, {
                ...touch,
                sectionId: null,
              });
        }
        return;
      case 'folder': {
        if (action === 'create') {
          if (this.folders.has(id)) return;
          const value = operation.input;
          this.folders.set(id, {
            ...stamp,
            name: value.name,
            position: value.position ?? 0,
            ...this.placement(value.parentId ?? null, value.sectionId),
          });
          return;
        }
        const row = requireRow(this.folders, id, 'Folder');
        if (action === 'rename')
          assign(this.folders, id, { ...touch, ...operation.input });
        if (action === 'reorder')
          assign(this.folders, id, { ...touch, ...operation.input });
        if (action === 'image')
          assign(this.folders, id, { ...touch, ...operation.input });
        if (action === 'move') {
          const value = operation.input;
          const target = this.placement(value.parentId, value.sectionId);
          const subtree = new Set([id]);
          const children = new Map<string, string[]>();
          for (const folder of live(this.folders)) {
            if (!folder.parentId) continue;
            const siblings = children.get(folder.parentId) ?? [];
            siblings.push(folder.id);
            children.set(folder.parentId, siblings);
          }
          for (const ancestor of subtree)
            for (const child of children.get(ancestor) ?? [])
              subtree.add(child);
          if (target.parentId && subtree.has(target.parentId))
            throw new ApiError(
              400,
              'Cannot move a folder into its own subtree',
            );
          assign(this.folders, id, { ...touch, ...target });
          subtree.delete(id);
          if (target.sectionId !== row.sectionId)
            for (const child of subtree)
              assign(this.folders, child, {
                ...touch,
                sectionId: target.sectionId,
              });
        }
        if (action === 'delete') {
          assign(this.folders, id, remove);
          for (const child of live(this.folders))
            if (child.parentId === id)
              assign(this.folders, child.id, {
                ...touch,
                parentId: row.parentId,
              });
          for (const note of this.notes.values())
            if (note.folderId === id)
              assign(this.notes, note.id, { ...touch, folderId: row.parentId });
          for (const list of this.lists.values())
            if (list.folderId === id)
              assign(this.lists, list.id, { ...touch, folderId: row.parentId });
        }
        return;
      }
      case 'note': {
        if (action === 'create') {
          if (this.notes.has(id) || this.purgedNotes.has(id)) return;
          const value = operation.input;
          if (value.folderId)
            requireRow(this.folders, value.folderId, 'Folder');
          const derived = content ?? deriveContent(value.body);
          this.pendingLinks.set(id, derived.links);
          this.notes.set(id, {
            ...stamp,
            ...noteContent(derived),
            body: value.body,
            bodyHash: bodyHash!,
            folderId: value.folderId ?? null,
            pinned: value.pinned ?? false,
            position: value.position ?? null,
            tagIds: [],
            createdAt: at,
            editedAt: new Date(
              Math.min(Date.parse(at), Date.parse(value.editedAt)),
            ).toISOString(),
          });
          return;
        }
        const row = requireRow(
          this.notes,
          id,
          'Note',
          action === 'restore' || action === 'delete' || action === 'purge',
        );
        if (action === 'purge') {
          if (!row.deletedAt)
            throw new ApiError(
              409,
              'Only a deleted note can be deleted for good',
            );
          this.notes.delete(id);
          this.purgedNotes.add(id);
          return;
        }
        if (action === 'restore')
          assign(this.notes, id, { ...touch, deletedAt: null });
        if (action === 'delete') assign(this.notes, id, remove);
        if (action === 'update' || action === 'move') {
          const value: Extract<
            shared.SyncOperation,
            { kind: 'note'; action: 'update' }
          >['input'] = operation.input;
          if (value.folderId)
            requireRow(this.folders, value.folderId, 'Folder');
          const changes: Partial<Note> = { ...touch };
          if (value.folderId !== undefined) changes.folderId = value.folderId;
          if (value.pinned !== undefined) changes.pinned = value.pinned;
          if (value.position !== undefined) changes.position = value.position;
          let dropThumbnail = false;
          let dropLocked = false;
          if (value.body && bodyHash !== row.bodyHash) {
            // An edit puts the note back on top in manual order (as on the
            // server): it loses its dragged place unless this sets one.
            if (value.position === undefined) changes.position = null;
            const derived = content ?? deriveContent(value.body);
            dropThumbnail = !derived.thumbnail;
            dropLocked = !derived.locked;
            this.pendingLinks.set(id, derived.links);
            Object.assign(changes, noteContent(derived), {
              body: value.body,
              bodyHash,
              editedAt: new Date(
                Math.min(Date.parse(at), Date.parse(value.editedAt!)),
              ).toISOString(),
            });
          }
          assign(this.notes, id, changes);
          if (dropThumbnail) delete this.notes.get(id)!.thumbnail;
          if (dropLocked) delete this.notes.get(id)!.locked;
        }
        if (action === 'tag') {
          const { tagId, attached } = operation.input;
          requireRow(this.tags, tagId, 'Tag');
          const tags = new Set(row.tagIds);
          if (attached) tags.add(tagId);
          else tags.delete(tagId);
          assign(this.notes, id, { ...touch, tagIds: [...tags].sort() });
        }
        return;
      }
      case 'tag':
        if (action === 'create') {
          if (this.tags.has(id)) return;
          const { name } = operation.input;
          this.tags.set(id, { ...stamp, name });
          return;
        }
        requireRow(this.tags, id, 'Tag');
        if (action === 'rename')
          assign(this.tags, id, { ...touch, ...operation.input });
        if (action === 'delete') {
          assign(this.tags, id, remove);
          for (const note of this.notes.values())
            if (note.tagIds.includes(id))
              assign(this.notes, note.id, {
                ...touch,
                tagIds: note.tagIds.filter((tagId) => tagId !== id),
              });
        }
        return;
      case 'smartFolder':
        if (action === 'create') {
          if (this.smartFolders.has(id)) return;
          const { name, sectionId, filter } = operation.input;
          this.smartFolders.set(id, {
            ...stamp,
            name,
            sectionId: this.section(sectionId ?? null),
            filter,
          });
          return;
        }
        requireRow(this.smartFolders, id, 'Smart folder');
        if (action === 'update') {
          const value = operation.input;
          if (value.sectionId !== undefined) this.section(value.sectionId);
          assign(this.smartFolders, id, { ...touch, ...value });
        }
        if (action === 'delete') assign(this.smartFolders, id, remove);
        return;
      case 'settings':
        this.settings = { ...this.settings, ...operation.input };
        return;
      case 'list': {
        if (action === 'create') {
          if (this.lists.has(id) || this.purgedNotes.has(id)) return;
          const value = operation.input;
          if (value.folderId)
            requireRow(this.folders, value.folderId, 'Folder');
          this.lists.set(id, {
            ...stamp,
            folderId: value.folderId,
            title: value.title,
            pinned: value.pinned ?? false,
            position: value.position ?? null,
            createdAt: at,
          });
          return;
        }
        const list = requireRow(
          this.lists,
          id,
          'List',
          action === 'restore' || action === 'purge',
        );
        if (action === 'purge') {
          if (!list.deletedAt)
            throw new ApiError(
              409,
              'Only a deleted list can be deleted for good',
            );
          this.lists.delete(id);
          for (const item of [...this.listItems.values()])
            if (item.listId === id) this.listItems.delete(item.id);
          this.purgedNotes.add(id);
          return;
        }
        if (action === 'update') {
          const value = operation.input;
          if (value.folderId)
            requireRow(this.folders, value.folderId, 'Folder');
          assign(this.lists, id, { ...touch, ...value });
        }
        if (action === 'delete') assign(this.lists, id, remove);
        if (action === 'restore')
          assign(this.lists, id, { ...touch, deletedAt: null });
        return;
      }
      case 'listItem': {
        if (action === 'create') {
          if (this.listItems.has(id)) return;
          const value = operation.input;
          requireRow(this.lists, value.listId, 'List');
          this.listItems.set(id, {
            ...stamp,
            listId: value.listId,
            text: value.text,
            position: value.position,
            doneAt: value.doneAt ?? null,
            createdAt: at,
          });
          return;
        }
        requireRow(this.listItems, id, 'List item');
        if (action === 'update')
          assign(this.listItems, id, { ...touch, ...operation.input });
        if (action === 'delete') assign(this.listItems, id, remove);
        return;
      }
    }
  }

  /** Open items, then ticked ones; each part in its own dragged order. */
  itemsOf(listId: string) {
    return live(this.listItems)
      .filter((item) => item.listId === listId)
      .sort(
        (a, b) =>
          Number(a.doneAt !== null) - Number(b.doneAt !== null) ||
          a.position - b.position ||
          byId(a, b),
      );
  }

  listsIn(folderId: string | null, deleted = false): ListSummary[] {
    const counts = new Map<
      string,
      { total: number; done: number; touched: number }
    >();
    for (const item of live(this.listItems)) {
      const count = counts.get(item.listId) ?? {
        total: 0,
        done: 0,
        touched: 0,
      };
      count.total += 1;
      if (item.doneAt !== null) count.done += 1;
      count.touched = Math.max(count.touched, Date.parse(item.updatedAt));
      counts.set(item.listId, count);
    }
    // Most recently used first: a ticked item counts as using the list.
    const touched = (list: List) =>
      Math.max(Date.parse(list.updatedAt), counts.get(list.id)?.touched ?? 0);
    return [...this.lists.values()]
      .filter(
        (list) =>
          (list.deletedAt !== null) === deleted &&
          (deleted || list.folderId === folderId),
      )
      .sort(
        (a, b) =>
          Number(b.pinned) - Number(a.pinned) ||
          touched(b) - touched(a) ||
          byId(a, b),
      )
      .map((list) => ({
        ...list,
        total: counts.get(list.id)?.total ?? 0,
        done: counts.get(list.id)?.done ?? 0,
      }));
  }

  listNotes(filters: NoteFilters = {}) {
    return [...this.notes.values()]
      .filter(
        (note) =>
          (note.deletedAt !== null) === (filters.deleted ?? false) &&
          (filters.sectionId === undefined ||
            (this.folders.get(note.folderId ?? '')?.sectionId ?? null) ===
              filters.sectionId) &&
          (filters.folderId === undefined ||
            note.folderId === filters.folderId) &&
          (filters.pinned === undefined || note.pinned === filters.pinned) &&
          (filters.tagId === undefined || note.tagIds.includes(filters.tagId)),
      )
      .sort((a, b) => {
        if (filters.sort === 'title')
          return a.title.localeCompare(b.title) || byId(a, b);
        const field = filters.sort === 'created' ? 'createdAt' : 'editedAt';
        return Date.parse(b[field]) - Date.parse(a[field]) || byId(a, b);
      });
  }

  folderTree(): Folder[] {
    const nodes = new Map(
      live(this.folders)
        .sort(byPosition)
        .map((row): [string, Folder] => [row.id, { ...row, children: [] }]),
    );
    const roots: Folder[] = [];
    for (const node of nodes.values()) {
      const parent = node.parentId && nodes.get(node.parentId);
      const seen = new Set([node.id]);
      let next = node.parentId;
      // A page boundary can expose one side of a remote tree move.
      while (next && !seen.has(next)) {
        seen.add(next);
        next = nodes.get(next)?.parentId ?? null;
      }
      if (parent && !next) parent.children.push(node);
      else roots.push(node);
    }
    return roots;
  }
}
