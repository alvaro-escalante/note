// Slim overlay scrollbars. The native ones are hidden (styles/base.css), so they
// never take room or show while idle, whatever the system setting. While an
// element scrolls, a thin thumb is drawn over its edge and fades out shortly
// after it stops; it can be dragged while shown. The phone app keeps the
// system's own overlay scrollbars.
const IDLE_MS = 900;
const MIN_THUMB = 28;
const INSET = 2;

type Axis = 'y' | 'x';

export const revealScrollbarsWhileScrolling = (root: Document = document) => {
  const layer = root.createElement('div');
  layer.className = 'scroll-thumbs';
  layer.setAttribute('aria-hidden', 'true');
  const thumbs: Record<Axis, HTMLDivElement> = {
    y: root.createElement('div'),
    x: root.createElement('div'),
  };
  for (const axis of ['y', 'x'] as const) {
    thumbs[axis].className = `scroll-thumb scroll-thumb-${axis}`;
    layer.append(thumbs[axis]);
  }
  let target: Element | undefined;
  let frame = 0;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let dragging:
    { axis: Axis; start: number; scroll: number; ratio: number } | undefined;
  let hovered = false;

  const box = (element: Element) =>
    element === root.documentElement
      ? {
          top: 0,
          left: 0,
          right: root.documentElement.clientWidth,
          bottom: root.documentElement.clientHeight,
        }
      : element.getBoundingClientRect();

  const place = () => {
    frame = 0;
    if (!target || !target.isConnected) return hide(true);
    if (!layer.isConnected) root.body.append(layer);
    const rect = box(target);
    const {
      clientHeight: ch,
      scrollHeight: sh,
      clientWidth: cw,
      scrollWidth: sw,
      scrollTop,
      scrollLeft,
    } = target;
    const thumbY = thumbs.y;
    const thumbX = thumbs.x;
    if (sh > ch + 1 && ch > MIN_THUMB) {
      const size = Math.max(MIN_THUMB, (ch * ch) / sh);
      const offset = (scrollTop / (sh - ch)) * (ch - size - INSET * 2);
      thumbY.style.height = `${size}px`;
      thumbY.style.transform = `translate(${rect.right - INSET}px, ${rect.top + INSET + offset}px) translateX(-100%)`;
      thumbY.dataset.ratio = String((sh - ch) / (ch - size - INSET * 2));
      thumbY.toggleAttribute('data-shown', true);
    } else thumbY.removeAttribute('data-shown');
    if (sw > cw + 1 && cw > MIN_THUMB) {
      const size = Math.max(MIN_THUMB, (cw * cw) / sw);
      const offset = (scrollLeft / (sw - cw)) * (cw - size - INSET * 2);
      thumbX.style.width = `${size}px`;
      thumbX.style.transform = `translate(${rect.left + INSET + offset}px, ${rect.bottom - INSET}px) translateY(-100%)`;
      thumbX.dataset.ratio = String((sw - cw) / (cw - size - INSET * 2));
      thumbX.toggleAttribute('data-shown', true);
    } else thumbX.removeAttribute('data-shown');
    layer.toggleAttribute('data-visible', true);
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => hide(), IDLE_MS);
  };

  const hide = (force = false) => {
    if (!force && (dragging || hovered)) {
      hideTimer = setTimeout(() => hide(), IDLE_MS);
      return;
    }
    layer.removeAttribute('data-visible');
  };

  const onScroll = (event: Event) => {
    const element =
      event.target instanceof Element
        ? event.target
        : event.target === root
          ? root.documentElement
          : null;
    if (!element || element.closest('.scroll-thumbs')) return;
    if (!dragging) target = element;
    if (!frame) frame = requestAnimationFrame(place);
  };

  for (const axis of ['y', 'x'] as const) {
    const thumb = thumbs[axis];
    thumb.addEventListener('pointerenter', () => (hovered = true));
    thumb.addEventListener('pointerleave', () => (hovered = false));
    thumb.addEventListener('pointerdown', (event) => {
      if (!target || event.button !== 0) return;
      event.preventDefault();
      thumb.setPointerCapture?.(event.pointerId);
      dragging = {
        axis,
        start: axis === 'y' ? event.clientY : event.clientX,
        scroll: axis === 'y' ? target.scrollTop : target.scrollLeft,
        ratio: Number(thumb.dataset.ratio) || 1,
      };
      layer.toggleAttribute('data-dragging', true);
    });
    thumb.addEventListener('pointermove', (event) => {
      if (!dragging || dragging.axis !== axis || !target) return;
      const moved =
        (axis === 'y' ? event.clientY : event.clientX) - dragging.start;
      const next = dragging.scroll + moved * dragging.ratio;
      if (axis === 'y') target.scrollTop = next;
      else target.scrollLeft = next;
    });
    const end = () => {
      dragging = undefined;
      layer.removeAttribute('data-dragging');
    };
    thumb.addEventListener('pointerup', end);
    thumb.addEventListener('pointercancel', end);
  }

  root.addEventListener('scroll', onScroll, { capture: true, passive: true });
  return () => {
    root.removeEventListener('scroll', onScroll, { capture: true });
    cancelAnimationFrame(frame);
    clearTimeout(hideTimer);
    layer.remove();
  };
};
