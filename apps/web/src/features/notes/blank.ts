import { isLockedNoteBody, type NoteBody } from '@note/shared';

type Node = NonNullable<NoteBody['content']>[number];

/** Nothing but spaces and line breaks: an empty line still counts as blank. */
const blankInline = (node: Node) =>
  node.type === 'hardBreak' || (node.type === 'text' && !node.text?.trim());

/**
 * A note with nothing in it: only empty paragraphs. Any heading, list, code
 * block, image, attachment or lock makes it a real note.
 */
export const isBlankBody = (body: NoteBody) =>
  !isLockedNoteBody(body) &&
  (body.content ?? []).every(
    (node) =>
      node.type === 'paragraph' && (node.content ?? []).every(blankInline),
  );

/** A list with no name and no items. */
export const isBlankList = (title: string, items: number) =>
  !title.trim() && items === 0;
