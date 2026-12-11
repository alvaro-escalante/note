/** Gap between items, so most moves change one item's position only. */
export const positionStep = 1024;
const maxPosition = 2147483647;

type Positioned = { id: string; position: number };

/** Position for an item added after every other item. */
export const nextPosition = (items: readonly Positioned[]) => {
  const last = Math.max(-1, ...items.map((item) => item.position));
  return Math.min(maxPosition, last < 0 ? 0 : last + positionStep);
};

/**
 * The position changes that put `moved` at index `to` among `rest` (the
 * section it lands in, in the order shown, without it). One change when
 * there is room between the new neighbours, otherwise the whole section is
 * spaced out again.
 */
export const placeItem = (
  rest: readonly Positioned[],
  moved: Positioned,
  to: number,
): Positioned[] => {
  const prev = rest[to - 1];
  const next = rest[to];
  if (!prev && !next) return [];
  let candidate: number;
  if (prev && next) candidate = Math.floor((prev.position + next.position) / 2);
  else if (next) candidate = next.position - positionStep;
  else candidate = prev!.position + positionStep;
  if (
    candidate >= 0 &&
    candidate <= maxPosition &&
    (!prev || candidate > prev.position) &&
    (!next || candidate < next.position)
  )
    return candidate === moved.position
      ? []
      : [{ id: moved.id, position: candidate }];
  const order = [...rest];
  order.splice(to, 0, moved);
  return order.flatMap((item, index) => {
    const position = (index + 1) * positionStep;
    return item.position === position ? [] : [{ id: item.id, position }];
  });
};

/** The position changes that move `items[from]` to index `to`. */
export const moveItem = (
  items: readonly Positioned[],
  from: number,
  to: number,
): Positioned[] => {
  const moved = items[from];
  if (!moved || from === to) return [];
  return placeItem(
    items.filter((_, index) => index !== from),
    moved,
    to,
  );
};
