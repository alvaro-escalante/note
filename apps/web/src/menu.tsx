import { Check, Ellipsis } from 'lucide-react';
import {
  useLayoutEffect,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
  type Ref,
} from 'react';

/**
 * Shared menu pieces. Every "..." trigger and dropdown uses these so they all
 * look like the workspace options menu: one panel, row height, padding, icon
 * size, stroke weight, separator and radius.
 */

/** The thin three-dot icon used by every "..." trigger. */
export function MoreIcon() {
  return <Ellipsis aria-hidden="true" className="more-icon" />;
}

/** A "..." trigger button, styled like "More workspace options". */
export function MoreButton({
  className,
  ref,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={ref}
      type="button"
      className={`toolbar-icon more-trigger${className ? ` ${className}` : ''}`}
      {...props}
    >
      <MoreIcon />
    </button>
  );
}

/** One menu row: optional icon, label, then a shortcut or trailing content. */
export function MenuItem({
  icon,
  shortcut,
  checked,
  trailing,
  className,
  children,
  ref,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: ReactNode;
  shortcut?: string;
  /** Shows a check mark column; `true` draws the mark. */
  checked?: boolean;
  trailing?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={ref}
      type="button"
      className={`menu-item${className ? ` ${className}` : ''}`}
      {...props}
    >
      {checked !== undefined && (
        <span className="menu-check" aria-hidden="true">
          {checked && <Check />}
        </span>
      )}
      {icon}
      <span className="menu-label">{children}</span>
      {shortcut && (
        <kbd className="menu-shortcut" aria-hidden="true">
          {shortcut}
        </kbd>
      )}
      {trailing}
    </button>
  );
}

export function MenuSeparator() {
  return <hr className="menu-separator" />;
}

/**
 * A side submenu that flies out from its trigger row. Rendered inside the
 * parent panel (so clicks there count as inside the menu) with fixed
 * position, flipping to the left when there is no room on the right.
 * ArrowLeft or Escape returns to the trigger; Up and Down move between rows.
 */
export function MenuFlyout({
  anchor,
  label,
  close,
  focusFirst,
  children,
}: {
  anchor: HTMLElement;
  label: string;
  close: (refocus: boolean) => void;
  focusFirst?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current!;
    const rect = anchor.getBoundingClientRect();
    const margin = 8;
    const overlap = 4;
    const width = panel.offsetWidth;
    const right = rect.right - overlap;
    const left =
      right + width + margin <= window.innerWidth
        ? right
        : Math.max(margin, rect.left + overlap - width);
    const top = Math.max(
      margin,
      Math.min(rect.top - 8, window.innerHeight - panel.offsetHeight - margin),
    );
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    if (focusFirst)
      panel
        .querySelector<HTMLElement>('button:enabled')
        ?.focus({ preventScroll: true });
  }, [anchor, focusFirst]);
  return (
    <div
      ref={ref}
      className="menu-panel menu-flyout"
      role="group"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close(true);
          return;
        }
        const step =
          event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        event.stopPropagation();
        const items = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>('button:enabled'),
        );
        const index = items.indexOf(document.activeElement as HTMLElement);
        items[(index + step + items.length) % items.length]?.focus();
      }}
    >
      {children}
    </div>
  );
}
