import { Editor } from '@tiptap/core';
import { afterEach, expect, it, vi } from 'vitest';
import { extensions } from '../extensions.js';
import { TableMap } from '@tiptap/pm/tables';
import {
  addAndEnter,
  CELL_MIN_WIDTH,
  deleteEmptyRow,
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

const mount = () => {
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
};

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
  // Off goes back to the full width, shared evenly.
  expect(toggleFitColumns(editor.view)).toBe(true);
  expect(fitsContent(table())).toBe(false);
  expect(widths(editor)).toEqual([null, null]);
});

it('fixes the columns at their shown widths before an edge is dragged', () => {
  const editor = mount();
  expect(freezeColumns(editor.view, tableAt(editor.state)!)).toBe(true);
  expect(widths(editor)).toEqual([[CELL_MIN_WIDTH], [26 * 8]]);
  expect(freezeColumns(editor.view, tableAt(editor.state)!)).toBe(false);
});

it('Cmd+Enter adds a row below, Option+Enter a column right, caret in it', () => {
  const editor = mount();
  const cellText = () => editor.state.selection.$from.parent.textContent;
  // Caret in "a", the first body cell.
  let at = 0;
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text === 'a') at = pos + 1;
  });
  editor.commands.setTextSelection(at);
  expect(addAndEnter(editor, 'row')).toBe(true);
  const map = () => TableMap.get(tableAt(editor.state)!.node);
  expect(map().height).toBe(3);
  expect(cellText()).toBe('');
  expect(editor.state.selection.$from.index(1)).toBe(2);
  expect(addAndEnter(editor, 'column')).toBe(true);
  expect(map().width).toBe(3);
  editor.commands.setTextSelection(1);
  expect(addAndEnter(editor, 'row')).toBe(false);
});

it('Backspace in an empty row removes it, caret at the end of the cell above', () => {
  const editor = mount();
  let at = 0;
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text === 'a') at = pos + 1;
  });
  editor.commands.setTextSelection(at);
  expect(addAndEnter(editor, 'row')).toBe(true);
  const height = () => TableMap.get(tableAt(editor.state)!.node).height;
  expect(height()).toBe(3);
  expect(deleteEmptyRow(editor)).toBe(true);
  expect(height()).toBe(2);
  expect(editor.state.selection.$from.parent.textContent).toBe('a');
  expect(editor.state.selection.$from.parentOffset).toBe(1);
  // A row with text, and the heading row, are not removed.
  expect(deleteEmptyRow(editor)).toBe(false);
  let heading = 0;
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text === 'Name') heading = pos;
  });
  editor.commands.setTextSelection(heading);
  expect(deleteEmptyRow(editor)).toBe(false);
  expect(height()).toBe(2);
});
