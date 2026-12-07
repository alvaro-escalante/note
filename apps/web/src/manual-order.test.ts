import { describe, expect, it } from 'vitest';
import {
  applyPositions,
  moveRow,
  orderStep,
  placeInOrder,
  sortManually,
} from './manual-order.js';

type Row = { id: string; position?: number | null };
const rows = (...positions: (number | null)[]): Row[] =>
  positions.map((position, index) => ({ id: `n${index}`, position }));
const ids = (list: readonly Row[]) => list.map((row) => row.id);
/** The order after the changes, read the way the column shows it. */
const shown = (list: readonly Row[], from: number, to: number) =>
  ids(sortManually(applyPositions(list, moveRow(list, from, to))));

describe('manual order', () => {
  it('puts unplaced rows first, keeping their incoming order', () => {
    const list = [
      { id: 'a', position: 10 },
      { id: 'b', position: null },
      { id: 'c' },
      { id: 'd', position: 5 },
    ];
    expect(ids(sortManually(list))).toEqual(['b', 'c', 'd', 'a']);
  });

  it('writes only the moved row when there is room', () => {
    const list = rows(1024, 2048, 3072, 4096);
    expect(moveRow(list, 3, 1)).toEqual([{ id: 'n3', position: 1536 }]);
    expect(moveRow(list, 0, 3)).toEqual([{ id: 'n0', position: 5120 }]);
    expect(moveRow(list, 3, 0)).toEqual([{ id: 'n3', position: 0 }]);
  });

  it('places never-dragged rows the first time their group moves', () => {
    const list = rows(null, null, null);
    expect(moveRow(list, 2, 0)).toEqual([
      { id: 'n2', position: orderStep },
      { id: 'n0', position: orderStep * 2 },
      { id: 'n1', position: orderStep * 3 },
    ]);
    expect(shown(list, 2, 0)).toEqual(['n2', 'n0', 'n1']);
  });

  it('slots unplaced rows above the placed ones', () => {
    const list = rows(null, null, 1024, 2048);
    expect(shown(list, 3, 1)).toEqual(['n0', 'n3', 'n1', 'n2']);
    expect(moveRow(list, 3, 1)).toHaveLength(3);
  });

  it('keeps the shown order of a date-sorted group when switching to manual', () => {
    // Positions left from an older manual order disagree with the dates.
    const list = rows(3000, 1000, 2000, 4000);
    expect(shown(list, 0, 2)).toEqual(['n1', 'n2', 'n0', 'n3']);
  });

  it('spaces the group out again when neighbours are adjacent', () => {
    const list = rows(1, 2, 3);
    expect(shown(list, 2, 1)).toEqual(['n0', 'n2', 'n1']);
  });

  it('does nothing for a drop in place', () => {
    expect(moveRow(rows(1, 2), 1, 1)).toEqual([]);
  });

  it('respects the integer range', () => {
    const list = rows(-2147483648, 2147483647);
    expect(shown(list, 1, 0)).toEqual(['n1', 'n0']);
    for (const change of moveRow(list, 1, 0))
      expect(Number.isSafeInteger(change.position)).toBe(true);
  });
});
