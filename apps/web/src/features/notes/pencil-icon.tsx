import { useId } from 'react';

const pencil =
  'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z';

/**
 * Solid pencil for Read only, matching the solid padlock and pin. Read only
 * on, a slash draws across it (cut out of the pencil); off, it draws back.
 */
export const PencilIcon = ({
  off,
  label,
}: {
  off: boolean;
  /** Names the icon for screen readers; without it the icon is decorative. */
  label?: string;
}) => {
  const mask = `pencil-${useId()}`;
  return (
    <svg
      className="pencil-icon"
      data-off={off || undefined}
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
      <defs>
        <mask id={mask}>
          <rect width="24" height="24" fill="#fff" stroke="none" />
          <path d="m14.5 4.5 5 5" stroke="#000" strokeWidth="1.6" />
          <path
            className="pencil-slash"
            d="m2 2 20 20"
            pathLength={1}
            stroke="#000"
            strokeWidth="5.5"
          />
        </mask>
      </defs>
      <path d={pencil} fill="currentColor" mask={`url(#${mask})`} />
      <path className="pencil-slash" d="m2 2 20 20" pathLength={1} />
    </svg>
  );
};
