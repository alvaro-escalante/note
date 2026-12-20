import { Mark, mergeAttributes } from '@tiptap/core';
import { createCopyableView } from './copyable-view.js';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    copyable: {
      toggleCopyable: () => ReturnType;
    };
  }
}

/**
 * A piece of text with a copy button beside it, styled like inline code.
 * Stored as a mark, so it follows the text when it is edited or moved.
 */
export const Copyable = Mark.create({
  name: 'copyable',
  // Like inline code, typing at its edges does not extend it.
  inclusive: false,
  excludes: 'code',
  parseHTML: () => [{ tag: 'span[data-copyable]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'span',
    mergeAttributes(HTMLAttributes, { 'data-copyable': '', class: 'copyable' }),
    0,
  ],
  addMarkView: () => () => createCopyableView(),
  addCommands() {
    return {
      toggleCopyable:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
    };
  },
});
