import type { Node as PMNode } from '@tiptap/pm/model';
import type { NoteBody } from '@note/shared';
import type { AttachmentItem } from './storage.js';

type JsonNode = NonNullable<NoteBody['content']>[number];

/** The note content for one attachment. */
export const attachmentNode = (
  item: Pick<AttachmentItem, 'id' | 'originalName' | 'mime' | 'size'>,
): JsonNode => ({
  type: 'attachment',
  attrs: {
    attachmentId: item.id,
    originalName: item.originalName,
    mime: item.mime,
    size: item.size,
  },
});

const hardBreak: JsonNode = { type: 'hardBreak' };

// A last line that can take an image after a line break: a plain paragraph
// below the title that is not the title itself.
const takesImages = (type: string | undefined, count: number) =>
  type === 'paragraph' && count > 1;

/**
 * Where an image goes to land after a note's last line: inside the last
 * paragraph after a line break (or at its start when it is empty), else in
 * a paragraph of its own at the end.
 */
export const endInsertion = (doc: PMNode, nodes: JsonNode[]) => {
  const last = doc.lastChild;
  if (last && takesImages(last.type.name, doc.childCount))
    return {
      pos: doc.content.size - 1,
      content: last.content.size ? [hardBreak, ...nodes] : nodes,
    };
  return {
    pos: doc.content.size,
    content: [{ type: 'paragraph', content: nodes }],
  };
};

/** A note body with these nodes after its last line. */
export const appendToBody = (body: NoteBody, nodes: JsonNode[]): NoteBody => {
  const content = [...(body.content ?? [])];
  const last = content.at(-1);
  if (last && takesImages(last.type, content.length)) {
    const own = last.content ?? [];
    content[content.length - 1] = {
      ...last,
      content: [...own, ...(own.length ? [hardBreak] : []), ...nodes],
    };
  } else content.push({ type: 'paragraph', content: nodes });
  return { ...body, content };
};
