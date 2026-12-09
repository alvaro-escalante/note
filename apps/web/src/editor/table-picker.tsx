import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Table } from 'lucide-react';
import { t } from '../i18n.js';

const MAX = 8;
const DEFAULT = { rows: 3, cols: 3 };

const clamp = (value: number) => Math.min(MAX, Math.max(1, value));

/**
 * Picks the size of a new table: point at a grid (or use the arrow keys)
 * and click. Rows and columns can still be added or removed afterwards.
 */
export function TablePicker({
  insert,
}: {
  insert: (size: { rows: number; cols: number }) => void;
}) {
  const [size, setSize] = useState(DEFAULT);
  const point = (event: PointerEvent) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>(
      '[data-row]',
    );
    if (!cell) return;
    const rows = Number(cell.dataset.row);
    const cols = Number(cell.dataset.col);
    if (rows !== size.rows || cols !== size.cols) setSize({ rows, cols });
  };
  // Arrows grow and shrink the table; past the grid's edge they move on
  // through the menu as usual.
  const resize = (event: KeyboardEvent) => {
    const moves: Record<string, [number, number]> = {
      ArrowRight: [0, 1],
      ArrowLeft: [0, -1],
      ArrowDown: [1, 0],
      ArrowUp: [-1, 0],
    };
    const move = moves[event.key];
    if (!move) return;
    const next = {
      rows: clamp(size.rows + move[0]),
      cols: clamp(size.cols + move[1]),
    };
    if (next.rows === size.rows && next.cols === size.cols) return;
    event.preventDefault();
    event.stopPropagation();
    setSize(next);
  };
  const cells = [];
  for (let row = 1; row <= MAX; row++)
    for (let col = 1; col <= MAX; col++)
      cells.push(
        <span
          key={`${row}-${col}`}
          className="table-picker-cell"
          data-row={row}
          data-col={col}
          data-on={row <= size.rows && col <= size.cols ? '' : undefined}
        />,
      );
  return (
    <button
      type="button"
      className="table-picker"
      aria-label={t('Insert table, {cols} columns by {rows} rows', size)}
      onMouseDown={(event) => event.preventDefault()}
      onPointerOver={point}
      onPointerLeave={() => setSize(DEFAULT)}
      onKeyDown={resize}
      onClick={(event) => {
        event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover?.();
        insert(size);
      }}
    >
      <span className="table-picker-caption" aria-hidden="true">
        <span className="format-marker">
          <Table />
        </span>
        <span>{t('Table')}</span>
        <span className="table-picker-size">
          {size.cols} × {size.rows}
        </span>
      </span>
      <span className="table-picker-grid" aria-hidden="true">
        {cells}
      </span>
    </button>
  );
}
