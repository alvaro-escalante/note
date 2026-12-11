import { useEffect, useId, useRef, type ReactNode } from 'react';

const LEAVE_GRACE_MS = 250;

/** Arrow keys move focus: Down and Right forward, Up and Left back. */
const arrowStep = (key: string) => {
  if (key === 'ArrowDown' || key === 'ArrowRight') return 1;
  if (key === 'ArrowUp' || key === 'ArrowLeft') return -1;
  return 0;
};

export const ToolbarPopover = ({
  label,
  icon,
  closeOnAction,
  persistent,
  onDismiss,
  onOpenChange,
  children,
}: {
  label: string;
  icon: ReactNode;
  closeOnAction?: boolean;
  /**
   * Stay open while items are chosen. Closes when the pointer leaves the
   * popover and its trigger (after a short grace delay), on an outside click
   * or on Escape.
   */
  persistent?: boolean;
  /** Called after Escape closes a persistent popover, to restore focus. */
  onDismiss?: () => void;
  /** Called when the popover opens or closes. */
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) => {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const openChange = useRef(onOpenChange);
  openChange.current = onOpenChange;

  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    const toggle = (event: Event) =>
      openChange.current?.((event as ToggleEvent).newState === 'open');
    element.addEventListener('toggle', toggle);
    return () => element.removeEventListener('toggle', toggle);
  }, []);

  useEffect(() => {
    const element = panel.current;
    const button = trigger.current;
    if (!persistent || !element || !button) return;
    let open = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      (element.contains(target) || button.contains(target));
    const hide = () => {
      clearTimeout(timer);
      if (!open) return;
      try {
        element.hidePopover();
      } catch {
        // Already hidden by the browser.
      }
    };
    const cancelLeave = () => clearTimeout(timer);
    const scheduleLeave = (event: Event) => {
      if (!open || inside((event as PointerEvent).relatedTarget)) return;
      clearTimeout(timer);
      timer = setTimeout(hide, LEAVE_GRACE_MS);
    };
    const pointerDown = (event: PointerEvent) => {
      if (!inside(event.target)) hide();
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      hide();
      dismiss.current?.();
    };
    const toggle = (event: Event) => {
      const next = (event as ToggleEvent).newState === 'open';
      if (next === open) return;
      open = next;
      clearTimeout(timer);
      if (open) {
        document.addEventListener('pointerdown', pointerDown, true);
        document.addEventListener('keydown', keyDown, true);
      } else {
        document.removeEventListener('pointerdown', pointerDown, true);
        document.removeEventListener('keydown', keyDown, true);
      }
    };
    element.addEventListener('toggle', toggle);
    for (const target of [element, button]) {
      target.addEventListener('pointerenter', cancelLeave);
      target.addEventListener('pointerleave', scheduleLeave);
    }
    return () => {
      clearTimeout(timer);
      element.removeEventListener('toggle', toggle);
      for (const target of [element, button]) {
        target.removeEventListener('pointerenter', cancelLeave);
        target.removeEventListener('pointerleave', scheduleLeave);
      }
      document.removeEventListener('pointerdown', pointerDown, true);
      document.removeEventListener('keydown', keyDown, true);
    };
  }, [persistent]);

  const moveFocus = (event: React.KeyboardEvent<HTMLElement>) => {
    const step = arrowStep(event.key);
    const element = panel.current;
    if (!step || !element) return;
    const items = Array.from(
      element.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled)',
      ),
    );
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    if (current < 0 && event.currentTarget !== element) {
      // From the trigger: enter the open popover.
      if (step < 0) return;
      event.preventDefault();
      items[0]?.focus();
      return;
    }
    event.preventDefault();
    items[(current + step + items.length) % items.length]?.focus();
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="toolbar-icon"
        aria-label={label}
        title={label}
        popoverTarget={id}
        onMouseDown={(event) => event.preventDefault()}
        onKeyDown={
          persistent
            ? (event) => {
                if (event.key === 'ArrowDown') moveFocus(event);
              }
            : undefined
        }
        onClick={(event) => {
          const { left, bottom } = event.currentTarget.getBoundingClientRect();
          panel.current?.style.setProperty('--popover-left', `${left}px`);
          panel.current?.style.setProperty('--popover-top', `${bottom}px`);
        }}
      >
        {icon}
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        className="toolbar-popover menu-panel"
        role="group"
        aria-label={label}
        onKeyDown={persistent ? moveFocus : undefined}
        onClickCapture={
          closeOnAction
            ? (event) => {
                if (
                  event.target instanceof Element &&
                  event.target.closest('button')
                )
                  event.currentTarget.hidePopover();
              }
            : undefined
        }
      >
        {children}
      </div>
    </>
  );
};
