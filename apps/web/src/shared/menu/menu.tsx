import { Check, Ellipsis } from 'lucide-react';
import { type ButtonHTMLAttributes, type ReactNode, type Ref } from 'react';

/**
 * Shared menu pieces. Every "..." trigger and dropdown uses these so they all
 * look like the workspace options menu: one panel, row height, padding, icon
 * size, stroke weight, separator and radius.
 */

/** The thin three-dot icon used by every "..." trigger. */
export const MoreIcon = () => {
  return <Ellipsis aria-hidden="true" className="more-icon" />;
};

/** A "..." trigger button, styled like "More workspace options". */
export const MoreButton = ({
  className,
  ref,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  ref?: Ref<HTMLButtonElement>;
}) => {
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
};

/** One menu row: optional icon, label, then a shortcut or trailing content. */
export const MenuItem = ({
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
}) => {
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
};

export const MenuSeparator = () => {
  return <hr className="menu-separator" />;
};
