// Solid padlock. Both states share the same body; only the shackle moves,
// from over the body (locked) to swung out on the right (unlocked).
const closed = 'M6 10.5V7a4 4 0 0 1 8 0v3.5';
const open = 'M14 10.5V7a4 4 0 0 1 8 0v1.5';

/**
 * Padlock for locked notes. The d attribute draws each state; styles/menus.css
 * animates between them where CSS d is supported.
 */
export const LockIcon = ({
  open: isOpen,
  label,
  className,
  centered,
}: {
  open: boolean;
  className?: string;
  /** Centres the locked padlock in its box (for big icons standing alone). */
  centered?: boolean;
  /** Names the icon for screen readers; without it the icon is decorative. */
  label?: string;
}) => {
  return (
    <svg
      className={`lock-icon${className ? ` ${className}` : ''}`}
      data-open={isOpen || undefined}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox={centered ? '-2 0 24 24' : '0 0 24 24'}
      {...(label
        ? { role: 'img', 'aria-label': label }
        : { 'aria-hidden': true })}
    >
      <path className="lock-shackle" d={isOpen ? open : closed} />
      <rect
        className="lock-body"
        width="16"
        height="13"
        x="2"
        y="10"
        rx="2.5"
      />
    </svg>
  );
};
