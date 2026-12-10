import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';

/** Touch: hold this long to lift a row (or, with no reordering, to pick it). */
export const holdMs = 380;
/** Mouse: drag this far to start reordering. */
const dragSlop = 5;
/** Touch: moving this far before the hold ends is a scroll. */
const scrollSlop = 8;
/** Near the column's top or bottom edge, a drag scrolls it. */
const edge = 56;
const maxScrollSpeed = 14;

type Press = {
  id: string;
  from: number;
  pointerId: number;
  touch: boolean;
  startX: number;
  startY: number;
  y: number;
  active: boolean;
  /** The hold lifted the row and the finger has not moved yet. */
  still: boolean;
  timer?: ReturnType<typeof setTimeout>;
  frame?: number;
  pane?: HTMLElement;
  startScroll: number;
  step: number;
  to: number;
  dy: number;
};

export type RowDrag = {
  id: string;
  from: number;
  to: number;
  dy: number;
  /** One row's height, gap included. */
  step: number;
};

/**
 * Drag to reorder a column of equal rows (notes, lists): mouse drags at
 * once, touch holds first and then drags. A touch hold released without
 * moving calls `hold` instead, which picks the row as before. Rows are
 * measured once per drag, so this works for virtual rows not rendered yet.
 */
export function useRowReorder({
  list,
  count,
  enabled,
  bounds,
  move,
  hold,
}: {
  list: RefObject<HTMLElement | null>;
  count: number;
  /** False: no dragging; a touch hold only calls `hold`. */
  enabled: boolean;
  /** The indexes the row at `from` may land on (its pinned block). */
  bounds?: (from: number) => [number, number];
  move: (id: string, from: number, to: number) => void;
  hold?: (id: string) => void;
}) {
  const [drag, setDrag] = useState<RowDrag>();
  const press = useRef<Press | undefined>(undefined);
  const swallow = useRef(false);
  const latest = useRef({ count, enabled, bounds, move, hold });
  latest.current = { count, enabled, bounds, move, hold };
  const cleanup = useRef<() => void>(() => undefined);

  const show = (current: Press) =>
    setDrag({
      id: current.id,
      from: current.from,
      to: current.to,
      dy: current.dy,
      step: current.step,
    });
  const update = (current: Press) => {
    const scrolled = current.pane
      ? current.pane.scrollTop - current.startScroll
      : 0;
    current.dy = current.y - current.startY + scrolled;
    const [min, max] = latest.current.bounds?.(current.from) ?? [
      0,
      latest.current.count - 1,
    ];
    current.to = Math.max(
      min,
      Math.min(max, current.from + Math.round(current.dy / current.step)),
    );
    show(current);
  };
  const autoscroll = (current: Press) => {
    const pane = current.pane;
    if (!pane || press.current !== current) return;
    const box = pane.getBoundingClientRect();
    const speed =
      current.y < box.top + edge
        ? -((box.top + edge - current.y) / edge) * maxScrollSpeed
        : current.y > box.bottom - edge
          ? ((current.y - (box.bottom - edge)) / edge) * maxScrollSpeed
          : 0;
    if (speed) {
      const before = pane.scrollTop;
      pane.scrollTop += Math.max(
        -maxScrollSpeed,
        Math.min(maxScrollSpeed, speed),
      );
      if (pane.scrollTop !== before) update(current);
    }
    current.frame = requestAnimationFrame(() => autoscroll(current));
  };
  const start = (current: Press) => {
    const element = list.current;
    const rows = Array.from(
      element?.querySelectorAll<HTMLElement>(
        ':scope > li:not(.note-row-spacer)',
      ) ?? [],
    );
    const [first, second] = rows;
    const step =
      first && second
        ? second.getBoundingClientRect().top - first.getBoundingClientRect().top
        : (first?.getBoundingClientRect().height ?? 0);
    if (!element || step <= 0) return;
    current.step = step;
    current.pane =
      element.closest<HTMLElement>('.note-list') ?? element.parentElement!;
    current.startScroll = current.pane.scrollTop;
    current.active = true;
    current.to = current.from;
    if (current.touch) navigator.vibrate?.(8);
    show(current);
    current.frame = requestAnimationFrame(() => autoscroll(current));
  };
  const finish = () => {
    const current = press.current;
    if (current?.timer) clearTimeout(current.timer);
    if (current?.frame) cancelAnimationFrame(current.frame);
    press.current = undefined;
    cleanup.current();
    cleanup.current = () => undefined;
    setDrag(undefined);
    return current;
  };
  // The click that ends a drag or hold must not open the row.
  const swallowNextClick = () => {
    swallow.current = true;
    setTimeout(() => (swallow.current = false), 0);
  };

  const pointerDown = useCallback(
    (event: ReactPointerEvent, id: string, from: number) => {
      if (event.button !== 0 || press.current) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      const touch = event.pointerType !== 'mouse';
      const { enabled: canDrag, hold: canHold } = latest.current;
      if (!canDrag && !(touch && canHold)) return;
      const current: Press = {
        id,
        from,
        pointerId: event.pointerId,
        touch,
        startX: event.clientX,
        startY: event.clientY,
        y: event.clientY,
        active: false,
        still: true,
        startScroll: 0,
        step: 0,
        to: from,
        dy: 0,
      };
      press.current = current;
      if (touch)
        current.timer = setTimeout(() => {
          if (press.current !== current) return;
          if (latest.current.enabled) start(current);
          else {
            finish();
            swallowNextClick();
            latest.current.hold?.(id);
          }
        }, holdMs);
      const pointerMove = (move: PointerEvent) => {
        if (move.pointerId !== current.pointerId) return;
        current.y = move.clientY;
        const dy = move.clientY - current.startY;
        const dx = move.clientX - current.startX;
        if (!current.active) {
          if (current.touch) {
            if (Math.hypot(dx, dy) > scrollSlop) finish();
          } else if (Math.abs(dy) > dragSlop) start(current);
          if (!current.active) return;
        }
        if (Math.abs(dy) > scrollSlop) current.still = false;
        move.preventDefault();
        update(current);
      };
      const pointerUp = (up: PointerEvent) => {
        if (up.pointerId !== current.pointerId) return;
        finish();
        if (!current.active) return;
        swallowNextClick();
        if (current.touch && current.still) latest.current.hold?.(id);
        else if (current.to !== current.from)
          latest.current.move(id, current.from, current.to);
      };
      const pointerCancel = (cancel: PointerEvent) => {
        if (cancel.pointerId === current.pointerId) finish();
      };
      // While a touch drag is on, the column must not scroll under the finger.
      const touchMove = (touchEvent: TouchEvent) => {
        if (current.active) touchEvent.preventDefault();
      };
      window.addEventListener('pointermove', pointerMove);
      window.addEventListener('pointerup', pointerUp);
      window.addEventListener('pointercancel', pointerCancel);
      window.addEventListener('touchmove', touchMove, { passive: false });
      cleanup.current = () => {
        window.removeEventListener('pointermove', pointerMove);
        window.removeEventListener('pointerup', pointerUp);
        window.removeEventListener('pointercancel', pointerCancel);
        window.removeEventListener('touchmove', touchMove);
      };
    },
    [],
  );
  useEffect(() => () => void finish(), []);

  return {
    drag,
    pointerDown,
    /** True for the click that ends a drag or touch hold. */
    swallowClick: useCallback(() => swallow.current, []),
    /** A touch press that may lift the row: its context menu waits. */
    touchPress: useCallback(
      () => press.current?.touch === true || swallow.current,
      [],
    ),
  };
}

/** How far the row at `index` moves while `drag` is on. */
export function dragOffset(drag: RowDrag | undefined, index: number) {
  if (!drag) return 0;
  if (index === drag.from) return drag.dy;
  if (drag.from < index && index <= drag.to) return -drag.step;
  if (drag.to <= index && index < drag.from) return drag.step;
  return 0;
}
