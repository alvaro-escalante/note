import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { ListItem } from '../../../data/repository.js';
import { holdMs } from '../../notes/list/row-drag.js';
import {
  beginDrag,
  dragSlop,
  followDrag,
  headerShift,
  newDrag,
  rowShift,
  scrollSlop,
  type Drag,
  type Sections,
} from '../item-drag.js';

/**
 * Long-press (touch) or drag (mouse) reordering of a list's items. `ready`
 * turns on once the list is on screen.
 */
export const useItemDrag = (ready: boolean) => {
  const [drag, setDrag] = useState<Drag>();
  const dragRef = useRef<Drag | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const doneHeader = useRef<HTMLButtonElement>(null);
  const sections = useRef<Sections>({ open: null, done: null });
  const lastPointer = useRef<string>('mouse');
  // The click that ends a mouse drag must not start renaming.
  const dragged = useRef(false);

  // While a touch drag is on, the page must not scroll under the finger.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const block = (event: TouchEvent) => {
      if (dragRef.current?.active) event.preventDefault();
    };
    element.addEventListener('touchmove', block, { passive: false });
    return () => element.removeEventListener('touchmove', block);
  }, [ready]);

  const endDrag = () => {
    const current = dragRef.current;
    if (current?.timer) clearTimeout(current.timer);
    dragRef.current = undefined;
    setDrag(undefined);
    return current;
  };
  const startDrag = (current: Drag) => {
    if (beginDrag(current, sections.current, doneHeader.current))
      setDrag({ ...current });
  };
  const pointerDown = (
    event: ReactPointerEvent,
    item: ListItem,
    allowed: boolean,
  ) => {
    lastPointer.current = event.pointerType;
    if (!allowed) return;
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button, input')) return;
    const current = newDrag(
      item,
      event.pointerId,
      event.pointerType !== 'mouse',
      event.clientY,
    );
    if (current.touch)
      current.timer = setTimeout(() => {
        if (dragRef.current === current) startDrag(current);
      }, holdMs);
    dragRef.current = current;
  };
  const pointerMove = (event: ReactPointerEvent) => {
    const current = dragRef.current;
    if (!current || event.pointerId !== current.pointerId) return;
    const dy = event.clientY - current.startY;
    if (!current.active) {
      if (current.touch && Math.abs(dy) > scrollSlop) endDrag();
      else if (!current.touch && Math.abs(dy) > dragSlop) {
        (event.currentTarget as HTMLElement).setPointerCapture?.(
          event.pointerId,
        );
        startDrag(current);
      }
      if (!dragRef.current?.active) return;
    }
    followDrag(current, dy);
    setDrag({ ...current });
  };
  const pointerUp = (event: ReactPointerEvent, drop: (drag: Drag) => void) => {
    const current = dragRef.current;
    if (!current || event.pointerId !== current.pointerId) return;
    endDrag();
    if (!current.active) return;
    dragged.current = true;
    setTimeout(() => (dragged.current = false));
    drop(current);
  };

  /** Pointer handlers for one row; `allowed` says if it may be dragged. */
  const handlers = (
    item: ListItem,
    allowed: boolean,
    drop: (drag: Drag) => void,
  ) => ({
    onPointerDown: (event: ReactPointerEvent) =>
      pointerDown(event, item, allowed),
    onPointerMove: pointerMove,
    onPointerUp: (event: ReactPointerEvent) => pointerUp(event, drop),
    onPointerCancel: () => void endDrag(),
  });

  const active = drag?.active === true;
  return {
    root,
    doneHeader,
    sections,
    lastPointer,
    dragged,
    active,
    draggingId: active ? drag.id : undefined,
    handlers,
    shift: (index: number, isDone: boolean) => rowShift(drag, index, isDone),
    headerShift: () => headerShift(drag),
  };
};
