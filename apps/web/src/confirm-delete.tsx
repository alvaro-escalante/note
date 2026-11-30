import { useEffect, useId, useRef } from 'react';

export type DeleteRequest = {
  /** Titles of the notes to delete; one entry per note. */
  titles: string[];
  /** Deleting from Recently Deleted removes the notes for good. */
  permanent?: boolean;
  confirm: () => void;
};

export function deleteDialogText({
  titles,
  permanent,
}: Pick<DeleteRequest, 'titles' | 'permanent'>) {
  const title =
    titles.length === 1
      ? `Delete "${titles[0] || 'Untitled note'}"?`
      : `Delete ${titles.length} notes?`;
  const text = permanent
    ? "This can't be undone."
    : titles.length === 1
      ? 'It will move to Recently Deleted for 30 days.'
      : 'They will move to Recently Deleted for 30 days.';
  return { title, text };
}

/**
 * Confirmation before any note delete. Focus starts on Cancel; Enter
 * confirms and Escape cancels wherever focus is inside the dialog.
 */
export function ConfirmDeleteDialog({
  request,
  close,
}: {
  request: DeleteRequest;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const body = useId();
  const { title, text } = deleteDialogText(request);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement;
    if (typeof element.showModal === 'function') element.showModal();
    else element.setAttribute('open', '');
    cancel.current?.focus();
    return () => {
      if (element.open && typeof element.close === 'function') element.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  const confirm = () => {
    close();
    request.confirm();
  };
  return (
    <dialog
      ref={dialog}
      className="confirm-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={heading}
      aria-describedby={body}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        } else if (
          event.key === 'Enter' &&
          !event.nativeEvent.isComposing &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey
        ) {
          event.preventDefault();
          event.stopPropagation();
          confirm();
        }
      }}
    >
      <h2 id={heading}>{title}</h2>
      <p id={body}>{text}</p>
      <div className="confirm-dialog-actions">
        <button ref={cancel} type="button" onClick={close}>
          Cancel
        </button>
        <button type="button" className="destructive" onClick={confirm}>
          Delete
        </button>
      </div>
    </dialog>
  );
}
