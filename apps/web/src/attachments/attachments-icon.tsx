/**
 * The Attachments view: a note pad with a paperclip lying across its left
 * edge, so it never reads as the editor's add-attachment paperclip. Drawn on
 * lucide's 24px grid and line weight, so it sits with the other icons.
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
      <path d="M7 15v4a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v1.5" />
      <path d="M11 3V1.5M15 3V1.5" />
      <path d="M15 8H5.5a2.5 2.5 0 0 0 0 5H14a1.25 1.25 0 0 0 0-2.5H8" />
    </svg>
  );
}
