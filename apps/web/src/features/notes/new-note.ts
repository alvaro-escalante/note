import { type NoteBody } from '@note/shared';
import type { Note } from '../../data/repository.js';
import type { Scope } from '../sidebar/model.js';
import { useRepository } from '../../data/hooks/use-repository.js';

export const notePath = (id: string) => `/app/note/${id}`;

export type NewNote = Parameters<
  ReturnType<typeof useRepository>['createNote']
>[0];

export const emptyBody: NoteBody = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

/** Views a new note shows up in; elsewhere it opens in All Notes. */
const showsNewNotes = (scope: Scope) =>
  ['all', 'folder', 'unsectioned', 'section', 'pinned', 'tag'].includes(
    scope.kind,
  );

/** The view to show after making a note there, given the search text. */
export const scopeForNewNote = (
  scope: Scope,
  q: string,
  folderId: string | null,
): Scope =>
  q || !showsNewNotes(scope) || (scope.kind === 'section' && !folderId)
    ? { kind: 'all' }
    : scope;

/** The folder a note made in this view goes in. */
export const newNoteFolder = (
  scope: Scope,
  folders: readonly { id: string; sectionId?: string | null }[] | undefined,
) => {
  if (scope.kind === 'folder') return scope.id;
  if (scope.kind === 'section')
    return folders?.find((folder) => folder.sectionId === scope.id)?.id;
  return null;
};

/** The tag a note made in this view starts with: the tag being browsed. */
export const newNoteTag = (scope: Scope) =>
  scope.kind === 'tag' ? scope.id : undefined;

/** The note shown while a new one is still being saved on this device. */
export const provisionalNote = (
  input: NewNote & { body: NoteBody; editedAt: string; pinned: boolean },
  tagIds: string[] = [],
): Note => ({
  ...input,
  folderId: input.folderId ?? null,
  bodyHash: '',
  title: '',
  preview: '',
  bodyText: '',
  createdAt: input.editedAt,
  updatedAt: input.editedAt,
  deletedAt: null,
  tagIds,
  serverSeq: '0',
  version: 0,
});
