import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import {
  clampListWidth,
  maxListWidth,
  minListWidth,
  usePanes,
} from './panes.js';
import { t } from '../shared/i18n/i18n.js';

export const ResizableNoteList = ({
  hidden,
  editorRef,
  children,
}: {
  hidden: boolean;
  editorRef: RefObject<HTMLElement | null>;
  children: ReactNode;
}) => {
  const id = useId();
  const listRef = useRef<HTMLElement>(null);
  const listWidth = usePanes((panes) => panes.listWidth);
  const resizeList = usePanes((panes) => panes.resizeList);
  const [preview, setPreview] = useState<number>();
  const [range, setRange] = useState<{ width: number; max: number }>();
  const drag = useRef<{
    pointerId: number;
    x: number;
    width: number;
    max: number;
  }>(null);
  const width = preview ?? listWidth;
  // While the list animates open its rows keep their final width (see CSS).
  const [opening, setOpening] = useState(false);
  const [wasHidden, setWasHidden] = useState(hidden);
  if (wasHidden !== hidden) {
    setWasHidden(hidden);
    setOpening(!hidden);
  }

  const measure = useCallback(() => {
    const list = listRef.current;
    const editor = editorRef.current;
    if (!list || !editor) return;
    const listWidth = list.getBoundingClientRect().width;
    const editorWidth = editor.getBoundingClientRect().width;
    const editorMin = Number.parseFloat(getComputedStyle(editor).minWidth);
    if (!listWidth || !editorWidth || !editorMin) return;
    const max = Math.max(
      minListWidth,
      Math.min(maxListWidth, Math.floor(listWidth + editorWidth - editorMin)),
    );
    return { width: clampListWidth(listWidth, max), max };
  }, [editorRef]);

  useEffect(() => {
    const update = () => {
      const next = measure();
      if (!next && drag.current) {
        drag.current = null;
        setPreview(undefined);
      }
      setRange((current) =>
        current?.width === next?.width && current?.max === next?.max
          ? current
          : next,
      );
    };
    update();
    const list = listRef.current;
    const editor = editorRef.current;
    if (!list || !editor || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(list, { box: 'border-box' });
    observer.observe(editor, { box: 'border-box' });
    return () => observer.disconnect();
  }, [editorRef, hidden, measure]);

  const cancelDrag = (pointerId: number) => {
    if (drag.current?.pointerId !== pointerId) return;
    drag.current = null;
    setPreview(undefined);
  };

  return (
    <>
      <section
        ref={listRef}
        id={id}
        className="pane note-list"
        data-hidden={hidden}
        data-opening={opening || undefined}
        onTransitionEnd={(event) => {
          if (event.target === event.currentTarget) setOpening(false);
        }}
        onTransitionCancel={(event) => {
          if (event.target === event.currentTarget) setOpening(false);
        }}
        aria-label={t('Notes')}
        style={
          {
            '--note-list-min-width': `${minListWidth}px`,
            '--note-list-width': width === undefined ? undefined : `${width}px`,
          } as CSSProperties
        }
      >
        {children}
      </section>
      {!hidden && (
        <div
          className="note-list-divider"
          role="separator"
          tabIndex={0}
          aria-label={t('Resize note list')}
          aria-controls={id}
          aria-orientation="vertical"
          aria-valuemin={minListWidth}
          aria-valuemax={range?.max ?? maxListWidth}
          aria-valuenow={range?.width}
          data-resizing={preview !== undefined}
          onPointerDown={(event) => {
            if (event.button !== 0 || drag.current) return;
            const current = measure();
            if (!current) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = {
              pointerId: event.pointerId,
              x: event.clientX,
              ...current,
            };
          }}
          onPointerMove={(event) => {
            const start = drag.current;
            if (start?.pointerId !== event.pointerId) return;
            setPreview(
              clampListWidth(
                start.width + event.clientX - start.x,
                range?.max ?? start.max,
              ),
            );
          }}
          onPointerUp={(event) => {
            const start = drag.current;
            if (start?.pointerId !== event.pointerId) return;
            const current = measure();
            cancelDrag(event.pointerId);
            if (!current || event.clientX === start.x) return;
            const next = clampListWidth(
              start.width + event.clientX - start.x,
              current.max,
            );
            if (next !== start.width) resizeList(next);
          }}
          onPointerCancel={(event) => cancelDrag(event.pointerId)}
          onLostPointerCapture={(event) => cancelDrag(event.pointerId)}
          onKeyDown={(event) => {
            const { key } = event;
            if (
              key !== 'ArrowLeft' &&
              key !== 'ArrowRight' &&
              key !== 'Home' &&
              key !== 'End'
            )
              return;
            const current = measure();
            if (!current || drag.current) return;
            const { width, max } = current;
            const next = {
              ArrowLeft: width - 16,
              ArrowRight: width + 16,
              Home: minListWidth,
              End: max,
            }[key];
            event.preventDefault();
            const clamped = clampListWidth(next, max);
            if (clamped !== width) resizeList(clamped);
          }}
        />
      )}
    </>
  );
};
