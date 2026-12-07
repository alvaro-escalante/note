/**
 * The Attachments view: the paperclip standing straight up, so it never
 * reads as the editor's tilted add-attachment paperclip. Lucide's paperclip
 * path, rotated, so the line weight matches the other icons.
 */
export function AttachmentsIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        // Upright, and 90% size so it fits the box; the stroke is widened
        // to match so it draws at the usual 2px.
        transform="rotate(-45 12 12) translate(12 12) scale(0.9) translate(-12 -12)"
        strokeWidth={2 / 0.9}
        d="m16 6-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551"
      />
    </svg>
  );
}
