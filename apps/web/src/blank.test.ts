import { describe, expect, it } from 'vitest';
import { isBlankBody, isBlankList } from './blank.js';

describe('isBlankBody', () => {
  it('treats a new note as blank', () => {
    expect(isBlankBody({ type: 'doc', content: [{ type: 'paragraph' }] })).toBe(
      true,
    );
    expect(isBlankBody({ type: 'doc' })).toBe(true);
    expect(
      isBlankBody({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: '  ' }] },
          { type: 'paragraph', content: [{ type: 'hardBreak' }] },
        ],
      }),
    ).toBe(true);
  });

  it('keeps anything with content', () => {
    const notes = [
      [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }],
      [{ type: 'heading', attrs: { level: 1 } }],
      [{ type: 'codeBlock' }],
      [
        {
          type: 'paragraph',
          content: [{ type: 'image', attrs: { src: 'x' } }],
        },
      ],
      [{ type: 'taskList', content: [{ type: 'taskItem' }] }],
    ];
    for (const content of notes)
      expect(isBlankBody({ type: 'doc', content })).toBe(false);
  });

  it('never treats a locked note as blank', () => {
    expect(
      isBlankBody({
        type: 'doc',
        attrs: { locked: { iv: 'x', data: 'y' } },
        content: [{ type: 'paragraph' }],
      }),
    ).toBe(false);
  });
});

describe('isBlankList', () => {
  it('is blank only with no name and no items', () => {
    expect(isBlankList('', 0)).toBe(true);
    expect(isBlankList('  ', 0)).toBe(true);
    expect(isBlankList('Compra', 0)).toBe(false);
    expect(isBlankList('', 1)).toBe(false);
  });
});
