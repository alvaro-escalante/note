import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { t } from '../i18n.js';

/**
 * An image from a note, shown on its own over a dimmed window as large as
 * the window allows. A click or tap anywhere, or Escape, closes it.
 */
export function ImagePreview({
  label,
  close,
  children,
}: {
  label: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.focus();
    // Capture, so Escape closes the preview without leaving the note.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
    };
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('keydown', escape, true);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  return createPortal(
    <div
      ref={ref}
      className="image-preview"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      // Stops here: React would carry it up to the image's own drag handling.
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      {children}
      <button
        type="button"
        className="image-preview-close"
        aria-label={t('Close')}
        title={t('Close')}
        onClick={close}
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>,
    document.body,
  );
}
