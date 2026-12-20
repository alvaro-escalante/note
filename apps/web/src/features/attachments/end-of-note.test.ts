import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import type { NoteBody } from '@note/shared';
import { expect, it } from 'vitest';
import { appendToBody, attachmentNode, endInsertion } from './end-of-note.js';

const image = attachmentNode({
  id: 'a',
  originalName: 'a.png',
  mime: 'image/png',
  size: 1,
});
type Node = NonNullable<NoteBody['content']>[number];
const text = (value: string): Node => ({ type: 'text', text: value });
const paragraph = (...content: Node[]): Node => ({
  type: 'paragraph',
  content,
});

it('appends an image after a last line, on a line of its own', () => {
  const body = {
    type: 'doc' as const,
    content: [paragraph(text('Title')), paragraph(text('Last'))],
  };
  const next = appendToBody(body, [image]);
  expect(next.content?.at(-1)?.content).toEqual([
    text('Last'),
    { type: 'hardBreak' },
    image,
  ]);
});

it('gives the image its own paragraph when the note is only a title', () => {
  const body = { type: 'doc' as const, content: [paragraph(text('Title'))] };
  const next = appendToBody(body, [image]);
  expect(next.content).toHaveLength(2);
  expect(next.content?.[1]?.content).toEqual([image]);
});

it('finds the end of an editor document the same way', () => {
  const schema = getSchema([StarterKit]);
  const doc = schema.nodeFromJSON({
    type: 'doc',
    content: [paragraph(text('Title')), paragraph(text('Last'))],
  });
  const { pos, content } = endInsertion(doc, [image]);
  expect(pos).toBe(doc.content.size - 1);
  expect(content[0]).toEqual({ type: 'hardBreak' });
});
