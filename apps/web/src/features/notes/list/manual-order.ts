/**
 * Manual order for the notes column and the Lists tab. Each note or list
 * keeps an integer position (smaller first) that syncs like any other field.
 * Rows never dragged have none: they sit above the placed ones in their date
 * order, so a new note still shows at the top.
 */
export const orderStep = 1024;
const min = -2147483648;
const max = 2147483647;

type Placed = { id: string; position?: number | null };
export type PositionChange = { id: string; position: number };

const placed = (row: Placed): row is Placed & { position: number } =>
  typeof row.position === 'number';

/**
 * Sorts by manual position. Stable: rows without one keep the order they
 * came in (newest first) and lead the placed ones.
 */
export const sortManually = <T extends Placed>(rows: readonly T[]): T[] =>
  [...rows].sort((a, b) => {
    if (placed(a) && placed(b)) return a.position - b.position;
    if (placed(a)) return 1;
    return placed(b) ? -1 : 0;
  });

/**
 * The position changes that make `order` (the rows as they should now show,
 * the moved one already in its new place) read in that order. Rows whose
 * position already fits keep it, so a drag usually writes one row; rows not
 * placed yet get a position the first time their group is reordered.
 */
export const placeInOrder = (
  order: readonly Placed[],
  movedId: string,
): PositionChange[] => {
  // Keep every position that still rises along the new order.
  const keep: (number | undefined)[] = [];
  let last = -Infinity;
  for (const row of order) {
    if (row.id !== movedId && placed(row) && row.position > last) {
      keep.push(row.position);
      last = row.position;
    } else keep.push(undefined);
  }
  const next: number[] = [];
  let fits = true;
  for (let index = 0; index < order.length && fits;) {
    if (keep[index] !== undefined) {
      next.push(keep[index]!);
      index += 1;
      continue;
    }
    let end = index;
    while (end < order.length && keep[end] === undefined) end += 1;
    const count = end - index;
    const lo = index > 0 ? next[index - 1] : undefined;
    const hi = keep[end];
    for (let k = 1; k <= count; k += 1) {
      let value = orderStep * k;
      if (lo !== undefined && hi !== undefined)
        value = lo + Math.floor(((hi - lo) * k) / (count + 1));
      else if (lo !== undefined) value = lo + orderStep * k;
      else if (hi !== undefined) value = hi - orderStep * (count + 1 - k);
      const previous = next[next.length - 1];
      if (
        value < min ||
        value > max ||
        (previous !== undefined && value <= previous) ||
        (hi !== undefined && value >= hi)
      ) {
        fits = false;
        break;
      }
      next.push(value);
    }
    index = end;
  }
  // No room left between neighbours: space the whole group out again.
  const positions = fits
    ? next
    : order.map((_, index) => (index + 1) * orderStep);
  return order.flatMap((row, index) =>
    row.position === positions[index]
      ? []
      : [{ id: row.id, position: positions[index]! }],
  );
};

/** Moves `rows[from]` to index `to` and returns the position changes. */
export const moveRow = (
  rows: readonly Placed[],
  from: number,
  to: number,
): PositionChange[] => {
  const moved = rows[from];
  if (!moved || from === to) return [];
  const order = rows.filter((_, index) => index !== from);
  order.splice(to, 0, moved);
  return placeInOrder(order, moved.id);
};

/** Puts the changes on the rows, for showing the new order at once. */
export const applyPositions = <T extends Placed>(
  rows: readonly T[],
  changes: readonly PositionChange[],
): T[] => {
  const byId = new Map(changes.map((change) => [change.id, change.position]));
  return rows.map((row) =>
    byId.has(row.id) ? { ...row, position: byId.get(row.id)! } : row,
  );
};
