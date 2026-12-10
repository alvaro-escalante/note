import { Extension, type Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state';
import { TableMap, columnResizingPluginKey } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';

/** Narrowest a column gets, by dragging or fitting. */
export const CELL_MIN_WIDTH = 48;

type FoundTable = { node: PMNode; pos: number };

/** The table around a position, if any. */
export const tableAt = (
  state: EditorState,
  at = state.selection.from,
): FoundTable | undefined => {
  const $at = state.doc.resolve(at);
  for (let depth = $at.depth; depth > 0; depth--) {
    const node = $at.node(depth);
    if (node.type.spec.tableRole === 'table')
      return { node, pos: $at.before(depth) };
  }
  return undefined;
};

/** Each cell of a table in document order, with its first column. */
const cells = ({ node, pos }: FoundTable) => {
  const map = TableMap.get(node);
  const seen = new Set<number>();
  const found: { pos: number; node: PMNode; column: number }[] = [];
  for (const offset of map.map) {
    if (seen.has(offset)) continue;
    seen.add(offset);
    found.push({
      pos: pos + 1 + offset,
      node: node.nodeAt(offset)!,
      column: map.colCount(offset),
    });
  }
  return found.sort((a, b) => a.pos - b.pos);
};

/** Gives every column of a table a width in pixels, as one change. */
export const setColumnWidths = (
  tr: Transaction,
  table: FoundTable,
  widths: readonly number[],
): Transaction => {
  for (const cell of cells(table)) {
    const span = Number(cell.node.attrs.colspan) || 1;
    const colwidth = widths
      .slice(cell.column, cell.column + span)
      .map((width) => Math.max(CELL_MIN_WIDTH, Math.round(width)));
    tr.setNodeMarkup(cell.pos, undefined, { ...cell.node.attrs, colwidth });
  }
  return tr;
};

// Column widths from cell boxes, preferring cells that span one column; a
// wider cell's width is shared out over the columns it spans.
const columnWidths = (
  table: FoundTable,
  width: (cell: number) => number,
): number[] => {
  const columns = TableMap.get(table.node).width;
  const single: (number | undefined)[] = Array.from({ length: columns });
  const shared: (number | undefined)[] = Array.from({ length: columns });
  cells(table).forEach((cell, index) => {
    const span = Number(cell.node.attrs.colspan) || 1;
    const box = width(index);
    for (let column = cell.column; column < cell.column + span; column++) {
      if (span === 1) single[column] = Math.max(single[column] ?? 0, box);
      else shared[column] ??= box / span;
    }
  });
  return single.map((box, column) => box ?? shared[column] ?? CELL_MIN_WIDTH);
};

const cellElements = (table: HTMLTableElement) =>
  Array.from(table.querySelectorAll<HTMLElement>('td, th'));

const tableElement = (view: EditorView, pos: number) => {
  const dom = view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) return undefined;
  return dom instanceof HTMLTableElement
    ? dom
    : (dom.querySelector('table') ?? undefined);
};

/** Whether the table sizes its columns to their content as it changes. */
export const fitsContent = (table: FoundTable) => table.node.attrs.fit === true;

/**
 * Fixes every column at the width it shows now, so dragging the last
 * column's edge changes the whole table's width. A table fitting its content
 * stops doing so: the drag sizes it by hand from here.
 */
export const freezeColumns = (view: EditorView, table: FoundTable): boolean => {
  const unset = cells(table).some(
    (cell) => !Array.isArray(cell.node.attrs.colwidth),
  );
  const element = tableElement(view, table.pos);
  if ((!unset && !fitsContent(table)) || !element) return false;
  const boxes = cellElements(element).map(
    (cell) => cell.getBoundingClientRect().width,
  );
  const widths = columnWidths(table, (index) => boxes[index] ?? 0);
  const tr = setColumnWidths(view.state.tr, table, widths);
  if (fitsContent(table))
    tr.setNodeMarkup(table.pos, undefined, { ...table.node.attrs, fit: false });
  view.dispatch(tr);
  return true;
};

/**
 * Turns "Fit columns to content" on or off for the table around the
 * selection. On, the browser sizes each column to its longest line (as wide
 * as the note at most) whenever the text changes. Off goes back to the
 * default: the note's full width, shared evenly. Either way the widths set
 * by hand are cleared.
 */
export const toggleFitColumns = (view: EditorView): boolean => {
  const table = tableAt(view.state);
  if (!table) return false;
  const tr = view.state.tr;
  for (const cell of cells(table))
    tr.setNodeMarkup(cell.pos, undefined, {
      ...cell.node.attrs,
      colwidth: null,
    });
  tr.setNodeMarkup(table.pos, undefined, {
    ...table.node.attrs,
    fit: !fitsContent(table),
  });
  view.dispatch(tr);
  return true;
};

