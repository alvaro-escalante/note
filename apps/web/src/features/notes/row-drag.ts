/** Touch: hold this long to lift a row (or, with no reordering, to pick it). */
export const holdMs = 380;
export type RowDrag = {
  id: string;
  from: number;
  to: number;
  dy: number;
  /** One row's height, gap included. */
  step: number;
};

/** How far the row at `index` moves while `drag` is on. */
export const dragOffset = (drag: RowDrag | undefined, index: number) => {
  if (!drag) return 0;
  if (index === drag.from) return drag.dy;
  if (drag.from < index && index <= drag.to) return -drag.step;
  if (drag.to <= index && index < drag.from) return drag.step;
  return 0;
};
