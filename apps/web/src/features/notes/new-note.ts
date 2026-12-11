import { type NoteBody } from '@note/shared';
import { useRepository } from '../../data/hooks/use-repository.js';

export const notePath = (id: string) => `/app/note/${id}`;

export type NewNote = Parameters<
  ReturnType<typeof useRepository>['createNote']
>[0];

export const emptyBody: NoteBody = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};
