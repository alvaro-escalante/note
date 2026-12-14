import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { t } from '../../../shared/i18n/i18n.js';
import { clampZoom, pinchZoom, type Zoom } from './zoom.js';

const TAP_MOVE = 10;
const TAP_TIME = 300;
const DOUBLE_TAP_ZOOM = 2.5;

/**
 * An image from a note, shown on its own over a dimmed window as large as
 * the window allows, with its name underneath on the left. With a mouse, a click anywhere or Escape closes it.
 * On touch screens a tap outside the image (or the X) closes it; the image
 * itself pinches to zoom, pans with one finger once zoomed, and a double
 * tap zooms in or back out.
 */
export const ImagePreview = ({
  label,
  close,
  children,
}: {
  label: string;
  close: () => void;
  children: ReactNode;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.focus();
    // Capture, so Escape closes the preview without leaving the note.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
    };
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('keydown', escape, true);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  // Touch gestures write the transform straight to the stage, so a pinch
  // never re-renders React.
  const gesture = useRef({
    zoom: { scale: 1, x: 0, y: 0 } as Zoom,
    pointers: new Map<number, { x: number; y: number }>(),
    start: undefined as
      | { zoom: Zoom; pointers: Map<number, { x: number; y: number }> }
      | undefined,
    tap: undefined as
      { x: number; y: number; at: number; onImage: boolean } | undefined,
    lastTap: 0,
  });
  // Layout sizes, not getBoundingClientRect: the stage is transformed while
  // zoomed, and its transformed box would move the pinch centre and the
  // limits with every frame (the image flew off to the sides).
  const bounds = () => {
    const element = stage.current;
    const box = ref.current?.getBoundingClientRect();
    if (!element || !box)
      return {
        width: 0,
        height: 0,
        cx: 0,
        cy: 0,
        imageWidth: 0,
        imageHeight: 0,
      };
    const image = element.querySelector('img') ?? element;
    return {
      width: element.offsetWidth,
      height: element.offsetHeight,
      cx: box.left + element.offsetLeft + element.offsetWidth / 2,
      cy: box.top + element.offsetTop + element.offsetHeight / 2,
      imageWidth: image.offsetWidth,
      imageHeight: image.offsetHeight,
    };
  };
  const apply = (zoom: Zoom, animate = false) => {
    const b = bounds();
    const next = clampZoom(
      zoom,
      { width: b.width, height: b.height },
      { width: b.imageWidth, height: b.imageHeight },
    );
    gesture.current.zoom = next;
    const element = stage.current;
    if (!element) return;
    element.style.transition = animate ? 'transform 0.2s ease-out' : '';
    element.style.transform =
      next.scale === 1
        ? ''
        : `translate(${next.x}px, ${next.y}px) scale(${next.scale})`;
  };
  const restart = () => {
    const state = gesture.current;
    state.start = { zoom: state.zoom, pointers: new Map(state.pointers) };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    // Stops here: React would carry it up to the image's own drag handling.
    event.preventDefault();
    event.stopPropagation();
    if (event.pointerType !== 'touch') {
      close();
      return;
    }
    const state = gesture.current;
    state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    state.tap =
      state.pointers.size === 1
        ? {
            x: event.clientX,
            y: event.clientY,
            at: event.timeStamp,
            onImage:
              event.target instanceof Element &&
              !!event.target.closest('.image-preview-stage > *'),
          }
        : undefined;
    restart();
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = gesture.current;
    if (!state.pointers.has(event.pointerId) || !state.start) return;
    state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (
      state.tap &&
      Math.hypot(event.clientX - state.tap.x, event.clientY - state.tap.y) >
        TAP_MOVE
    )
      state.tap = undefined;
    const b = bounds();
    apply(
      pinchZoom(
        state.start.zoom,
        [...state.start.pointers.values()],
        [...state.pointers.values()],
        { x: b.cx, y: b.cy },
      ),
    );
  };
  const onPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = gesture.current;
    if (!state.pointers.delete(event.pointerId)) return;
    restart();
    if (state.pointers.size) return;
    if (state.zoom.scale < 1.05) apply({ scale: 1, x: 0, y: 0 }, true);
    const tap = state.tap;
    state.tap = undefined;
    if (event.type !== 'pointerup' || !tap) return;
    if (event.timeStamp - tap.at > TAP_TIME) return;
    if (!tap.onImage) {
      close();
      return;
    }
    // A double tap on the image zooms in there, or back out.
    if (event.timeStamp - state.lastTap < TAP_TIME) {
      state.lastTap = 0;
      const b = bounds();
      const zoomed = state.zoom.scale > 1;
      apply(
        zoomed
          ? { scale: 1, x: 0, y: 0 }
          : {
              scale: DOUBLE_TAP_ZOOM,
              x: (b.cx - tap.x) * (DOUBLE_TAP_ZOOM - 1),
              y: (b.cy - tap.y) * (DOUBLE_TAP_ZOOM - 1),
            },
        true,
      );
    } else state.lastTap = event.timeStamp;
  };

  return createPortal(
    <div
      ref={ref}
      className="image-preview"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      <div ref={stage} className="image-preview-stage">
        <figure className="image-preview-figure">
          {children}
          <figcaption className="image-preview-caption">{label}</figcaption>
        </figure>
      </div>
      <button
        type="button"
        className="image-preview-close"
        aria-label={t('Close')}
        title={t('Close')}
        onClick={close}
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>,
    document.body,
  );
};
