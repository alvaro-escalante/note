const closed = 'M8 11V7a4 4 0 0 1 8 0v4';
const open = 'M14 11V7a4 4 0 0 1 8 0v2';

/**
 * Padlock for the Lock Note switch. Unlocked, the shackle swings out to the
 * right of the body, as on a standard open padlock. The d attribute draws
 * each state; styles.css animates between them where CSS d is supported.
 */
export function LockIcon({
  open: isOpen,
  label,
}: {
  open: boolean;
  /** Names the icon for screen readers; without it the icon is decorative. */
  label?: string;
}) {
  return (
    <svg
      className="lock-icon"
      data-open={isOpen || undefined}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label
        ? { role: 'img', 'aria-label': label }
        : { 'aria-hidden': true })}
    >
      <path className="lock-shackle" d={isOpen ? open : closed} />
      <rect
        className="lock-body"
        width="16"
        height="11"
        x="4"
        y="11"
        rx="2"
        ry="2"
      />
    </svg>
  );
}
