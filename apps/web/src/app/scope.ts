import { findFolder } from '../features/sidebar/folders.js';
import { t } from '../shared/i18n/i18n.js';
import { type NoteFilters } from '../data/repository.js';
import { type Scope } from '../features/sidebar/model.js';

export const columnTabKey = 'notex:column-tab';

/** Where the notes column was when a note or list opened; see note-history.ts. */
export type HistoryColumn = { scope: Scope; tab: 'notes' | 'lists' };

export const scopeId = (scope: Scope) => ('id' in scope ? scope.id : undefined);

export const sameScope = (a: Scope, b: Scope) =>
  a.kind === b.kind && scopeId(a) === scopeId(b);

export const filters = (scope: Scope): NoteFilters => {
  switch (scope.kind) {
    case 'pinned':
      return { pinned: true };
    case 'trash':
      return { deleted: true };
    case 'unsectioned':
      return { sectionId: null };
    case 'section':
      return { sectionId: scope.id };
    case 'folder':
      return { folderId: scope.id };
    case 'tag':
      return { tagId: scope.id };
    default:
      return {};
  }
};

type Named = { id: string; name: string };
/** The sidebar's sections, folders, tags and smart folders, once loaded. */
export type Taxonomy = {
  sections?: Named[];
  folders?: Parameters<typeof findFolder>[0];
  tags?: Named[];
  smart?: Named[];
};

const has = (rows: Named[] | undefined, id: string) =>
  rows?.some((row) => row.id === id);

/** False when a restored folder, tag, section or smart folder is gone. */
export const scopeExists = (scope: Scope, data: Taxonomy) => {
  switch (scope.kind) {
    case 'folder':
      return data.folders && !!findFolder(data.folders, scope.id);
    case 'section':
      return has(data.sections, scope.id);
    case 'tag':
      return has(data.tags, scope.id);
    case 'smart':
      return has(data.smart, scope.id);
    default:
      return true;
  }
};

const nameOf = (rows: Named[] | undefined, id: string) =>
  rows?.find((row) => row.id === id)?.name;

/** The notes column's title for a scope. */
export const scopeName = (scope: Scope, data: Taxonomy) => {
  switch (scope.kind) {
    case 'all':
      return t('All Notes');
    case 'allLists':
      return t('All Lists');
    case 'pinned':
      return t('Pinned');
    case 'trash':
      return t('Recently Deleted');
    case 'unsectioned':
      return 'Unsectioned';
    case 'section':
      return nameOf(data.sections, scope.id);
    case 'folder':
      return findFolder(data.folders ?? [], scope.id)?.name;
    case 'tag':
      return nameOf(data.tags, scope.id);
    default:
      return nameOf(data.smart, scope.id);
  }
};
