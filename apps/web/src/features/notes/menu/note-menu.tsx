import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type NoteMenuTarget = {
  id: string;
  anchor: HTMLElement;
  point?: { x: number; y: number };
  source: 'list' | 'editor';
};

export const NoteMenu = ({
  target,
  label,
  close,
  children,
}: {
  target: NoteMenuTarget;
  label: string;
  close: () => void;
  children: ReactNode;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current!;
    const position = () => {
      const rect = target.anchor.getBoundingClientRect();
      const x = target.point?.x ?? rect.left;
      const y = target.point?.y ?? rect.bottom;
      const margin = 8;
      panel.style.left = `${Math.max(margin, Math.min(x, window.innerWidth - panel.offsetWidth - margin))}px`;
      panel.style.top = `${Math.max(margin, Math.min(y, window.innerHeight - panel.offsetHeight - margin))}px`;
    };
    position();
    panel
      .querySelector<HTMLElement>('button:enabled, select:enabled')
      ?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !panel.contains(event.target) &&
        !target.anchor.contains(event.target)
      )
        close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      target.anchor.focus({ preventScroll: true });
      close();
    };
    const scroll = (event: Event) => {
      if (!(event.target instanceof Node) || !panel.contains(event.target))
        close();
    };
    const resize =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(position)
        : undefined;
    resize?.observe(panel);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', scroll, true);
    return () => {
      resize?.disconnect();
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', scroll, true);
    };
  }, [target, close]);
  return createPortal(
    <div
      ref={ref}
      className="menu-panel note-context-menu"
      role="dialog"
      aria-label={label}
    >
      {children}
    </div>,
    document.body,
  );
};