/**
 * Before a column edge is dragged, columns still sharing the width get
 * fixed widths, so the drag sizes the table instead of its neighbours.
 * Tables carry `fit` (Fit columns to content) as data-fit.
 */
export const TableColumns = Extension.create({
  name: 'tableColumns',
  // Ahead of the paragraph's own Cmd+Enter, which a cell's text would take.
  priority: 110,
  addKeyboardShortcuts() {
    return {
      'Mod-Enter': () => addAndEnter(this.editor, 'row'),
      'Alt-Enter': () => addAndEnter(this.editor, 'column'),
      Backspace: () => deleteEmptyRow(this.editor),
    };
  },
  addGlobalAttributes() {
    return [
      {
        types: ['table'],
        attributes: {
          fit: {
            default: false,
            parseHTML: (element) => element.hasAttribute('data-fit'),
            renderHTML: ({ fit }) => (fit === true ? { 'data-fit': '' } : {}),
          },
        },
      },
    ];
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            mousedown(view, event) {
              if (event.button !== 0 || !view.editable) return false;
              const handle =
                columnResizingPluginKey.getState(view.state)?.activeHandle ??
                -1;
              if (handle < 0) return false;
              const table = tableAt(view.state, handle);
              if (table) freezeColumns(view, table);
              return false;
            },
          },
        },
      }),
    ];
  },
});

/** Table shortcuts, as the right-click menu shows them. */
export const tableShortcuts = { row: 'Mod-↩', column: 'Alt-↩' } as const;

/**
 * Adds a row below or a column to the right of the caret's cell and puts
 * the caret in the new cell beside it. False outside a table.
 */
export const addAndEnter = (editor: Editor, add: 'row' | 'column'): boolean => {
  const { state } = editor;
  const table = tableAt(state);
  if (!table) return false;
  const { $from } = state.selection;
  let depth = $from.depth;
  while (depth > 0 && !$from.node(depth).type.spec.tableRole?.includes('cell'))
    depth--;
  if (depth === 0) return false;
  const rect = TableMap.get(table.node).findCell(
    $from.before(depth) - table.pos - 1,
  );
  const added =
    add === 'row'
      ? editor.commands.addRowAfter()
      : editor.commands.addColumnAfter();
  if (!added) return false;
  const next = tableAt(editor.state, table.pos + 1);
  if (!next) return true;
  const map = TableMap.get(next.node);
  const row = add === 'row' ? rect.bottom : rect.top;
  const column = add === 'row' ? rect.left : rect.right;
  const offset = map.map[row * map.width + column];
  if (offset !== undefined)
    editor.commands.setTextSelection(next.pos + 1 + offset + 2);
  return true;
};

const isEmptyCell = (cell: PMNode) => {
  let empty = true;
  cell.descendants((node) => {
    if (node.isText || node.isAtom) empty = false;
    return empty;
  });
  return empty;
};

/**
 * Backspace in a body row with nothing in any of its cells removes the row
 * and puts the caret at the end of the cell above. The heading row and a
 * table's only row stay.
 */
export const deleteEmptyRow = (editor: Editor): boolean => {
  const { state } = editor;
  const { $from, empty } = state.selection;
  if (!empty) return false;
  const table = tableAt(state);
  if (!table) return false;
  let depth = $from.depth;
  while (depth > 0 && $from.node(depth).type.spec.tableRole !== 'row') depth--;
  if (depth === 0) return false;
  const row = $from.node(depth);
  const rowIndex = $from.index(depth - 1);
  if (rowIndex === 0 || table.node.childCount < 2) return false;
  let blank = true;
  row.forEach((cell) => {
    blank &&= isEmptyCell(cell);
  });
  if (!blank) return false;
  const column = TableMap.get(table.node).findCell(
    $from.before(depth + 1) - table.pos - 1,
  ).left;
  if (!editor.commands.deleteRow()) return false;
  const next = tableAt(editor.state, table.pos + 1);
  if (!next) return true;
  const map = TableMap.get(next.node);
  const offset = map.map[(rowIndex - 1) * map.width + column];
  if (offset === undefined) return true;
  const cellPos = next.pos + 1 + offset;
  const cell = editor.state.doc.nodeAt(cellPos);
  if (cell) editor.commands.setTextSelection(cellPos + cell.nodeSize - 2);
  return true;
};
