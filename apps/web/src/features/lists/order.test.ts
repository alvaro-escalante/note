import { describe, expect, it } from 'vitest';
import { moveItem, nextPosition, placeItem, positionStep } from './order.js';

const rows = (...positions: number[]) =>
  positions.map((position, index) => ({ id: `i${index}`, position }));

describe('list item order', () => {
  it('appends after the last item', () => {
    expect(nextPosition([])).toBe(0);
    expect(nextPosition(rows(0, 5000, 2048))).toBe(5000 + positionStep);
  });

  it('moves one item between its new neighbours', () => {
    expect(moveItem(rows(1024, 2048, 3072), 2, 0)).toEqual([
      { id: 'i2', position: 0 },
    ]);
    expect(moveItem(rows(0, 1024, 2048), 0, 1)).toEqual([
      { id: 'i0', position: 1536 },
    ]);
    expect(moveItem(rows(0, 1024, 2048), 0, 2)).toEqual([
      { id: 'i0', position: 2048 + positionStep },
    ]);
    expect(moveItem(rows(0, 1024), 1, 1)).toEqual([]);
  });

  it('spaces the list out again when there is no room', () => {
    expect(moveItem(rows(0, 1, 2), 2, 1)).toEqual([
      { id: 'i0', position: 1024 },
      { id: 'i2', position: 2048 },
      { id: 'i1', position: 3072 },
    ]);
  });

  it('places an item dragged in from the other section', () => {
    expect(placeItem(rows(0, 1024), { id: 'x', position: 9 }, 1)).toEqual([
      { id: 'x', position: 512 },
    ]);
    expect(placeItem([], { id: 'x', position: 9 }, 0)).toEqual([]);
  });
});
