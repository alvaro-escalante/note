import type { NoteBody, TipTapNode } from '@notex/shared';
import { expect, it } from 'vitest';
import { deriveContent } from './localContent.js';

const text = (value: string): TipTapNode => ({
  type: 'paragraph',
  content: [{ type: 'text', text: value }],
});
const image = (id: string, mime = 'image/png'): TipTapNode => ({
  type: 'paragraph',
  content: [
    {
      type: 'attachment',
      attrs: { attachmentId: id, originalName: `${id}.png`, mime, size: 12 },
    },
  ],
});
const doc = (...content: TipTapNode[]): NoteBody => ({ type: 'doc', content });

it('uses an image next to the heading as the note thumbnail', () => {
  expect(deriveContent(doc(text('Title'), image('a'))).thumbnail).toEqual({
    id: 'a',
    mime: 'image/png',
    size: 12,
    name: 'a.png',
  });
});

it('ignores images further down and non-image files', () => {
  const far = doc(text('Title'), text('one'), text('two'), image('a'));
  expect(deriveContent(far).thumbnail).toBeUndefined();
  const pdf = doc(text('Title'), image('a', 'application/pdf'));
  expect(deriveContent(pdf).thumbnail).toBeUndefined();
});
