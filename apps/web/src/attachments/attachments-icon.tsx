/**
 * A plain page with a paperclip on its top edge: the Attachments view. Its own
 * glyph, so it never looks like the editor's add-attachment paperclip.
 * Drawn on lucide's 24px grid and line weight, so it sits with them.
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
      <path d="M14.5 5H17a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2.5" />
      <path d="M9.5 12V4.5a2.5 2.5 0 0 1 5 0V10a1.25 1.25 0 0 1-2.5 0V6.5" />
    </svg>
  );
}
