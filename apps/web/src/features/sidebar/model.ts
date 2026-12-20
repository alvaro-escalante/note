import { type SmartFilter } from '@note/shared';
import {
  Folder as FolderIcon,
  FolderInput,
  FolderPlus,
  FolderSearch,
  ImageMinus,
  ImagePlus,
  ListChecks,
  ListFilter,
  Notebook,
  NotebookPen,
  Pencil,
  Pin,
  Plus,
  Tag as TagIcon,
  Trash2,
} from 'lucide-react';
import type {
  Folder,
  Section,
  SmartFolder,
  Tag,
} from '../../data/repository.js';
import { t } from '../../shared/i18n/i18n.js';
import type { DeleteRequest } from '../notes/menu/confirm-delete.js';
import { type Placement } from './positions.js';

export type EntityKind = 'section' | 'folder' | 'tag' | 'smart';
export const createIcons = {
  section: NotebookPen,
  folder: FolderPlus,
  tag: TagIcon,
  smart: FolderSearch,
} satisfies Record<EntityKind, typeof FolderPlus>;
export type BuiltinKind =
  'all' | 'allLists' | 'pinned' | 'trash' | 'unsectioned';
export type EntityScope = {
  [K in EntityKind]: { kind: K; id: string };
}[EntityKind];
export type Scope =
  { [K in BuiltinKind]: { kind: K } }[BuiltinKind] | EntityScope;

export type SidebarProps = {
  scope: Scope;
  select: (scope: Scope) => void;
  sections: Section[];
  folders: Folder[];
  tags: Tag[];
  smartFolders: SmartFolder[];
  collapsed: string[];
  activeCount?: number;
  toggleSection: (id: string) => void;
  changed: () => void;
  /** Opens the delete dialog (sections and folders use it). */
  confirmDelete: (request: DeleteRequest) => void;
  /** Moves notes to Recently Deleted, leaving the open one if it goes. */
  removeNotes: (ids: readonly string[]) => Promise<void>;
  /** Checks the lock password; true when it is right. */
  verifyLock: (password: string) => Promise<boolean>;
};
export type Action = { label: string; run: () => void; disabled?: boolean };

export const actionIcon = (label: string) => {
  if (label === t('New {kind}', { kind: labels.folder })) return FolderPlus;
  if (Object.values(labels).some((kind) => label === t('New {kind}', { kind })))
    return Plus;
  if (label === t('Rename') || label === t('Edit')) return Pencil;
  if (label.startsWith(t('Move to'))) return FolderInput;
  if (label === t('Add image…') || label === t('Change image…'))
    return ImagePlus;
  if (label === t('Remove image')) return ImageMinus;
  if (label === t('Delete')) return Trash2;
};
export const scopeIcons = {
  all: Notebook,
  allLists: ListChecks,
  pinned: Pin,
  trash: Trash2,
  unsectioned: ListFilter,
  folder: FolderIcon,
  smart: FolderSearch,
  tag: TagIcon,
  section: null,
};
export type DeletableScope = EntityScope;
export type Editor =
  | {
      mode: 'create' | 'edit';
      kind: EntityKind;
      id?: string;
      name?: string;
      placement?: Placement;
      filter?: SmartFilter;
    }
  | { mode: 'move'; folder: Folder }
  | { mode: 'delete'; target: DeletableScope; name: string };
export type DropEdge = 'before' | 'after' | 'inside';
export type Mutation = {
  write: () => Promise<unknown>;
  closeEditor?: boolean;
  /** Views that go: one on screen falls back to All Notes. */
  removed?: EntityScope[];
};

export const labels = {
  section: t('section'),
  folder: t('folder'),
  tag: t('tag'),
  smart: t('smart folder'),
};
export const nameLabels = {
  section: t('Section name'),
  folder: t('Folder name'),
  tag: t('Tag name'),
  smart: t('Smart folder name'),
};
export const scopeKey = (scope: Scope) =>
  'id' in scope ? `${scope.kind}:${scope.id}` : scope.kind;

// A drop on a folder row: top quarter before it, bottom quarter after it,
// the middle into it.
export const folderEdge = (fraction: number): DropEdge => {
  if (fraction < 0.25) return 'before';
  return fraction > 0.75 ? 'after' : 'inside';
};
