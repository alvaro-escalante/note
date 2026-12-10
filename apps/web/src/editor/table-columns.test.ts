import { Editor } from '@tiptap/core';
import { afterEach, expect, it, vi } from 'vitest';
import { extensions } from './extensions.js';
import {
  CELL_MIN_WIDTH,
  fitsContent,
  freezeColumns,
  setColumnWidths,
  tableAt,
  toggleFitColumns,
} from './table-columns.js';

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  vi.restoreAllMocks();
});

function mount() {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: extensions(() => false),
    content:
      '<p>Title</p><table><tr><th>Name</th><th>Password</th></tr>' +
      '<tr><td>a</td><td>a much longer line of text</td></tr></table>',
    editorProps: { handleScrollToSelection: () => true },
  });
  editors.push(editor);
  // jsdom has no layout: a cell is as wide as its text at 8px a letter,
  // and the note is 400px wide.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      return { width: (this.textContent?.length ?? 0) * 8 } as DOMRect;
    },
  );
  vi.spyOn(editor.view.dom, 'clientWidth', 'get').mockReturnValue(400);
  editor.commands.setTextSelection(10);
  return editor;
}

const widths = (editor: Editor) => {
  const row = tableAt(editor.state)!.node.child(1);
  return [row.child(0).attrs.colwidth, row.child(1).attrs.colwidth];
};

it('turns Fit columns to content on and off for the table', () => {
  const editor = mount();
  const table = () => tableAt(editor.state)!;
  editor.view.dispatch(setColumnWidths(editor.state.tr, table(), [100, 200]));
  expect(toggleFitColumns(editor.view)).toBe(true);
  expect(fitsContent(table())).toBe(true);
  expect(widths(editor)).toEqual([null, null]);
  expect(editor.view.dom.querySelector('table[data-fit]')).not.toBeNull();
  expect(editor.getHTML()).toContain('data-fit');
  // Off keeps the widths the columns show.
  expect(toggleFitColumns(editor.view)).toBe(true);
  expect(fitsContent(table())).toBe(false);
  expect(widths(editor)).toEqual([[CELL_MIN_WIDTH], [26 * 8]]);
});

it('fixes the columns at their shown widths before an edge is dragged', () => {
  const editor = mount();
  expect(freezeColumns(editor.view, tableAt(editor.state)!)).toBe(true);
  expect(widths(editor)).toEqual([[CELL_MIN_WIDTH], [26 * 8]]);
  expect(freezeColumns(editor.view, tableAt(editor.state)!)).toBe(false);
});
