import { type NoteFilters } from '../data/repository.js';
import { type Scope } from '../features/sidebar/sidebar.js';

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
