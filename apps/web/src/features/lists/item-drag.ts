import type { ListItem } from '../../data/repository.js';
import { placeItem } from './order.js';

/** Mouse: drag this far to start reordering. */
export const dragSlop = 5;
/** Touch: moving this far before the hold ends is a scroll. */
export const scrollSlop = 8;

type Box = { id: string; top: number; height: number };
export type Sections = Record<'open' | 'done', HTMLUListElement | null>;
export type Drag = {
  id: string;
  pointerId: number;
  touch: boolean;
  startY: number;
  active: boolean;
  timer?: ReturnType<typeof setTimeout>;
  /** Open rows then completed rows, measured when the drag starts. */
  boxes: Box[];
  /** How many of the boxes are open items. */
  openCount: number;
  /** Middle of the Completed header: above it is open, below completed. */
  header?: number;
  /** Space a row takes in the list, gap included. */
  room: number;
  dy: number;
  /** Where the row lands, counted in the combined boxes. */
  to: number;
  /** Lands among the completed items: ticks it (or unticks it, above). */
  toDone: boolean;
};

export const newDrag = (
  item: ListItem,
  pointerId: number,
  touch: boolean,
  startY: number,
): Drag => ({
  id: item.id,
  pointerId,
  touch,
  startY,
  active: false,
  boxes: [],
  openCount: 0,
  room: 0,
  dy: 0,
  to: 0,
  toDone: item.doneAt !== null,
});

const measure = (section: HTMLUListElement | null) =>
  Array.from(
    section?.querySelectorAll<HTMLElement>(':scope > li[data-item-id]') ?? [],
    (row): Box => {
      const box = row.getBoundingClientRect();
      return { id: row.dataset.itemId!, top: box.top, height: box.height };
    },
  );

const fromIndex = (drag: Drag) =>
  drag.boxes.findIndex((box) => box.id === drag.id);

/** Measures the rows and turns the drag on; false if the row is gone. */
export const beginDrag = (
  current: Drag,
  sections: Sections,
  doneHeader: HTMLElement | null,
) => {
  const openBoxes = measure(sections.open);
  current.boxes = [...openBoxes, ...measure(sections.done)];
  current.openCount = openBoxes.length;
  const header = doneHeader?.getBoundingClientRect();
  current.header = header ? header.top + header.height / 2 : undefined;
  const from = fromIndex(current);
  const self = current.boxes[from];
  if (!self) return false;
  const [first, second] = current.boxes;
  const gap =
    first && second && current.openCount !== 1
      ? Math.max(0, second.top - first.top - first.height)
      : 8;
  current.room = self.height + gap;
  current.active = true;
  current.to = from;
  current.toDone = from >= current.openCount;
  if (current.touch) navigator.vibrate?.(8);
  return true;
};

/** Works out where the row lands after moving dy pixels. */
export const followDrag = (current: Drag, dy: number) => {
  const from = fromIndex(current);
  const self = current.boxes[from]!;
  const center = self.top + self.height / 2 + dy;
  let to = 0;
  current.boxes.forEach((box, index) => {
    if (index !== from && box.top + box.height / 2 < center) to += 1;
  });
  const openOthers = current.openCount - (from < current.openCount ? 1 : 0);
  current.dy = dy;
  current.toDone =
    current.header !== undefined &&
    (to > openOthers || (to === openOthers && center > current.header));
  // Completed items are ordered by when they were ticked: a row dragged among
  // them lands first, and one already there stays where it is.
  const landing = from < current.openCount ? openOthers : from;
  current.to = current.toDone ? landing : to;
};

// The others make room for the dragged row as it passes them, and the
// Completed header moves when the row changes section.
export const rowShift = (
  drag: Drag | undefined,
  index: number,
  isDone: boolean,
) => {
  if (!drag?.active) return 0;
  const at = isDone ? drag.openCount + index : index;
  const from = fromIndex(drag);
  if (at === from) return drag.dy;
  if (from < at && at <= drag.to) return -drag.room;
  if (drag.to <= at && at < from) return drag.room;
  return 0;
};

export const headerShift = (drag: Drag | undefined) => {
  if (!drag?.active) return 0;
  const fromDone = fromIndex(drag) >= drag.openCount;
  if (fromDone === drag.toDone) return 0;
  return fromDone ? drag.room : -drag.room;
};

// Dragging across the Completed header ticks or unticks the item.
const droppedDoneAt = (wasDone: boolean, toDone: boolean) => {
  if (wasDone === toDone) return undefined;
  return toDone ? new Date().toISOString() : null;
};

/** What a finished drag changes, or nothing if the row stayed put. */
export const dropPlan = (current: Drag, items: ListItem[]) => {
  const moved = items.find((item) => item.id === current.id);
  if (!moved) return undefined;
  // Only open items have a dragged order.
  const open = items.filter(
    (item) => item.id !== moved.id && item.doneAt === null,
  );
  const changes = current.toDone ? [] : placeItem(open, moved, current.to);
  const doneAt = droppedDoneAt(moved.doneAt !== null, current.toDone);
  if (!changes.length && doneAt === undefined) return undefined;
  const own = changes.find((change) => change.id === moved.id);
  return { moved, own, doneAt, changes };
};
