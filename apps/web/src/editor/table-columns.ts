import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state';
import { TableMap, columnResizingPluginKey } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';

/** Narrowest a column gets, by dragging or fitting. */
export const CELL_MIN_WIDTH = 48;

type FoundTable = { node: PMNode; pos: number };

/** The table around a position, if any. */
export function tableAt(
  state: EditorState,
  at = state.selection.from,
): FoundTable | undefined {
  const $at = state.doc.resolve(at);
  for (let depth = $at.depth; depth > 0; depth--) {
    const node = $at.node(depth);
    if (node.type.spec.tableRole === 'table')
      return { node, pos: $at.before(depth) };
  }
  return undefined;
}

/** Each cell of a table in document order, with its first column. */
function cells({ node, pos }: FoundTable) {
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
}

/** Gives every column of a table a width in pixels, as one change. */
export function setColumnWidths(
  tr: Transaction,
  table: FoundTable,
  widths: readonly number[],
): Transaction {
  for (const cell of cells(table)) {
    const span = Number(cell.node.attrs.colspan) || 1;
    const colwidth = widths
      .slice(cell.column, cell.column + span)
      .map((width) => Math.max(CELL_MIN_WIDTH, Math.round(width)));
    tr.setNodeMarkup(cell.pos, undefined, { ...cell.node.attrs, colwidth });
  }
  return tr;
}

// Column widths from cell boxes, preferring cells that span one column; a
// wider cell's width is shared out over the columns it spans.
function columnWidths(
  table: FoundTable,
  width: (cell: number) => number,
): number[] {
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
}

const cellElements = (table: HTMLTableElement) =>
  Array.from(table.querySelectorAll<HTMLElement>('td, th'));

function tableElement(view: EditorView, pos: number) {
  const dom = view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) return undefined;
  return dom instanceof HTMLTableElement
    ? dom
    : (dom.querySelector('table') ?? undefined);
}

/** Whether the table sizes its columns to their content as it changes. */
export const fitsContent = (table: FoundTable) => table.node.attrs.fit === true;

/**
 * Fixes every column at the width it shows now, so dragging the last
 * column's edge changes the whole table's width. A table fitting its content
 * stops doing so: the drag sizes it by hand from here.
 */
export function freezeColumns(view: EditorView, table: FoundTable): boolean {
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
}

/**
 * Turns "Fit columns to content" on or off for the table around the
 * selection. On, the browser sizes each column to its longest line (as wide
 * as the note at most) whenever the text changes. Off goes back to the
 * default: the note's full width, shared evenly. Either way the widths set
 * by hand are cleared.
 */
export function toggleFitColumns(view: EditorView): boolean {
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
}

/**
 * Before a column edge is dragged, columns still sharing the width get
 * fixed widths, so the drag sizes the table instead of its neighbours.
 * Tables carry `fit` (Fit columns to content) as data-fit.
 */
export const TableColumns = Extension.create({
  name: 'tableColumns',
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
